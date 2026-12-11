'use strict';

import Homey from 'homey';
import { SavingSessionsPoller } from './lib/SavingSessionsPoller';
import { DispatchPoller } from './lib/DispatchPoller';
import {
  Dispatch, KrakenClient, AccountIogTariff, IogResolveDiagnostic, KrakenApiError, SupersededAccountRequestError,
} from './lib/KrakenClient';
import { SmartFlexDevice, DispatchView, DispatchEligibility } from './lib/dispatch/types';
import { deviceEligibility, dispatchFailure } from './lib/dispatch/eligibility';
import { BackgroundRecovery } from './lib/BackgroundRecovery';
import { PlannedInput, CompletedInput } from './lib/dispatch/reconcile';
import {
  LiveDemandSource, LiveDemandCreds, LiveDemandStatus, MiniDiagnostics,
} from './lib/LiveDemandSource';
import { budgetDiagnostics } from './lib/KrakenBudget';
import { Reading } from './lib/freshness';
import { crossedAbove, crossedBelow } from './lib/rates';

interface BalanceDevice extends Homey.Device {
  getBalance(): number | null;
}

module.exports = class OctopusEnergyApp extends Homey.App {

  private savingSessions?: SavingSessionsPoller;

  private dispatches?: DispatchPoller;

  private liveDemand?: LiveDemandSource;

  private balanceCache = new Map<string, { value: number; ts: number }>();

  private balanceInflight = new Map<string, Promise<number>>();

  private krakenClients = new Map<string, { apiKey: string; client: KrakenClient }>();

  private plannedDispatchCache = new Map<string, { value: Dispatch[]; ts: number }>();

  private plannedDispatchInflight = new Map<string, Promise<Dispatch[]>>();

  private completedDispatchCache = new Map<string, { value: Dispatch[]; ts: number }>();

  private completedDispatchInflight = new Map<string, Promise<Dispatch[]>>();

  private deviceCache = new Map<string, { value: SmartFlexDevice[]; ts: number }>();

  private deviceInflight = new Map<string, Promise<SmartFlexDevice[]>>();

  private flexPlannedCache = new Map<string, { value: PlannedInput[]; ts: number }>();

  private flexPlannedInflight = new Map<string, Promise<PlannedInput[]>>();

  private dispatchEligibility = new Map<string, DispatchEligibility>();

  private verifiedLegacyDispatch = new Map<string, boolean>();

  private dispatchRecovery = new Map<string, BackgroundRecovery>();

  private completedWindowCache = new Map<string, { value: CompletedInput[]; ts: number }>();

  private completedWindowInflight = new Map<string, Promise<CompletedInput[]>>();

  private iogTariffCache = new Map<string, {
    value: AccountIogTariff | null; ts: number; nullStreak: number; diag?: IogResolveDiagnostic;
  }>();

  private iogTariffInflight = new Map<string, Promise<AccountIogTariff | null>>();

  private trimMap<T>(map: Map<string, T>, max = 20): void {
    while (map.size > max) {
      const oldest = map.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
  }

  /** One token cache/client per account; a changed key invalidates account data. */
  getKrakenClient(apiKey: string, accountNumber: string): KrakenClient {
    const existing = this.krakenClients.get(accountNumber);
    if (existing?.apiKey === apiKey) return existing.client;
    this.invalidateAccountCaches(accountNumber);
    const client = new KrakenClient(apiKey, accountNumber);
    this.krakenClients.set(accountNumber, { apiKey, client });
    this.trimMap(this.krakenClients);
    return client;
  }

  /** Clear values tied to credentials that have just been repaired/replaced. */
  invalidateAccountCaches(accountNumber: string): void {
    this.krakenClients.delete(accountNumber);
    this.balanceCache.delete(accountNumber);
    this.balanceInflight.delete(accountNumber);
    this.plannedDispatchCache.delete(accountNumber);
    this.plannedDispatchInflight.delete(accountNumber);
    this.completedDispatchCache.delete(accountNumber);
    this.completedDispatchInflight.delete(accountNumber);
    this.deviceCache.delete(accountNumber);
    this.deviceInflight.delete(accountNumber);
    this.flexPlannedCache.delete(accountNumber);
    this.flexPlannedInflight.delete(accountNumber);
    this.dispatchEligibility.delete(accountNumber);
    this.verifiedLegacyDispatch.delete(accountNumber);
    this.dispatchRecovery.delete(accountNumber);
    this.completedWindowCache.delete(accountNumber);
    this.completedWindowInflight.delete(accountNumber);
    const iogPrefix = `${accountNumber}|`;
    for (const key of [...this.iogTariffCache.keys()]) {
      if (key.startsWith(iogPrefix)) this.iogTariffCache.delete(key);
    }
    for (const key of [...this.iogTariffInflight.keys()]) {
      if (key.startsWith(iogPrefix)) this.iogTariffInflight.delete(key);
    }
    // NOTE: deliberately does NOT resetBudget(accountNumber). The Kraken rate
    // limit is account-scoped and independent of which API key is used, so a
    // credential rotation / cache clear must not wipe the account's token bucket
    // or lift an active 429 back-off gate (that would let a repair burst blow the
    // shared limit precisely during recovery).
    this.liveDemand?.invalidate(accountNumber);
  }

  /**
   * Repairing one meter rotates the API key for the WHOLE account, but only the
   * repaired device's store is updated by the repair handler. Sibling meters on
   * the same account keep the stale key and then thrash the shared Kraken client
   * (each sibling refresh recreates it under its own old key) and fail REST auth.
   * Propagate the new key to every sibling on the same account — QUIETLY: update
   * each sibling's stored key and rebuild its clients, WITHOUT an immediate
   * per-sibling refresh (that would burst the shared budget) and WITHOUT resetting
   * the account budget/429 gate. Siblings pick up the new key on their next
   * (jittered) scheduled refresh.
   *
   * Only a same-account key rotation is auto-propagated. An account NUMBER change
   * is NOT propagated: siblings belong to the old account and their meters may not
   * exist on the new account, so they must be repaired individually.
   */
  async propagateRepairedCredentials(
    priorAccountNumber: string, apiKey: string, accountNumber: string, exceptDeviceId: string,
  ): Promise<void> {
    if (accountNumber !== priorAccountNumber) return; // key rotation only
    for (const driverId of ['electricity', 'gas', 'export']) {
      let driver: Homey.Driver;
      try {
        driver = this.homey.drivers.getDriver(driverId);
      } catch (err) {
        continue;
      }
      for (const device of driver.getDevices()) {
        if (String(device.getData().id) === exceptDeviceId) continue;
        if (device.getStoreValue('accountNumber') !== priorAccountNumber) continue;
        if (device.getStoreValue('apiKey') === apiKey) continue; // already current
        const sibling = device as Homey.Device & { reloadCredentials?(key: string): Promise<void> };
        try {
          if (typeof sibling.reloadCredentials === 'function') {
            // eslint-disable-next-line no-await-in-loop
            await sibling.reloadCredentials(apiKey);
          } else {
            // eslint-disable-next-line no-await-in-loop
            await device.setStoreValue('apiKey', apiKey);
          }
        } catch (err) {
          this.error('Could not propagate the repaired API key to a sibling meter:', err);
        }
      }
    }
    // One-time cache/client cleanup so the shared client rebuilds with the new key.
    // Does NOT reset the account budget/429 gate (see invalidateAccountCaches).
    this.invalidateAccountCaches(priorAccountNumber);
  }

  // --- Live Home Mini demand (shared, account-scoped) ---------------------

  /** Subscribe a device to shared live-demand updates for its account. */
  subscribeLiveDemand(creds: LiveDemandCreds, subscriberId: string, onUpdate: (reading: Reading<number>) => void): void {
    this.liveDemand?.subscribe(creds, subscriberId, onUpdate);
  }

  /** Remove a device's live-demand subscription. */
  unsubscribeLiveDemand(accountNumber: string, subscriberId: string): void {
    this.liveDemand?.unsubscribe(accountNumber, subscriberId);
  }

  /** Latest shared live-demand reading for an account, if any. */
  getLiveDemand(accountNumber: string): Reading<number> | null {
    return this.liveDemand?.getLiveDemand(accountNumber) ?? null;
  }

  getLiveDemandStatus(accountNumber: string): LiveDemandStatus | null {
    return this.liveDemand?.getStatus(accountNumber) ?? null;
  }

  isLiveDemandSubscribed(accountNumber: string, subscriberId: string): boolean {
    return this.liveDemand?.hasSubscriber(accountNumber, subscriberId) ?? false;
  }

  getMiniDiagnostics(): (MiniDiagnostics & { budget: ReturnType<typeof budgetDiagnostics> }) | null {
    return this.liveDemand ? { ...this.liveDemand.diagnostics(), budget: budgetDiagnostics() } : null;
  }

  /** Sanitised dispatch presentation snapshot for widgets (deviceId-free). */
  getDispatchView(accountNumber: string): DispatchView | null {
    return this.dispatches?.getAccountView(accountNumber) ?? null;
  }

  /** Account-wide balance with a short TTL cache (dedupes per-device calls). */
  async getCachedBalance(apiKey: string, accountNumber: string): Promise<number> {
    const client = this.getKrakenClient(apiKey, accountNumber);
    const cached = this.balanceCache.get(accountNumber);
    if (cached && Date.now() - cached.ts < 10 * 60_000) return cached.value;
    const inflight = this.balanceInflight.get(accountNumber);
    if (inflight) return inflight;
    const request: Promise<number> = client.getBalance(accountNumber)
      .then((value) => {
        if (this.krakenClients.get(accountNumber)?.client !== client || this.balanceInflight.get(accountNumber) !== request) {
          throw new SupersededAccountRequestError();
        }
        this.balanceCache.set(accountNumber, { value, ts: Date.now() });
        this.trimMap(this.balanceCache);
        return value;
      })
      .finally(() => {
        if (this.balanceInflight.get(accountNumber) === request) this.balanceInflight.delete(accountNumber);
      });
    this.balanceInflight.set(accountNumber, request);
    return request;
  }

  /** Planned dispatches shared by the poller and all devices on an account. */
  async getCachedPlannedDispatches(apiKey: string, accountNumber: string): Promise<Dispatch[]> {
    const cached = this.plannedDispatchCache.get(accountNumber);
    if (cached && Date.now() - cached.ts < 60_000) return cached.value;
    const inflight = this.plannedDispatchInflight.get(accountNumber);
    if (inflight) return inflight;
    const request = this.getKrakenClient(apiKey, accountNumber).getPlannedDispatches(accountNumber)
      .then((value) => {
        this.plannedDispatchCache.set(accountNumber, { value, ts: Date.now() });
        this.trimMap(this.plannedDispatchCache);
        return value;
      })
      .finally(() => this.plannedDispatchInflight.delete(accountNumber));
    this.plannedDispatchInflight.set(accountNumber, request);
    return request;
  }

  /** Completed dispatches change slowly, so share them for four minutes. */
  async getCachedCompletedDispatches(apiKey: string, accountNumber: string): Promise<Dispatch[]> {
    const cached = this.completedDispatchCache.get(accountNumber);
    if (cached && Date.now() - cached.ts < 4 * 60_000) return cached.value;
    const inflight = this.completedDispatchInflight.get(accountNumber);
    if (inflight) return inflight;
    const request = this.getKrakenClient(apiKey, accountNumber).getCompletedDispatches(accountNumber)
      .then((value) => {
        this.completedDispatchCache.set(accountNumber, { value, ts: Date.now() });
        this.trimMap(this.completedDispatchCache);
        return value;
      })
      .finally(() => this.completedDispatchInflight.delete(accountNumber));
    this.completedDispatchInflight.set(accountNumber, request);
    return request;
  }

  // --- Sprint 43: device-aware dispatch acquisition -----------------------

  /** Linked smart-flex devices for an account (long TTL — the list is stable). */
  async getCachedDevices(apiKey: string, accountNumber: string): Promise<SmartFlexDevice[]> {
    const client = this.getKrakenClient(apiKey, accountNumber);
    const cached = this.deviceCache.get(accountNumber);
    if (cached && Date.now() - cached.ts < 30 * 60_000) return cached.value;
    const inflight = this.deviceInflight.get(accountNumber);
    if (inflight) return inflight;
    const request = client.getDevices(accountNumber)
      .then((value) => {
        if (this.krakenClients.get(accountNumber)?.client !== client) {
          throw new Error('Device discovery superseded by credential change');
        }
        this.dispatchEligibility.delete(accountNumber); // fresh evidence invalidates negative cache
        this.deviceCache.set(accountNumber, { value, ts: Date.now() });
        this.trimMap(this.deviceCache);
        return value;
      })
      .finally(() => {
        if (this.deviceInflight.get(accountNumber) === request) this.deviceInflight.delete(accountNumber);
      });
    this.deviceInflight.set(accountNumber, request);
    return request;
  }

  /**
   * Aggregated planned dispatches for an account. Uses device-scoped
   * flexPlannedDispatches for each participating smart-flex device; falls back
   * to the legacy account-scoped planned dispatches when no such device exists.
   * Throws on failure so the caller can retain prior state (never falsely cancel)
   * and surface the error once.
   */
  async getFlexPlanned(apiKey: string, accountNumber: string): Promise<PlannedInput[]> {
    const client = this.getKrakenClient(apiKey, accountNumber);
    const eligibility = this.dispatchEligibility.get(accountNumber);
    if (eligibility?.retryAt && Date.now() < eligibility.retryAt) return [];
    const recovery = this.dispatchRecoveryFor(accountNumber);
    if (!recovery.allowed('dispatch')) throw new Error('Dispatch acquisition paused; retaining previous state');
    const cached = this.flexPlannedCache.get(accountNumber);
    if (cached && Date.now() - cached.ts < 60_000) return cached.value;
    if (!this.flexPlannedInflight.has(accountNumber)) {
      let planFailure: DispatchEligibility | undefined;
      const publishEvidence = (value: DispatchEligibility): void => {
        if (this.krakenClients.get(accountNumber)?.client !== client) {
          throw new Error('Dispatch acquisition superseded by credential change');
        }
        this.setDispatchEligibility(accountNumber, value);
      };
      const request = (async () => {
        const devices = await this.getCachedDevices(apiKey, accountNumber);
        const evidence = deviceEligibility(devices);
        if (!devices.length) {
          // No smart-flex device at all: preserve the legacy account-scoped
          // behaviour (the only case where the account feed is authoritative).
          const legacy = await client.getPlannedDispatches(accountNumber);
          const verified = legacy.length > 0 || this.verifiedLegacyDispatch.get(accountNumber);
          publishEvidence(verified ? {
            state: 'eligible', reason: 'legacy-supported', observedAt: new Date().toISOString(),
          } : evidence);
          if (verified) {
            this.verifiedLegacyDispatch.set(accountNumber, true);
            this.trimMap(this.verifiedLegacyDispatch);
          }
          return legacy.map((d) => ({
            deviceId: 'account', start: d.start, end: d.end, kind: 'unknown' as const,
          }));
        }
        const candidates = devices.filter((d) => d.participating || d.category === 'EV' || d.category === 'CHARGE_POINT');
        if (!candidates.length) {
          publishEvidence(evidence);
          return [];
        }
        // Query each candidate independently so one healthy device's plan is not
        // lost to another's transient error. BUT a per-device failure must never
        // publish a PARTIAL snapshot: the poller/reconciler treats a successful
        // result as authoritative and would cancel the failed device's still-
        // future windows (false dispatch_cancelled/ended). So if ANY candidate
        // rejects, fail closed (throw) — the caller retains prior state. Only an
        // all-success poll is authoritative (an all-empty result is a genuine
        // "no planned dispatches").
        const settled = await Promise.allSettled(
          candidates.map((d) => client.getFlexPlannedDispatches(d.deviceId)),
        );
        const rejected = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
        if (rejected) {
          const failure = dispatchFailure(rejected.reason);
          if (failure.reason === 'provider-error') failure.reason = 'partial-failure';
          planFailure = failure;
          throw rejected.reason instanceof Error ? rejected.reason : new Error(String(rejected.reason));
        }
        publishEvidence(evidence);
        return settled
          .filter((r): r is PromiseFulfilledResult<PlannedInput[]> => r.status === 'fulfilled')
          .flatMap((r) => r.value);
      })()
        .then((value) => {
          if (this.krakenClients.get(accountNumber)?.client !== client) {
            throw new Error('Dispatch acquisition superseded by credential change');
          }
          recovery.success('dispatch');
          this.flexPlannedCache.set(accountNumber, { value, ts: Date.now() });
          this.trimMap(this.flexPlannedCache);
          return value;
        })
        .catch((err) => {
          if (this.krakenClients.get(accountNumber)?.client === client) {
            recovery.failure('dispatch', err);
            this.setDispatchEligibility(accountNumber, planFailure ?? dispatchFailure(err));
          }
          throw err;
        })
        .finally(() => {
          if (this.flexPlannedInflight.get(accountNumber) === request) this.flexPlannedInflight.delete(accountNumber);
        });
      this.flexPlannedInflight.set(accountNumber, request);
    }
    return this.flexPlannedInflight.get(accountNumber)!;
  }

  /** Cache-only evidence for poller/widgets; never performs discovery. */
  getDispatchEligibility(accountNumber: string): DispatchEligibility {
    return {
      ...(this.dispatchEligibility.get(accountNumber) ?? {
        state: 'unknown', reason: 'no-device', observedAt: new Date().toISOString(),
      }),
    };
  }

  private setDispatchEligibility(accountNumber: string, value: DispatchEligibility): void {
    const negative = value.state === 'ineligible' || value.state === 'unknown';
    this.dispatchEligibility.set(accountNumber, {
      ...value, ...(negative ? { retryAt: Date.now() + 30 * 60_000 } : {}),
    });
    this.trimMap(this.dispatchEligibility);
  }

  private dispatchRecoveryFor(accountNumber: string): BackgroundRecovery {
    let recovery = this.dispatchRecovery.get(accountNumber);
    if (!recovery) {
      recovery = new BackgroundRecovery();
      this.dispatchRecovery.set(accountNumber, recovery);
      this.trimMap(this.dispatchRecovery);
    }
    return recovery;
  }

  /** Completed dispatch windows (with kWh delta) shared for four minutes. */
  async getCachedCompletedWindows(apiKey: string, accountNumber: string): Promise<CompletedInput[]> {
    const client = this.getKrakenClient(apiKey, accountNumber);
    const recovery = this.dispatchRecoveryFor(accountNumber);
    if (!recovery.allowed('completed')) {
      throw new KrakenApiError(recovery.state('completed')?.status ?? 0,
        'Completed dispatch acquisition paused; retaining previous state');
    }
    const cached = this.completedWindowCache.get(accountNumber);
    if (cached && Date.now() - cached.ts < 4 * 60_000) return cached.value;
    const inflight = this.completedWindowInflight.get(accountNumber);
    if (inflight) return inflight;
    const request = client.getCompletedDispatchWindows(accountNumber)
      .then((value) => {
        if (this.krakenClients.get(accountNumber)?.client !== client) {
          throw new Error('Completed dispatch read superseded by credential change');
        }
        recovery.success('completed');
        this.completedWindowCache.set(accountNumber, { value, ts: Date.now() });
        this.trimMap(this.completedWindowCache);
        return value;
      })
      .catch((err) => {
        if (this.krakenClients.get(accountNumber)?.client === client) recovery.failure('completed', err);
        throw err;
      })
      .finally(() => {
        if (this.completedWindowInflight.get(accountNumber) === request) this.completedWindowInflight.delete(accountNumber);
      });
    this.completedWindowInflight.set(accountNumber, request);
    return request;
  }

  /**
   * Active IOG tariff (household day/night + separate EV device rates) shared
   * across the meter's price-recovery path and the Sprint 44 effective-rate
   * view. Long TTL (30 min) + inflight dedup so it costs the F0 budget at most
   * one `core`-priority GraphQL call per account per half-hour. Returns null on
   * failure (fail closed — never fabricates rates).
   */
  async getCachedIogTariff(
    apiKey: string, accountNumber: string, tariffCode: string, productCode: string,
    onResolve?: (diagnostic: IogResolveDiagnostic) => void,
  ): Promise<AccountIogTariff | null> {
    const client = this.getKrakenClient(apiKey, accountNumber);
    const key = `${accountNumber}|${tariffCode}|${productCode}`;
    const cached = this.iogTariffCache.get(key);
    if (cached && Date.now() - cached.ts < this.iogTariffTtl(cached)) {
      // Replay the last census on a cache hit so the caller's periodic price-gap
      // diagnostic reflects the real resolution instead of going stale.
      if (cached.diag) onResolve?.(cached.diag);
      return cached.value;
    }
    const inflight = this.iogTariffInflight.get(key);
    if (inflight) return inflight;
    let lastDiag: IogResolveDiagnostic | undefined;
    const captureDiag = (d: IogResolveDiagnostic): void => {
      lastDiag = d;
    };
    const request: Promise<AccountIogTariff | null> = client
      .getActiveIogTariff(accountNumber, tariffCode, productCode, captureDiag)
      .then((value) => {
        if (this.krakenClients.get(accountNumber)?.client !== client || this.iogTariffInflight.get(key) !== request) {
          throw new SupersededAccountRequestError();
        }
        // A resolved household schedule is effectively fixed (day/night rates
        // change only at contract/price-cap boundaries), so cache it for 6h — a
        // persistent null backs off exponentially (30m → 6h) so a broken account
        // stops paying a `core` Kraken token every 30 min for nothing.
        const priorNulls = value === null ? (this.iogTariffCache.get(key)?.nullStreak ?? 0) + 1 : 0;
        this.iogTariffCache.set(key, {
          value, ts: Date.now(), nullStreak: priorNulls, diag: lastDiag,
        });
        this.trimMap(this.iogTariffCache);
        if (lastDiag) onResolve?.(lastDiag);
        return value;
      })
      .finally(() => {
        if (this.iogTariffInflight.get(key) === request) this.iogTariffInflight.delete(key);
      });
    this.iogTariffInflight.set(key, request);
    return request;
  }

  /** Cache lifetime for an IOG tariff entry: 6h for a fixed day/night value
   *  (bounded by the agreement's validTo); a HalfHourly agreement carries a
   *  DYNAMIC price series, so cap it to its row horizon (and refresh at least
   *  every 30 min so the forward series stays current); exponential 30m→6h
   *  backoff for a persistent null. */
  private iogTariffTtl(entry: { value: AccountIogTariff | null; ts: number; nullStreak: number }): number {
    if (entry.value === null) {
      return Math.min(30 * 60_000 * 2 ** Math.max(0, entry.nullStreak - 1), 6 * 3600_000);
    }
    const sixHours = 6 * 3600_000;
    const rows = entry.value.unitRates;
    if (rows && rows.length) {
      // Cache only while the returned rows can still price "now"; never the 6h
      // used for fixed rates (which would leave a stale half-hourly series).
      const lastTo = rows.reduce((max, r) => {
        const t = r.validTo ? Date.parse(r.validTo) : Infinity;
        return Number.isFinite(t) && t > max ? t : max;
      }, 0);
      const horizon = lastTo > 0 ? Math.max(0, lastTo - entry.ts) : sixHours;
      // Refresh at the row horizon when it is sooner than 30 min (a 1-min floor
      // avoids hammering); never keep an expired half-hourly series cached.
      return Math.max(60_000, Math.min(30 * 60_000, horizon));
    }
    const validTo = entry.value.validTo ? Date.parse(entry.value.validTo) : NaN;
    if (Number.isFinite(validTo)) return Math.max(0, Math.min(sixHours, validTo - entry.ts));
    return sixHours;
  }

  /** Drop only the IOG-tariff cache for an account (e.g. after the household code
   *  is adopted) WITHOUT resetting the budget or other account caches. */
  invalidateIogTariff(accountNumber: string): void {
    const prefix = `${accountNumber}|`;
    for (const key of [...this.iogTariffCache.keys()]) {
      if (key.startsWith(prefix)) this.iogTariffCache.delete(key);
    }
    for (const key of [...this.iogTariffInflight.keys()]) {
      if (key.startsWith(prefix)) this.iogTariffInflight.delete(key);
    }
  }

  async onInit(): Promise<void> {
    this.registerBalanceFlowCards();
    this.registerBudgetFlowCards();
    this.registerSavingSessionCards();
    this.savingSessions = new SavingSessionsPoller(this);
    this.savingSessions.start();
    this.dispatches = new DispatchPoller(this);
    this.registerDispatchCards();
    this.dispatches.start();
    this.startLiveDemand();
    this.log('Octopus Energy app has been initialized');
  }

  /** Create the shared live-demand source and track the cadence setting. */
  private startLiveDemand(): void {
    const cadence = Number(this.homey.settings.get('live_demand_cadence_s')) || 120;
    this.liveDemand = new LiveDemandSource({
      getClient: (creds) => this.getKrakenClient(creds.apiKey, creds.accountNumber),
      setInterval: (fn, ms) => this.homey.setInterval(fn, ms),
      clearInterval: (handle) => this.homey.clearInterval(handle as NodeJS.Timeout),
      now: () => Date.now(),
      onError: (message, err) => this.error(message, err),
      onDiagnostics: (snapshot) => this.log('Mini diagnostics (identifier-free):', JSON.stringify({ ...snapshot, budget: budgetDiagnostics() })),
    }, cadence);
    this.log('Mini source ready; live-power device subscriptions initialise separately.');
    this.homey.settings.on('set', (key: string) => {
      if (key === 'live_demand_cadence_s') {
        this.liveDemand?.setCadenceSeconds(Number(this.homey.settings.get('live_demand_cadence_s')) || 120);
      }
    });
  }

  /** Aggregate, identifier-free live-data diagnostics snapshot. */
  liveDataDiagnostics(): { budget: ReturnType<typeof budgetDiagnostics>; liveAccounts: number } {
    return { budget: budgetDiagnostics(), liveAccounts: this.liveDemand?.activeAccounts() ?? 0 };
  }

  async onUninit(): Promise<void> {
    this.savingSessions?.stop();
    this.dispatches?.stop();
    this.liveDemand?.stopAll();
  }

  /** App-level Saving Session + Power Up (Free Electricity) Flow cards. */
  private registerSavingSessionCards(): void {
    this.homey.flow.getTriggerCard('saving_session_starting_soon')
      .registerRunListener(async (args: { lead: number }, state: { minutesUntil: number }) => state.minutesUntil <= args.lead && state.minutesUntil > args.lead - 15);
    this.homey.flow.getTriggerCard('free_electricity_starting_soon')
      .registerRunListener(async (args: { lead: number }, state: { minutesUntil: number }) => state.minutesUntil <= args.lead && state.minutesUntil > args.lead - 15);
    this.homey.flow.getConditionCard('free_electricity_active')
      .registerRunListener(async () => this.isFreeElectricityActive());
  }

  /**
   * True when any account currently has a running Power Up (Free Electricity)
   * window. Reads the poller-maintained state only (no Kraken request), and
   * fails closed (false) when there is no data yet.
   */
  private isFreeElectricityActive(): boolean {
    const all = (this.homey.settings.get('saving_sessions_state_v2') || {}) as Record<string, { feActiveUntil?: number }>;
    const now = Date.now();
    return Object.values(all).some((entry) => typeof entry.feActiveUntil === 'number' && entry.feActiveUntil > now);
  }

  /** App-level Intelligent Octopus Go dispatch condition. */
  private registerDispatchCards(): void {
    this.homey.flow.getConditionCard('dispatch_active')
      .registerRunListener(async () => Boolean(this.dispatches?.isActive()));
    this.homey.flow.getConditionCard('ev_boost_active')
      .registerRunListener(async () => Boolean(this.dispatches?.isBoosting()));
  }

  /** App-level budget and standing-charge Flow triggers (device-scoped). */
  private registerBudgetFlowCards(): void {
    this.homey.flow.getTriggerCard('cost_today_above')
      .registerRunListener(async (
        args: { device: Homey.Device; amount: number },
        state: { deviceId: string; cost: number; previous: number },
      ) => args.device.getData().id === state.deviceId
        && crossedAbove(state.cost, state.previous, args.amount));

    this.homey.flow.getTriggerCard('usage_today_above')
      .registerRunListener(async (
        args: { device: Homey.Device; amount: number },
        state: { deviceId: string; usage: number; previous: number },
      ) => args.device.getData().id === state.deviceId
        && crossedAbove(state.usage, state.previous, args.amount));

    this.homey.flow.getTriggerCard('monthly_cost_above')
      .registerRunListener(async (
        args: { device: Homey.Device; amount: number },
        state: { deviceId: string; cost: number; previous: number },
      ) => args.device.getData().id === state.deviceId
        && crossedAbove(state.cost, state.previous, args.amount));

    this.homey.flow.getTriggerCard('projected_cost_above')
      .registerRunListener(async (
        args: { device: Homey.Device; amount: number },
        state: { deviceId: string; projected: number; previous: number },
      ) => args.device.getData().id === state.deviceId
        && crossedAbove(state.projected, state.previous, args.amount));

    this.homey.flow.getTriggerCard('standing_charge_changed')
      .registerRunListener(async (
        args: { device: Homey.Device },
        state: { deviceId: string },
      ) => args.device.getData().id === state.deviceId);

    this.homey.flow.getTriggerCard('tariff_changed')
      .registerRunListener(async (
        args: { device: Homey.Device },
        state: { deviceId: string },
      ) => args.device.getData().id === state.deviceId);
  }

  /** App-level account-balance Flow cards, scoped to a chosen meter device. */
  private registerBalanceFlowCards(): void {
    const { flow } = this.homey;

    flow.getTriggerCard('balance_changed')
      .registerRunListener(async (
        args: { device: Homey.Device },
        state: { deviceId: string },
      ) => args.device.getData().id === state.deviceId);

    flow.getTriggerCard('balance_below')
      .registerRunListener(async (
        args: { device: Homey.Device; amount: number },
        state: { deviceId: string; balance: number; previous?: number | null },
      ) => args.device.getData().id === state.deviceId && crossedBelow(state.balance, state.previous, args.amount));

    flow.getConditionCard('balance_below_now')
      .registerRunListener(async (args: { device: BalanceDevice; amount: number }) => {
        const balance = args.device.getBalance();
        return balance !== null && balance < args.amount;
      });
  }

};
