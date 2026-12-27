'use strict';

import Homey from 'homey';
import {
  goCosts, goReport, meterAgreements, covers,
} from './reporting/goCosts';
import {
  OctopusClient, FuelType, OctopusApiError, Agreement,
} from './OctopusClient';
import { BackgroundRecovery } from './BackgroundRecovery';
import { inspectCoverage, Coverage } from './pricing/coverage';
import { compareLoad, compareSurplus, finishTime } from './planning/loadAdvice';
import { tariffStatus } from './pricing/tariffStatus';
import { buildPriceWidgetDay } from './pricing/widgetDay';
import { ResponseLimitError } from './http';
import {
  KrakenClient, AccountIogTariff, IogResolveDiagnostic, SupersededAccountRequestError,
} from './KrakenClient';
import { isBudgetError } from './KrakenBudget';
import { opaqueKeyMigrating, opaqueKey } from './diagnosticsKey';
import { FreshnessState } from './freshness';
import {
  Rate, rateAt, valueOf, sumConsumption, cheapestRate, cheapestWindow,
  isCheapestSlotNow, priceLevel, PriceLevel, cheapestSlots, rateCovers, ratesInWindow,
  regionFromTariff, isTwoRegister, expensiveWindow, ConsumptionRecord,
} from './rates';
import { daysSpanned, estimateAnnualCost } from './compare';
import { resolveBillingPeriod } from './billing/period';
import { computeBillingSummary } from './billing/aggregate';
import {
  consumptionCostPence, windowCostPence, standingChargePence, peakOffPeakCostPence, recordCostPence, CostOptions, CostCoverageError,
} from './reporting/cost';
import { contiguousSettledThrough } from './reporting/settlement';
import { DispatchView, SmartFlexDevice } from './dispatch/types';
import {
  computeEffectiveRate, EffectiveDispatchKind, EffectiveRateResult,
} from './effectiveRate';
import {
  TieStrategy, createSeededRandom, seedToUint32, selectCheapestWindow,
  selectExpensiveWindow, planEnergy,
} from './planner/tie';
import {
  analysePriceWindow, classifyBand, estimatePlanSavings, RelativeBand,
} from './analytics/priceAnalytics';
import {
  localMidnight as tzLocalMidnight, localMonthStart as tzLocalMonthStart,
  localDateParts as tzLocalDateParts, daysInLocalMonth as tzDaysInLocalMonth,
  elapsedLocalMonthDays as tzElapsedLocalMonthDays, zonedTime as tzZonedTime,
  tzOffsetMs as tzOffset,
  nextLocalDeadline,
} from './timezone';
import { replayTariffs } from './reporting/tariffReplay';
import {
  latestEnergyDay, HalfHour, ukDay, priceDay,
} from './reporting/dailyReplay';
import { redactSecrets, maskAccount as maskAccountId } from './redact';
import { DeviceScheduler } from './DeviceScheduler';
import { refreshHealthDecision, RefreshHealthDecision } from './health';
import {
  iogUnitRatesToRates, synthesiseIogDayNightRates, isFlatUnitRates, iogFlatDayRate,
  iogHouseholdBands, iogRateTypeSummary, hasConflictingIogIntervals,
} from './pricing/iogSchedule';
import { evaluateTargetRate, TargetRateResult } from './planning/targetRate';
import {
  evaluatePriceAvailability, evaluatePriceBand, evaluateBoundedSlots, evaluateThresholdCapacity,
} from './planning/priceAvailability';
import {
  ChargingPlanController, reconcileChargingPlan, describeChargingPlan, chargingPlanView,
} from './planning/chargingPlan';
import { dataHealthView } from './statusPresentation';
import { CostCarbonPlan, evaluateCostCarbonPlan } from './planning/costCarbon';
import {
  rankTariffs, TariffCandidateInput, TariffVolatility,
} from './compare/tariffComparison';
import { isRecoverablePriceGapError } from './pricing/priceGap';
import { computeCumulativeUpdate } from './consumption/cumulative';
import {
  computeRatesHorizon, computeUpcomingExtremes, isWithinCheapestPercentile,
} from './planning/window';

// Re-exported for backward compatibility with existing importers/tests.
export { refreshHealthDecision };
export type { RefreshHealthDecision };

function mustStopPriceRecovery(err: unknown): boolean {
  return err instanceof ResponseLimitError || err instanceof SyntaxError || err instanceof SupersededAccountRequestError
    || isBudgetError(err) || (err as { status?: number })?.status === 429;
}

export interface MeterStore {
  apiKey: string;
  accountNumber: string;
  mpxn: string;
  serial: string;
  fuel: FuelType;
  isExport: boolean;
  productCode: string | null;
  tariffCode: string | null;
}

export interface MeterSettings {
  poll_interval: number;
  vat: 'inc' | 'exc';
  cheap_threshold: number;
  expensive_threshold: number;
}

/** One settled day of usage for the history breakdown (BL-18b). */
export interface DailyUsage {
  date: string;
  kWh: number;
}

/** Freshness of a single data source: its state, when it last succeeded, and its
 *  age. `unknown` = never fetched (no last value); `stale` = a last value exists
 *  but is older than the source's expected refresh window; `current` = fresh. */
export interface SourceFreshness {
  state: FreshnessState;
  updatedAt: string | null;
  ageMs: number | null;
}

export interface DataFreshness {
  updatedAt: string | null;
  stale: boolean;
  problem: boolean;
  /** Per-source freshness (price, consumption, carbon, balance, billing, …) so a
   *  widget or Flow can tell that ONE domain is stale even when the device last
   *  refreshed OK overall (R-017/BB-06). Derived from each area's `lastSuccess`
   *  diagnostic; the last known value is always retained (never blanked). */
  sources: Record<string, SourceFreshness>;
}

interface IntegrationDiagnostic {
  lastAttempt: string;
  lastSuccess?: string;
  lastError?: string;
  coverageUnavailable?: boolean;
  /** Last time this area was skipped to protect the shared API budget (a soft
   *  retained-value skip, not a fault). */
  lastSkip?: string;
}

const MONTHLY_COST_INTERVAL_MS = 2 * 3600_000;

/**
 * Shared base for the electricity and gas meter devices. Owns the API clients,
 * the refresh schedule, and the common price / standing-charge / balance logic.
 * Fuel-specific behaviour (e.g. consumption units, Flow cards) is layered on by
 * the concrete driver subclasses.
 */
export class OctopusMeterDevice extends Homey.Device {

  protected client!: OctopusClient;

  protected kraken!: KrakenClient;

  protected rates: Rate[] = [];

  protected nightRates: Rate[] = [];

  protected standingRates: Rate[] = [];

  protected currentPrice: number | null = null;

  /** Provenance of `this.rates`: REST is settlement-authoritative; the IOG
   *  GraphQL base-schedule fallback is NOT, so finalised prices are only ever
   *  derived when this is 'rest'. */
  protected rateSource: 'rest' | 'iog-fallback' | 'unknown' = 'unknown';

  protected currentBalance: number | null = null;

  private balanceHistory: { date: string; balance: number }[] = [];

  getBalanceHistory() {
    return (this.balanceHistory || []).map((r) => ({ ...r }));
  }

  private lastBillingRefresh = 0;
  private importAgreements: Agreement[] = [];

  private goHistory?: { tariff: string; report: ReturnType<typeof goCosts> };

  private recentDay?: { tariff: string; incVat: boolean; date: string; intervals: HalfHour[]; observed: number };

  getRecentDay() {
    const d = this.recentDay;
    if (!d || this.store().tariffCode !== d.tariff || this.vatInc() !== d.incVat) return null;
    return { date: d.date, intervals: d.intervals, stale: Date.now() - d.observed > 3 * 3600000 };
  }

  getGoCosts() {
    const history = this.goHistory;
    const meter = this.store();
    if (meter.isExport || !/^GO(?:-|$)/i.test(meter.productCode || '')) return null;
    if (!history?.report || history.tariff !== meter.tariffCode || history.report.incVat !== this.vatInc()) {
      return goReport({
        due: '', night: null, full: null, observed: Date.now(), incVat: this.vatInc(),
      }, Date.now());
    }
    return goReport(history.report, Date.now());
  }

  private energyDay?: { tariff: string; exportTariff?: string; exportPoint?: string; value: ReturnType<typeof latestEnergyDay> };

  private pairedExport(): MeterStore | undefined {
    const s = this.store();
    const matches = (this.homey.drivers?.getDriver('export')?.getDevices() || [])
      .map((m) => (m as OctopusMeterDevice).store())
      .filter((m) => m.isExport && m.accountNumber === s.accountNumber && m.serial && m.serial === s.serial
        && m.mpxn && m.mpxn !== s.mpxn);
    return matches.length === 1 ? matches[0] : undefined;
  }

  getEnergyDay() {
    const cached = this.energyDay;
    const day = cached?.value;
    if (!cached || !day || cached.tariff !== this.store().tariffCode || day.incVat !== this.vatInc()) return null;
    const paired = this.pairedExport();
    const valid = paired && paired.mpxn === cached.exportPoint && paired.tariffCode === cached.exportTariff;
    return {
      ...day,
      paired: !!paired,
      credit: valid ? day.credit : null,
      net: valid ? day.net : null,
      stale: Date.now() - day.observed > 3 * 3600000,
    };
  }

  private previousUsage: number | null = null;

  private previousCostToday: number | null = null;

  private previousMonthCost: number | null = null;

  private previousProjectedCost: number | null = null;

  private dailyUsageCache: { ts: number; days: number; value: DailyUsage[] } | null = null;

  private recovery?: BackgroundRecovery;

  private effectiveRateCache: { ts: number; value: EffectiveRateResult | null } | null = null;

  private previousStanding: number | null = null;

  private scheduler: DeviceScheduler | null = null;

  private chargingController: ChargingPlanController | null = null;

  private refreshing = false;

  private refreshPromise: Promise<void> | null = null;

  /** Epoch ms when the current refresh began, for the stuck-lock watchdog. */
  private refreshStartedAt = 0;

  /** Monotonic refresh generation. Bumped for every NEW refresh, including a
   *  watchdog-forced replacement of a stuck one. A superseded (stale) refresh
   *  compares its captured generation against this to fence off its writes so it
   *  can never overwrite fresher data (notably the cumulative meter). */
  private refreshGeneration = 0;

  /** Serialises cumulative-meter commits so overlapping refreshes cannot
   *  interleave the read-modify-write and double-count. See commitCumulative. */
  private cumulativeCommit: Promise<void> = Promise.resolve();

  private lastTariffCheck = 0;

  /** Epoch ms of the last forced price-gap recovery (rediscovery + variant),
   *  throttled so a persistent gap does not churn REST every refresh. */
  private lastForcedRecoveryAt = 0;

  /** Last identifier-free IOG agreement-resolution summary, for diagnostics. */
  private lastIogResolve: IogResolveDiagnostic | null = null;

  private lastStandingRefresh = 0;

  private lastMonthlyRefresh = 0;

  private lastPointsRefresh = 0;

  private pointsUnsupportedUntil = 0;

  private pointsUnsupportedLogged = false;

  private notified401 = false;

  private consecutiveTotalFailures = 0;

  private lastHealthyRefreshAt = 0;

  private diagnosticUpdates: Record<string, IntegrationDiagnostic> = {};

  async onInit(): Promise<void> {
    this.lastHealthyRefreshAt = Number(this.getStoreValue('lastHealthyRefreshAt')) || 0;
    this.buildClients();
    await this.ensureRegisterCapabilities();
    await this.onInitExtra();
    await this.refresh().catch((err) => this.error('Initial refresh failed:', err));
    this.scheduleRefresh();
    this.log(`${this.store().fuel} meter initialised: ${this.getName()}`);
  }

  /** Add/remove day & night rate capabilities depending on the tariff type. */
  protected async ensureRegisterCapabilities(): Promise<void> {
    const two = this.isTwoRegisterTariff();
    for (const cap of ['octopus_price_day', 'octopus_price_night']) {
      if (two && !this.hasCapability(cap)) {
        await this.addCapability(cap).catch((err) => this.error(`Add ${cap} failed:`, err));
      } else if (!two && this.hasCapability(cap)) {
        await this.removeCapability(cap).catch((err) => this.error(`Remove ${cap} failed:`, err));
      }
    }
  }

  protected isTwoRegisterTariff(): boolean {
    return isTwoRegister(this.store().tariffCode ?? '');
  }

  /** Hook for subclasses to add capabilities/listeners before the first refresh. */
  protected async onInitExtra(): Promise<void> {
    // no-op by default
  }

  protected store(): MeterStore {
    return {
      apiKey: this.getStoreValue('apiKey'),
      accountNumber: this.getStoreValue('accountNumber'),
      mpxn: this.getStoreValue('mpxn'),
      serial: this.getStoreValue('serial'),
      fuel: this.getStoreValue('fuel'),
      isExport: Boolean(this.getStoreValue('isExport')),
      productCode: this.getStoreValue('productCode'),
      tariffCode: this.getStoreValue('tariffCode'),
    };
  }

  protected settings(): MeterSettings {
    return this.getSettings() as MeterSettings;
  }

  protected vatInc(): boolean {
    return this.settings().vat !== 'exc';
  }

  private clearTariffReports() {
    this.energyDay = undefined;
    this.recentDay = undefined;
    this.goHistory = undefined;
    this.replay = undefined;
    this.lastBillingRefresh = 0;
  }

  protected buildClients(): void {
    this.clearTariffReports();
    this.importAgreements = [];
    this.lastTariffCheck = 0;
    this.nextReplay = 0;
    const { apiKey, accountNumber } = this.store();
    if (this.client) this.refreshGeneration += 1; // Fence a refresh still using the previous credentials.
    this.client = new OctopusClient({ apiKey, accountNumber });
    const app = this.homey.app as Homey.App & {
      getKrakenClient?(key: string, account: string): KrakenClient;
    };
    this.kraken = app.getKrakenClient?.(apiKey, accountNumber) ?? new KrakenClient(apiKey, accountNumber);
  }

  // --- Data access for Flow cards / subclasses -----------------------------

  /** Cached forward-looking unit rates (sorted ascending elsewhere). */
  getRates(): Rate[] {
    return this.rates;
  }

  /** Preserve real elapsed positions, including missing slots and long Go prices. */
  getTimeline() {
    const step = 1800000;
    const start = Math.floor(Date.now() / step) * step;
    const two = this.isTwoRegisterTariff();
    const inc = this.vatInc();
    const prices = Array.from({ length: 24 }, (_, i) => {
      const t = start + i * step;
      const iso = new Date(t).toISOString();
      const rates = two && this.isNightTime(iso) ? this.nightRates : this.rates;
      const complete = inspectCoverage(rates, t, t + step, inc).state === 'complete';
      const rate = complete && rateAt(rates, new Date(t));
      return { start: iso, price: rate ? Number(valueOf(rate, inc).toFixed(2)) : null };
    });
    const app = this.homey.app as Homey.App & { getSessionCalendar?(account: string): unknown };
    return { prices, sessions: app.getSessionCalendar?.(this.store().accountNumber), dispatch: this.getDispatchView() };
  }

  /** Upcoming half-hourly prices (VAT per setting) for the next `hours`. */
  getUpcomingPrices(hours = 12): Array<{ start: string; price: number }> {
    const now = Date.now();
    const to = new Date(now + hours * 3600_000);
    const from = new Date(now - 30 * 60_000);
    return ratesInWindow(this.rates, from, to).map((r) => ({
      start: r.valid_from,
      price: Number(valueOf(r, this.vatInc()).toFixed(2)),
    }));
  }

  /** The current unit rate value (p/kWh), VAT per the device setting. */
  getCurrentPrice(): number | null {
    return this.currentPrice;
  }

  /** New charging cards read only the selected meter's fresh cached rates. */
  getThresholdSlots(price: number, within: number, at: number = Date.now()) {
    const freshness = this.getDataFreshness();
    const hours = Number(within);
    if (!Number.isFinite(hours) || hours <= 0 || hours > 48) throw new Error('Choose a horizon greater than 0 and at most 48 hours.');
    const result = evaluatePriceAvailability(this.rates.map((rate) => ({
      ...rate, value_inc_vat: valueOf(rate, this.vatInc()),
    })), {
      from: at,
      to: at + hours * 3600000,
      threshold: price,
      fresh: !freshness.problem && freshness.sources.prices?.state === 'current',
    });
    if (result.status === 'unknown') throw new Error('Price data is unavailable, stale or incomplete for this horizon.');
    return result;
  }

  private chargingSnapshot() {
    const freshness = this.getDataFreshness();
    const source = freshness.sources.prices;
    const poll = Math.max(5, Number(this.getSetting('poll_interval')) || 30);
    const until = source?.updatedAt
      ? Date.parse(source.updatedAt) + Math.max(20, poll * 2.5) * 60000 : 0;
    return {
      rows: this.rates.map((rate) => ({ ...rate, value_inc_vat: valueOf(rate, this.vatInc()) })),
      fresh: { current: !freshness.problem && source?.state === 'current' && until > Date.now(), until },
    };
  }

  getThresholdSlotsBefore(price: number, by: string) {
    const snapshot = this.chargingSnapshot();
    const result = evaluatePriceAvailability(snapshot.rows, {
      from: Date.now(),
      to: nextLocalDeadline(by, this.homey.clock.getTimezone()),
      threshold: price,
      fresh: snapshot.fresh.current,
    });
    if (result.status === 'unknown') throw new Error('Price horizon before the deadline is unavailable or incomplete.');
    return result;
  }

  hasEnoughThresholdTimeBefore(price: number, by: string, duration: number): boolean {
    const now = Date.now();
    const snapshot = this.chargingSnapshot();
    const result = evaluateThresholdCapacity(snapshot.rows, {
      from: now,
      to: nextLocalDeadline(by, this.homey.clock.getTimezone(), now),
      threshold: price,
      fresh: snapshot.fresh.current,
      duration,
    });
    if (result.status === 'unknown') throw new Error('Choose a valid duration with complete fresh prices before the deadline.');
    return result.status === 'sufficient';
  }

  private chargingPlanController(): ChargingPlanController {
    if (!this.chargingController) {
      this.chargingController = new ChargingPlanController({
        now: () => Date.now(),
        host: this.homey,
        load: () => this.getStoreValue('charging_plan_v1'),
        save: (state: unknown) => this.setStoreValue('charging_plan_v1', state),
        snapshot: () => this.chargingSnapshot(),
        emit: async (edge: string, state: { status: string; reason: string | null }) => {
          const id = edge === 'started' ? 'charging_plan_run_started' : 'charging_plan_run_ended';
          await this.homey.flow.getDeviceTriggerCard(id).trigger(this, {
            status: state.status, reason: state.reason ?? 'selected-run-boundary',
          });
        },
        error: () => this.error('Charging plan eligibility update failed; independent battery stop guard remains required.'),
        emitDecision: async (state: unknown, now: number) => {
          const description = describeChargingPlan(state, now);
          await this.homey.flow.getDeviceTriggerCard('charging_plan_decision_changed').trigger(this, {
            decision: description.decision,
            explanation: description.explanation,
            observed_at: new Date(now).toISOString(),
          });
        },
      });
    }
    return this.chargingController;
  }

  async configureChargingPlan(mode: string, price: number, by: string, duration: number, fallback: string, maximum: number) {
    if (!['off', 'on'].includes(fallback)) throw new Error('Choose fallback on or off.');
    return this.chargingPlanController().configure({
      mode,
      price,
      deadline: nextLocalDeadline(by, this.homey.clock.getTimezone()),
      duration: mode === 'all' ? 0 : duration,
      fallback: mode === 'all' ? false : fallback === 'on',
      maximum: mode === 'all' ? price : maximum,
    });
  }

  getChargingPlanEligibility(): boolean {
    const previous = this.getStoreValue('charging_plan_v1');
    if (!previous?.policy) throw new Error('No charging plan configured for this meter.');
    const snapshot = this.chargingSnapshot();
    const result = reconcileChargingPlan(previous, previous.policy, snapshot.rows, snapshot.fresh, Date.now());
    if (result.state.status === 'unknown') throw new Error('Charging plan data is unavailable, stale or incomplete.');
    return result.state.active;
  }

  /** Read-only diagnostic. Conditions must reject unknown/unconfigured for inversion safety. */
  getChargingPlanStatus() {
    const previous = this.getStoreValue('charging_plan_v1');
    const now = Date.now();
    const snapshot = previous?.policy ? this.chargingSnapshot() : null;
    const state = snapshot
      ? reconcileChargingPlan(previous, previous.policy, snapshot.rows, snapshot.fresh, now).state : null;
    return {
      ...describeChargingPlan(state, now),
      status: state?.status ?? 'unconfigured',
      selection: state?.selection ?? 'none',
      active: state?.active ?? false,
      estimate_label: 'Planned eligibility and time, not measured charging, delivered energy or battery SOC; battery safeguards remain required',
    };
  }

  getChargingPlanView() {
    try {
      const previous = this.getStoreValue('charging_plan_v1');
      const now = Date.now();
      const snapshot = previous?.policy ? this.chargingSnapshot() : null;
      const state = snapshot
        ? reconcileChargingPlan(previous, previous.policy, snapshot.rows, snapshot.fresh, now).state : null;
      return chargingPlanView(state, now, this.homey.clock.getTimezone());
    } catch (err) {
      return {
        configured: true, decision: 'unavailable', explanation: 'The cached plan cannot be evaluated safely. Charging eligibility is unavailable; review the plan before configuring again.', slots: [],
      };
    }
  }

  getDataHealthView() {
    return dataHealthView(this.getDataFreshness(), this.getDispatchView());
  }

  async cancelChargingPlan(): Promise<void> {
    await this.chargingPlanController().cancel();
  }

  protected async updateChargingPlanFromCache(): Promise<void> {
    if (!this.getStoreValue?.('charging_plan_v1')) return;
    await this.chargingPlanController().update();
  }

  isInThresholdSlot(price: number, within: number): boolean {
    const at = Date.now();
    return this.getThresholdSlots(price, within, at).slots.some((slot) => slot.start <= at && at < slot.end);
  }

  getBoundedThresholdSlots(price: number, within: number, duration: number, fallback: boolean, maximum: number) {
    this.getThresholdSlots(price, within); // Same freshness, argument and full-coverage gate.
    const at = Date.now();
    const result = evaluateBoundedSlots(this.rates.map((rate) => ({
      ...rate, value_inc_vat: valueOf(rate, this.vatInc()),
    })), {
      from: at,
      to: at + Number(within) * 3600000,
      threshold: price,
      fresh: true,
      duration,
      fallback,
      maximum,
    });
    if (result.status === 'unknown') throw new Error('Invalid bounded charging policy or unavailable horizon.');
    return result;
  }

  getConfiguredPriceBand(green: number, yellow: number, orange: number): string {
    const freshness = this.getDataFreshness();
    if (freshness.problem || freshness.sources.prices?.state !== 'current') throw new Error('Current price data is unavailable or stale.');
    const current = rateAt(this.rates, new Date());
    const band = evaluatePriceBand(current ? valueOf(current, this.vatInc()) : null, {
      greenMax: green, yellowMax: yellow, orangeMax: orange,
    });
    if (band === 'unknown') throw new Error('Current price or ordered band thresholds are unavailable.');
    return band;
  }

  /** Widget-safe freshness summary without exposing credentials or raw errors. */
  getDataFreshness(): DataFreshness {
    const pollMinutes = Math.max(5, Number(this.getSetting('poll_interval')) || 30);
    const maxAgeMs = Math.max(20, pollMinutes * 2.5) * 60_000;
    const alarm = this.hasCapability('alarm_generic')
      ? Boolean(this.getCapabilityValue('alarm_generic'))
      : false;
    return {
      updatedAt: this.lastHealthyRefreshAt
        ? new Date(this.lastHealthyRefreshAt).toISOString()
        : null,
      stale: !this.lastHealthyRefreshAt || Date.now() - this.lastHealthyRefreshAt > maxAgeMs,
      problem: alarm,
      sources: this.perSourceFreshness(maxAgeMs),
    };
  }

  /**
   * Per-source freshness derived from each area's persisted `lastSuccess`
   * diagnostic (overlaid with the current, not-yet-flushed refresh cycle). A
   * source that stops succeeding while others keep updating ages independently,
   * so one stale domain is no longer masked by the device-wide timestamp
   * (R-017/BB-06). Read-only: uses the non-mutating opaque key.
   */
  private perSourceFreshness(maxAgeMs: number): Record<string, SourceFreshness> {
    let persisted: Record<string, IntegrationDiagnostic> = {};
    try {
      const all = (this.homey.settings.get('integration_diagnostics_v1') || {}) as
        Record<string, Record<string, IntegrationDiagnostic>>;
      persisted = all[opaqueKey(this.homey, String(this.getData().id))] ?? {};
    } catch (err) {
      persisted = {};
    }
    const merged: Record<string, IntegrationDiagnostic> = { ...persisted };
    for (const [area, d] of Object.entries(this.diagnosticUpdates ?? {})) {
      // A failed/skipped cycle carries no fresh lastSuccess — keep the persisted one.
      merged[area] = {
        ...d,
        lastSuccess: d.lastSuccess ?? merged[area]?.lastSuccess,
        coverageUnavailable: d.coverageUnavailable ?? merged[area]?.coverageUnavailable,
      };
    }
    const now = Date.now();
    const out: Record<string, SourceFreshness> = {};
    for (const [area, d] of Object.entries(merged)) {
      const readAt = d.lastSuccess ?? null;
      const parsed = readAt ? Date.parse(readAt) : NaN;
      const ageMs = Number.isFinite(parsed) ? now - parsed : null;
      // Direct age comparison against maxAgeMs, consistent with the device-level
      // `stale` flag (do NOT reuse isStale(), which doubles the cadence).
      let state: FreshnessState = 'unknown';
      const sourceMaxAge = area === 'monthly_cost' ? Math.max(maxAgeMs, MONTHLY_COST_INTERVAL_MS) : maxAgeMs;
      if (ageMs !== null) state = ageMs > sourceMaxAge ? 'stale' : 'current';
      // A positively identified coverage gap invalidates the latest cost now,
      // even if another source succeeded or its old timestamp is still young.
      if (d.coverageUnavailable && ageMs !== null) state = 'stale';
      out[area] = { state, updatedAt: readAt, ageMs };
    }
    return out;
  }

  /** Friendly Flow-source id → internal diagnostic area. */
  private static readonly SOURCE_AREA: Record<string, string> = {
    price: 'prices',
    consumption: 'meter_data',
    carbon: 'carbon',
    balance: 'balance',
    billing: 'billing_summary',
  };

  /** Whether the settled month-to-date cost exceeds an amount (£). Backs the
   *  `monthly_cost_above` condition. */
  isMonthlyCostAbove(amount: number): boolean {
    if (!this.hasCapability('octopus_cost_month')) return false;
    const cost = Number(this.getCapabilityValue('octopus_cost_month'));
    return Number.isFinite(cost) && cost > amount;
  }

  /**
   * Settled daily usage (kWh) for the last `days` COMPLETE local days, from the
   * REST `group_by=day` feed (bounded window + 3h cache). Backfills history that
   * Homey Insights cannot show (Insights only record forward from install).
   * Consumption-only by design: `group_by` aggregates away the half-hour shape,
   * so this is usage — not cost (which needs raw settled half-hours + rates).
   * The partial current day is excluded; fails closed to the last cache / [].
   */
  async getSettledDailyUsage(days = 7, throwOnError = false, generation?: number): Promise<DailyUsage[]> {
    const s = this.store();
    if (!s.mpxn || !s.serial) return [];
    const n = Math.max(1, Math.min(31, Math.floor(days)));
    const cached = this.dailyUsageCache;
    if (cached && cached.days === n && Date.now() - cached.ts < 3 * 3600_000) return cached.value;
    try {
      const now = Date.now();
      const from = new Date(now - (n + 1) * 86400_000);
      const records = await this.client.consumption(s.fuel, s.mpxn, s.serial, {
        period_from: from.toISOString(), period_to: new Date(now).toISOString(), group_by: 'day', order_by: 'period',
      });
      const value: DailyUsage[] = records
        // Drop the incomplete current-day bucket so a partial day is never shown as settled.
        .filter((r) => Number.isFinite(Date.parse(r.interval_end)) && Date.parse(r.interval_end) <= now)
        .map((r) => ({ date: r.interval_start, kWh: Number(this.toEnergyUnit(r.consumption).toFixed(2)) }))
        .slice(-n);
      if (!this.supersededDuringReporting(generation)) this.dailyUsageCache = { ts: now, days: n, value };
      return value;
    } catch (err) {
      if (throwOnError) throw err;
      return this.dailyUsageCache?.value ?? [];
    }
  }

  /** Presentation getters are strictly cache-only, including cold/error paths. */
  getCachedSettledDailyUsage(days = 7): DailyUsage[] | null {
    const cached = this.dailyUsageCache;
    return cached && cached.days === days ? structuredClone(cached.value) : null;
  }

  getCachedEffectiveRateView(): EffectiveRateResult | null {
    if (!this.effectiveRateOptIn()) return null;
    const cached = this.effectiveRateCache;
    if (!cached || Date.now() - cached.ts > 30 * 60_000) return null;
    // Never retain an estimate across an elapsed pricing half-hour.
    if (Math.floor(cached.ts / 1800_000) !== Math.floor(Date.now() / 1800_000)) return null;
    return structuredClone(cached.value);
  }

  getPresentationFreshness() {
    const view = (ts: number | undefined, ttl: number) => {
      let state: FreshnessState = 'unknown';
      if (ts !== undefined) state = Date.now() - ts >= ttl ? 'stale' : 'current';
      return {
        updatedAt: ts === undefined ? null : new Date(ts).toISOString(),
        state,
        ageMs: ts === undefined ? null : Math.max(0, Date.now() - ts),
      };
    };
    return {
      dailyUsage: view(this.dailyUsageCache?.ts, 3 * 3600_000),
      effectiveRate: view(this.effectiveRateCache?.ts, 30 * 60_000),
      recovery: this.backgroundRecovery().snapshot(),
    };
  }

  private backgroundRecovery(): BackgroundRecovery {
    if (!this.recovery) this.recovery = new BackgroundRecovery(this.getStoreValue?.('backgroundRecoveryV1'));
    return this.recovery;
  }

  /** Whether a data source is stale (a last value exists but is past its refresh
   *  window). `any` is true when ANY monitored source is stale. Backs the
   *  `data_source_stale` Flow condition. */
  isDataSourceStale(source: string): boolean {
    const { sources } = this.getDataFreshness();
    if (source === 'any') return Object.values(sources).some((s) => s.state === 'stale');
    const area = OctopusMeterDevice.SOURCE_AREA[source] ?? source;
    return sources[area]?.state === 'stale';
  }

  /**
   * Widget-safe live demand view derived from the shared Home Mini net reading.
   * The Mini reports a single signed net figure, so import/export are DERIVED
   * (only one is ever non-zero at an instant) and are null (never 0) when the
   * reading is unavailable. Populated only while a device has live power on.
   */
  getLiveDemandView(): {
    netW: number | null; importW: number | null; exportW: number | null;
    state: string; readAt: string | null; source: string | null;
    status: { reason: string; retryAt: string | null } | null;
    } {
    const app = this.homey.app as Homey.App & {
      getLiveDemand?(a: string): { value: number | null; readAt: string | null; source: string; state: string } | null;
      getLiveDemandStatus?(a: string): { reason: string; retryAt: string | null } | null;
    };
    const reading = app.getLiveDemand?.(this.store().accountNumber) ?? null;
    const status = app.getLiveDemandStatus?.(this.store().accountNumber) ?? null;
    if (!reading || reading.value === null) {
      return {
        netW: null,
        importW: null,
        exportW: null,
        state: reading?.state ?? 'unknown',
        readAt: reading?.readAt ?? null,
        source: reading?.source ?? null,
        status,
      };
    }
    const net = reading.value;
    return {
      netW: Math.round(net),
      importW: Math.round(Math.max(net, 0)),
      exportW: Math.round(Math.max(-net, 0)),
      state: reading.state,
      readAt: reading.readAt,
      source: reading.source,
      status,
    };
  }

  /** Widget-safe, deviceId-free dispatch snapshot for this device's account. */
  getDispatchView(): unknown {
    const app = this.homey.app as Homey.App & { getDispatchView?(a: string): unknown };
    return app.getDispatchView?.(this.store().accountNumber) ?? null;
  }

  /**
   * BL-23: whether a planned smart-charge dispatch STARTS within `minutes` from
   * now. FAILS CLOSED — returns false when the dispatch data is missing or STALE
   * (retained across a failed poll), so a Flow never acts on out-of-date intent.
   */
  dispatchStartsWithin(minutes: number): boolean {
    const view = this.getDispatchView() as DispatchView | null;
    if (!view || view.freshness !== 'current' || !view.next) return false;
    const startMs = Date.parse(view.next.start);
    if (!Number.isFinite(startMs)) return false;
    const untilMin = (startMs - Date.now()) / 60_000;
    return untilMin > 0 && untilMin <= minutes;
  }

  /** BL-23: tokens for the next planned dispatch (read-only intent), or null when
   *  there is none or the data is stale. */
  getNextDispatch(): {
    start: string; end: string; type: string; confidence: string; minutes_until: number;
  } | null {
    const view = this.getDispatchView() as DispatchView | null;
    if (!view || view.freshness !== 'current' || !view.next) return null;
    const startMs = Date.parse(view.next.start);
    return {
      start: view.next.start,
      end: view.next.end,
      type: String(view.next.kind),
      confidence: String(view.next.confidence),
      minutes_until: Number.isFinite(startMs) ? Math.max(0, Math.round((startMs - Date.now()) / 60_000)) : 0,
    };
  }

  /** Called only after the scheduled price result and meter health have been recorded. */
  protected afterPriceRefresh(_success: boolean): void {
    // Electricity observes the daily ranking here.
  }

  protected agreementCovers(tariff: string, from: number, to: number) {
    return covers(this.importAgreements || [], tariff, from, to);
  }

  getRewardsView() {
    const app = this.homey.app as Homey.App & {
      getSessionCalendar?(account: string): ReturnType<import('./SavingSessionsPoller').SavingSessionsPoller['getCalendar']> | null;
    };
    return app?.getSessionCalendar?.(this.store().accountNumber) ?? null;
  }

  protected requireAdvisoryPrices(): void {
    const freshness = this.getDataFreshness();
    if (freshness.problem || freshness.sources.prices?.state !== 'current' || this.rateSource !== 'rest'
      || this.isTwoRegisterTariff()) throw new Error('Fresh published single-register prices required.');
  }

  getLoadAdvice(duration: number, energy: number, by: string) {
    this.requireAdvisoryPrices();
    const carbon = this.getDataFreshness().sources.carbon?.state === 'current'
      ? this.carbonForecastForWeighting() : [];
    return compareLoad({
      now: Date.now(),
      zone: this.homey.clock.getTimezone(),
      duration,
      energy,
      by,
      rates: this.rates,
      incVat: this.vatInc(),
      carbon,
    });
  }

  getSurplusAdvice(load: ReturnType<typeof compareLoad>, meter: OctopusMeterDevice, efficiency?: number) {
    const input = this.store();
    const output = meter.store();
    if (input.fuel !== 'electricity' || output.fuel !== 'electricity' || input.isExport || !output.isExport
      || !input.accountNumber || input.accountNumber !== output.accountNumber || !input.serial
      || input.serial !== output.serial || !input.mpxn || !output.mpxn || input.mpxn === output.mpxn) {
      throw new Error('Choose the export register of the same physical meter and account.');
    }
    this.requireAdvisoryPrices();
    meter.requireAdvisoryPrices();
    if (this.vatInc() !== meter.vatInc()) throw new Error('Use the same VAT setting on both meters.');
    return compareSurplus(load, meter.rates, efficiency);
  }

  protected coverageHours(): number {
    const hours = Number(this.homey.settings?.get('coverage_hours'));
    return Number.isInteger(hours) && hours >= 1 && hours <= 24 ? hours : 6;
  }

  getPriceCoverage(by?: string) {
    const now = Date.now();
    const end = by === undefined ? now + this.coverageHours() * 3600000
      : finishTime(by, this.homey.clock.getTimezone(), now);
    if (end <= now || end - now > 25 * 3600000) throw new Error('Choose a future finish within 25 hours.');
    const fresh = this.getDataFreshness();
    const { prices } = fresh.sources;
    const recovery = this.backgroundRecovery().state('prices');
    let result: Coverage = inspectCoverage(this.rates, now, end, this.vatInc());
    let reason = '';
    if (recovery) {
      reason = recovery.authBlocked ? 'Check API credentials'
        : `Price request failed (${recovery.status ?? 'network'}), retry after ${new Date(recovery.retryAt).toISOString()}`;
    } else if (this.isTwoRegisterTariff() || this.rateSource !== 'rest') reason = 'Published single-register rates required';
    else if (fresh.problem || prices?.state !== 'current' || (prices.ageMs ?? 0) < 0) reason = 'Price source stale or unavailable';
    if (reason) result = { ...result, state: 'unknown', reason };
    return {
      state: result.state,
      reason: result.reason,
      gap: result.gapAt === null ? '' : new Date(result.gapAt).toISOString(),
      through: new Date(end).toISOString(),
      last_success: prices?.updatedAt || '',
    };
  }

  getTariffStatus(): string[] {
    const { sources } = this.getDataFreshness();
    const {
      productCode, tariffCode, fuel, isExport,
    } = this.store();
    let tariff = tariffCode;
    if (tariff && fuel === 'electricity' && !isExport) {
      if (this.isIntelligentGoTariff()) tariff = `Intelligent Octopus Go · household · ${tariff}`;
      else if (/^GO(?:-|$)/i.test(productCode ?? '')) tariff = `Octopus Go · ${tariff}`;
      else if (/^AGILE(?:-|$)/i.test(productCode ?? '')) tariff = `Agile Octopus · ${tariff}`;
    }
    const lines = tariffStatus({
      now: Date.now(),
      rates: this.rates,
      incVat: this.vatInc(),
      zone: this.homey.clock.getTimezone(),
      tariff,
      checked: this.lastTariffCheck,
      source: this.rateSource,
      state: sources.prices?.state ?? 'unknown',
      dualRegister: this.isTwoRegisterTariff(),
      recovery: this.backgroundRecovery().state('prices'),
      agreementRecovery: this.backgroundRecovery().state('tariff'),
    });
    if (fuel === 'electricity' && !isExport) {
      const c = this.getPriceCoverage();
      lines.push(`Next ${this.coverageHours()} h · ${c.reason}`);
      if (c.gap) lines.push(`First gap · ${c.gap}`);
      if (c.last_success) lines.push(`Last price update · ${c.last_success}`);
    }
    return lines;
  }

  private observedSources?: Map<string, FreshnessState>;

  private async notifySourceChanges(): Promise<void> {
    if (!this.notifyEnabled('notify_source_health')) {
      this.observedSources = undefined;
      return;
    }
    const { sources } = this.getDataFreshness();
    this.observedSources ??= new Map<string, FreshnessState>();
    const messages: string[] = [];
    for (const [key, label] of Object.entries({
      prices: 'Prices', meter_data: 'Usage', balance: 'Balance', carbon: 'Carbon',
    })) {
      const state = sources[key]?.state;
      if (!state || state === 'unknown') continue;
      const previous = this.observedSources.get(key);
      this.observedSources.set(key, state);
      if (previous && previous !== state) messages.push(label + (state === 'current' ? ' recovered' : ' stale'));
    }
    if (messages.length) await this.notify(`${this.getName()} · ${messages.join(', ')}`);
  }

  /** Price periods and chart coordinates for the existing Agile widget API. */
  getAgileDayData(cheapestCount = 6) {
    const now = new Date();
    const incVat = this.vatInc();
    const thresholds = this.thresholds();
    const timeZone = this.homey.clock.getTimezone();
    const build = (dayOffset: number) => buildPriceWidgetDay(this.rates, {
      timeZone, now, dayOffset, cheapestCount, incVat, thresholds,
    });
    const today = build(0);
    const tomorrow = build(1);
    const freshness = this.getDataFreshness();
    const fresh = !freshness.problem && freshness.sources.prices?.state === 'current';
    const published = fresh && this.rateSource === 'rest';
    for (const day of [today, tomorrow]) {
      if (!fresh || (!published && !day.hasLongPeriods)) {
        for (const slot of day.slots) {
          slot.cheapest = false;
          slot.rank = null;
        }
      }
    }
    const current = rateAt(this.rates, now);

    return {
      unit: 'p/kWh',
      vat: incVat,
      currentPrice: current && Number.isFinite(valueOf(current, incVat)) ? valueOf(current, incVat) : null,
      currentLevel: current ? priceLevel(Number(valueOf(current, incVat).toFixed(2)), thresholds) : null,
      currentStart: current?.valid_from ?? null,
      today: today.slots,
      tomorrow: tomorrow.slots,
      todayTicks: today.ticks,
      tomorrowTicks: tomorrow.ticks,
      todayRanked: published && today.ranked,
      tomorrowRanked: published && tomorrow.ranked,
      todayHasLongPeriods: today.hasLongPeriods,
      tomorrowHasLongPeriods: tomorrow.hasLongPeriods,
      tomorrowAvailable: tomorrow.available,
    };
  }

  /** Compatibility alias. Even an empty cache must never refresh from a widget. */
  async getFreshAgileDayData(cheapestCount = 6) {
    return this.getAgileDayData(cheapestCount);
  }

  /**
   * Re-build the API clients from the (just-updated) stored credentials and
   * refresh. Called after a repair so a new API key takes effect immediately
   * without restarting the app.
   */
  async applyCredentials(nextStore?: MeterStore): Promise<void> {
    // Avoid allowing an older refresh to overwrite values fetched with the new
    // account credentials after Repair completes.
    if (this.refreshPromise) {
      await this.refreshPromise.catch((err) => this.error('Refresh before repair failed:', err));
    }
    const previousStore = this.store();
    if (nextStore) {
      const written: string[] = [];
      try {
        for (const [key, value] of Object.entries(nextStore)) {
          // eslint-disable-next-line no-await-in-loop
          await this.setStoreValue(key, value);
          written.push(key);
        }
      } catch (err) {
        for (const key of written.reverse()) {
          try {
            // eslint-disable-next-line no-await-in-loop
            await this.setStoreValue(key, previousStore[key as keyof MeterStore]);
          } catch (rollbackError) {
            this.error(`Could not roll back repaired store value ${key}:`, rollbackError);
          }
        }
        this.buildClients();
        throw err;
      }
    }

    this.rates = [];
    this.nightRates = [];
    this.standingRates = [];
    this.currentPrice = null;
    this.currentBalance = null;
    this.balanceHistory = [];
    this.previousUsage = null;
    this.previousCostToday = null;
    this.previousMonthCost = null;
    this.previousProjectedCost = null;
    this.previousStanding = null;
    this.dailyUsageCache = null;
    this.effectiveRateCache = null;
    this.recovery = new BackgroundRecovery();
    await this.setStoreValue('backgroundRecoveryV1', {});
    this.lastTariffCheck = 0;
    this.observedSources = undefined;
    this.lastForcedRecoveryAt = 0;
    this.lastStandingRefresh = 0;
    this.lastMonthlyRefresh = 0;
    this.lastPointsRefresh = 0;
    this.pointsUnsupportedUntil = 0;
    this.pointsUnsupportedLogged = false;
    this.notified401 = false;
    this.consecutiveTotalFailures = 0;
    this.lastHealthyRefreshAt = 0;
    await this.setStoreValue('lastHealthyRefreshAt', 0).catch((err) => this.error(err));

    const app = this.homey.app as Homey.App & { invalidateAccountCaches?(account: string): void };
    if (previousStore.accountNumber) app.invalidateAccountCaches?.(previousStore.accountNumber);
    this.buildClients();
    await this.onCredentialsApplied();
    await this.ensureRegisterCapabilities().catch((err) => this.error(err));
    await this.refresh().catch((err) => this.error('Refresh after repair failed:', err));
  }

  /** Hook for subclasses to clear credential-scoped state after Repair. */
  protected async onCredentialsApplied(): Promise<void> {
    // no-op by default
  }

  /**
   * Quietly adopt a rotated API key on a SIBLING meter after another meter on the
   * same account was repaired: update the stored key and rebuild the clients so the
   * next scheduled refresh uses it — WITHOUT an immediate refresh (avoids a
   * per-sibling budget burst) and without resetting the shared account budget.
   */
  async reloadCredentials(apiKey: string): Promise<void> {
    if (!apiKey || this.store().apiKey === apiKey) return;
    // If the key write fails, do NOT rebuild clients with the stale key (that would
    // recreate the very key-thrash we are fixing); let it reject so the caller's
    // per-sibling try/catch records it and the sibling is retried on next repair.
    await this.setStoreValue('apiKey', apiKey);
    this.dailyUsageCache = null;
    this.effectiveRateCache = null;
    this.recovery = new BackgroundRecovery();
    await this.setStoreValue('backgroundRecoveryV1', {});
    this.buildClients();
    await this.onCredentialsApplied().catch((err) => this.error(err));
  }

  getCurrentRate(at: Date = new Date()): Rate | null {
    return rateAt(this.rates, at);
  }

  /** Start planning at the beginning of the active slot so "now" remains eligible. */
  protected planningWindowStart(at: Date = new Date()): Date {
    const current = rateAt(this.rates, at);
    return current ? new Date(current.valid_from) : at;
  }

  // --- Refresh -------------------------------------------------------------

  /** Refresh prices, standing charge and balance. Subclasses extend this. */
  protected async refresh(): Promise<void> {
    if (this.refreshPromise) {
      // Watchdog: if a previous refresh somehow never released the lock (e.g. a
      // hung await that escaped the per-request timeouts), don't freeze forever.
      if (Date.now() - this.refreshStartedAt < 90_000) {
        return this.refreshPromise;
      }
      this.error('Refresh lock stuck > 90s — forcing reset.');
      this.refreshPromise = null;
      this.refreshing = false;
      // Fall through to start a new generation; the stuck refresh is superseded
      // and its in-flight writes are fenced off by the generation bump below.
    }
    this.refreshing = true;
    this.refreshStartedAt = Date.now();
    // A new generation supersedes any prior (stuck) refresh still settling.
    const generation = ++this.refreshGeneration;
    const promise = this.runRefresh(generation)
      .finally(() => {
        // A watchdog replacement may now own the lock; an older refresh must
        // not clear the newer generation when it eventually settles.
        if (this.refreshPromise === promise) {
          this.refreshing = false;
          this.refreshPromise = null;
        }
      });
    this.refreshPromise = promise;
    return promise;
  }

  /** Whether `generation` has been superseded by a newer refresh (e.g. after a
   *  watchdog-forced reset). Superseded refreshes must not persist their results. */
  protected isStaleRefresh(generation: number): boolean {
    return generation !== this.refreshGeneration;
  }

  /** Whether a superseding refresh started while this reporting method was doing
   *  its own (slow) network fetch — checked immediately before its writes so a
   *  stale generation cannot overwrite a newer summary. An undefined generation
   *  (direct/test calls) is never treated as superseded. */
  private supersededDuringReporting(generation?: number): boolean {
    return generation !== undefined && this.isStaleRefresh(generation);
  }

  private async runRefresh(generation: number): Promise<void> {
    let ok = false;
    let priceOk = false;
    let firstErr: unknown = null;
    const run = async (label: string, area: string, fn: () => Promise<boolean | void>): Promise<boolean> => {
      if (!this.backgroundRecovery().allowed(area)) {
        const blocked = this.backgroundRecovery().state(area);
        if (!firstErr) firstErr = new OctopusApiError(blocked?.status ?? 0, 'Background recovery paused');
        return false;
      }
      try {
        const observed = await fn();
        if (this.isStaleRefresh(generation)) return false;
        this.backgroundRecovery().success(area);
        this.recordRefreshResult(area, observed);
        if (observed === false) return false;
        ok = true;
        return true;
      } catch (err) {
        if (this.isStaleRefresh(generation)) return false;
        this.backgroundRecovery().failure(area, err);
        this.recordIntegrationDiagnostic(area, err);
        // A budget skip is a deliberate freshness-preserving skip (retain the
        // last value), NOT a fault: don't log it as an error and don't let it
        // affect device health.
        if (isBudgetError(err)) {
          this.log(`${label} skipped to protect the API budget; keeping the last value.`);
          return false;
        }
        if (!firstErr) firstErr = err;
        this.error(`${label} failed:`, this.redactedError(err));
        return false;
      }
    };

    // An old tariff can still publish valid prices after a customer switches.
    // Resolve the scheduled account check before fetching this cycle's rates.
    let tariffChecked = false;
    await this.runReporting('Tariff-change check', 'tariff', async () => {
      const previousCheck = this.lastTariffCheck;
      try {
        await this.checkTariffChange();
      } finally {
        tariffChecked = this.lastTariffCheck !== previousCheck;
      }
    });
    if (this.isStaleRefresh(generation)) return;

    [priceOk] = await Promise.all([
      run('Price refresh', 'prices', () => this.refreshPricesWithTariffRecovery(tariffChecked)),
      run('Standing-charge refresh', 'standing_charge', () => this.refreshStandingCharge()),
      run('Balance refresh', 'balance', () => this.refreshBalance()),
    ]);
    await run('Extra refresh', 'meter_data', () => this.refreshExtra(generation));
    // Fence: if the watchdog started a newer refresh while this one was in
    // flight, stop before the non-critical reporting writes so this superseded
    // generation cannot overwrite fresher data.
    if (this.isStaleRefresh(generation)) return;
    // Non-critical reporting: failures here do not affect device health.
    await this.runReporting('Price-stats refresh', 'price_stats', () => this.refreshPriceStats());
    await this.runReporting('Monthly-cost refresh', 'monthly_cost', () => this.refreshMonthlyCost(generation));
    await this.runReporting('Billing-summary refresh', 'billing_summary', () => this.refreshBillingSummary(generation));
    await this.runReporting('Points refresh', 'points', () => this.refreshPoints());
    await this.runReporting('Widget history', 'daily_usage', () => this.getSettledDailyUsage(7, true, generation));
    await this.runReporting('Effective-rate snapshot', 'effective_rate', async () => {
      const value = await this.getEffectiveRateView(true);
      if (!this.isStaleRefresh(generation)) this.effectiveRateCache = { ts: Date.now(), value };
    });

    try {
      await this.setHealth(ok, priceOk, firstErr);
      if (!this.isStaleRefresh(generation)) {
        this.afterPriceRefresh(priceOk);
        await this.notifySourceChanges().catch(() => this.error('Source status notification failed.'));
        if (this.isStaleRefresh(generation)) return;
        await this.updateChargingPlanFromCache().catch(() => this.error('Charging plan cache reconciliation failed.'));
      }
    } finally {
      this.flushIntegrationDiagnostics();
      await this.setStoreValue?.('backgroundRecoveryV1', this.backgroundRecovery().snapshot())
        .catch(() => this.error('Could not persist background recovery state'));
    }
  }

  private async runReporting(label: string, area: string, fn: () => Promise<unknown>): Promise<void> {
    if (!this.backgroundRecovery().allowed(area)) return;
    const generation = this.refreshGeneration;
    try {
      const observed = await fn();
      if (this.isStaleRefresh(generation)) return;
      this.backgroundRecovery().success(area);
      this.recordRefreshResult(area, observed);
    } catch (err) {
      if (this.isStaleRefresh(generation)) return;
      this.backgroundRecovery().failure(area, err);
      this.recordIntegrationDiagnostic(area, err);
      if (isBudgetError(err)) {
        this.log(`${label} skipped to protect the API budget; keeping the last value.`);
        return;
      }
      this.error(`${label} failed:`, this.redactedError(err));
    }
  }

  /** An empty consumption response is a completed attempt without a new observation. */
  private recordRefreshResult(area: string, observed: unknown): void {
    if (observed === false) {
      this.diagnosticUpdates[area] = { ...this.diagnosticUpdates[area], lastAttempt: new Date().toISOString() };
    } else {
      this.recordIntegrationDiagnostic(area);
    }
  }

  /** Subclasses use this for integrations they intentionally handle best-effort. */
  protected recordIntegrationDiagnostic(area: string, err?: unknown): void {
    const now = new Date().toISOString();
    const previous = this.diagnosticUpdates[area];
    if (err === undefined) {
      this.diagnosticUpdates[area] = { lastAttempt: now, lastSuccess: now, coverageUnavailable: false };
    } else if (isBudgetError(err)) {
      // Soft skip: retained the last value to protect the shared budget — not a fault.
      this.diagnosticUpdates[area] = {
        lastAttempt: now, lastSuccess: previous?.lastSuccess, lastSkip: now,
      };
    } else {
      this.diagnosticUpdates[area] = {
        lastAttempt: now,
        lastSuccess: previous?.lastSuccess,
        lastError: this.redactedError(err),
        coverageUnavailable: err instanceof CostCoverageError ? true : previous?.coverageUnavailable,
      };
    }
  }

  private redactedError(err: unknown): string {
    const s = this.store();
    return redactSecrets(err, [s.apiKey, s.accountNumber, s.mpxn, s.serial]);
  }

  private flushIntegrationDiagnostics(): void {
    if (!Object.keys(this.diagnosticUpdates).length) return;
    try {
      const key = 'integration_diagnostics_v1';
      const all = (this.homey.settings.get(key) || {}) as Record<string, Record<string, IntegrationDiagnostic>>;
      // Key by a salted opaque id, not the raw `${fuel}-${mpan}-${serial}` device id,
      // so a settings/backup export cannot leak the MPAN/serial. Legacy raw-keyed
      // entries are migrated in place.
      const deviceId = opaqueKeyMigrating(
        this.homey, all as Record<string, unknown>, String(this.getData().id),
      );
      const existing = all[deviceId] || {};
      for (const [area, update] of Object.entries(this.diagnosticUpdates)) {
        if (!update.lastSuccess && existing[area]?.lastSuccess) {
          update.lastSuccess = existing[area].lastSuccess;
        }
        if (update.coverageUnavailable === undefined && existing[area]?.coverageUnavailable) {
          update.coverageUnavailable = true;
        }
      }
      all[deviceId] = { ...existing, ...this.diagnosticUpdates };
      // The `dispatches` area is now owned by DispatchPoller (dispatch_diagnostics_v2);
      // prune any legacy per-device entry so a stale error can't linger in settings.
      delete all[deviceId].dispatches;
      const entries = Object.entries(all);
      if (entries.length > 30) {
        entries
          .sort(([, a], [, b]) => {
            const aTime = Math.max(...Object.values(a).map((v) => Date.parse(v.lastAttempt) || 0));
            const bTime = Math.max(...Object.values(b).map((v) => Date.parse(v.lastAttempt) || 0));
            return bTime - aTime;
          })
          .slice(30)
          .forEach(([id]) => delete all[id]);
      }
      this.homey.settings.set(key, all);
    } catch (err) {
      this.error('Could not persist integration diagnostics:', err);
    } finally {
      this.diagnosticUpdates = {};
    }
  }

  /** Periodically re-check the account's active tariff and alert on a change. */
  protected async checkTariffChange(force = false): Promise<boolean> {
    const s = this.store();
    if (!s.accountNumber || !s.mpxn) return false;
    // IOG household tariff truth comes ONLY from the account's active GraphQL
    // agreement (see maybeAdoptIogAgreement); the REST /accounts view can report
    // a stale code, so we must never let it clobber the adopted code (ping-pong).
    if (s.fuel === 'electricity' && !s.isExport && this.isIntelligentGoTariff()) return false;
    const now = Date.now();
    if (!force && now - this.lastTariffCheck < 12 * 3600_000) return false;
    const { client } = this;
    let verified: Agreement[] = [];
    const meters = await client.discoverMeters(s.accountNumber, (data) => {
      if (!s.isExport && s.fuel === 'electricity') verified = meterAgreements(data, s);
    });
    this.assertCurrentClient(client);
    this.importAgreements = verified;
    this.lastTariffCheck = now;
    const match = meters.find((m) => m.mpxn === s.mpxn && m.serial === s.serial
      && m.fuel === s.fuel && m.isExport === s.isExport);
    if (match && match.tariffCode && match.tariffCode !== s.tariffCode) {
      const oldT = s.tariffCode ?? 'unknown';
      await this.setStoreValue('tariffCode', match.tariffCode);
      this.assertCurrentClient(client);
      await this.setStoreValue('productCode', match.productCode);
      this.assertCurrentClient(client);
      this.clearTariffReports();
      // The previous tariff's cached prices cannot describe the new agreement.
      this.rates = [];
      this.nightRates = [];
      this.rateSource = 'unknown';
      this.currentPrice = null;
      this.lastStandingRefresh = 0;
      this.lastMonthlyRefresh = 0;
      await this.ensureRegisterCapabilities().catch((err) => this.error(err));
      this.assertCurrentClient(client);
      const state = { deviceId: this.getData().id, old: oldT, new: match.tariffCode };
      this.fireAppTrigger('tariff_changed', { old: oldT, new: match.tariffCode }, state);
      if (this.notifyEnabled('notify_tariff_change', true)) {
        await this.notify(this.homey.__('notification.tariff_changed').replace('{fuel}', s.fuel).replace('{tariff}', match.tariffCode));
      }
      return true;
    }
    return false;
  }

  /** Re-discover a changed tariff and retry a price failure once. */
  private async refreshPricesWithTariffRecovery(tariffChecked = false): Promise<void> {
    try {
      await this.refreshPrices();
    } catch (err) {
      if (!isRecoverablePriceGapError(err)) throw err;
      // Throttle the expensive forced recovery: a persistent gap must not run
      // REST rediscovery + product-variant probing every refresh (budget/log
      // churn). The first failure always attempts it; then at most once per 6h.
      const now = Date.now();
      if (now - this.lastForcedRecoveryAt < 6 * 3600_000) throw err;
      this.lastForcedRecoveryAt = now;
      const changed = !tariffChecked && await this.checkTariffChange(true);
      if (changed) {
        this.log('Tariff changed during price refresh; retrying with the active tariff.');
        await this.refreshPrices();
        return;
      }
      // For IOG import meters, zero public product rows are an EXPECTED contract
      // and the household price is account-authoritative (GraphQL) — a product
      // metadata guess cannot resolve it and only churns the tariff code, so skip
      // the product-variant probe entirely.
      const iogImport = this.store().fuel === 'electricity' && !this.store().isExport
        && this.isIntelligentGoTariff();
      if (!iogImport && await this.tryProductVariantRecovery()) return;
      this.log('Price-gap recovery: rediscovery returned the same tariff code and no product-derived variant resolved it.');
      throw err;
    }
  }

  /**
   * Attempt to recover a "no rate covering now" failure by switching to the
   * tariff code the product metadata advertises for this meter's region and
   * register count. Applies the candidate, retries the price refresh once, and
   * reverts to the previous code if the retry still fails. Returns whether a
   * working variant was found and applied.
   */
  private async tryProductVariantRecovery(): Promise<boolean> {
    const { client } = this;
    const s = this.store();
    if (!s.productCode || !s.tariffCode) return false;
    const region = regionFromTariff(s.tariffCode);
    if (!region) return false;
    const registers: 1 | 2 = this.isTwoRegisterTariff() ? 2 : 1;
    let candidate: string | null = null;
    try {
      candidate = await this.client.tariffCodeForProduct(s.productCode, s.fuel, region, registers);
    } catch (err) {
      this.assertCurrentClient(client);
      if (mustStopPriceRecovery(err)) throw err;
      this.error('Product-variant lookup failed during price recovery:', err);
      return false;
    }
    this.assertCurrentClient(client);
    if (!candidate || candidate === s.tariffCode) return false;
    const previous = s.tariffCode;
    await this.setStoreValue('tariffCode', candidate);
    this.assertCurrentClient(client);
    try {
      await this.refreshPrices();
      this.clearTariffReports();
      this.log('Price-gap recovery: switched to a product-derived tariff variant and recovered the current price.');
      return true;
    } catch (retryErr) {
      this.assertCurrentClient(client);
      // Never persist an unverified guess — restore the original stored code.
      await this.setStoreValue('tariffCode', previous).catch((error) => this.error(error));
      if (mustStopPriceRecovery(retryErr)) throw retryErr;
      this.error('Product-derived tariff variant did not resolve the price gap; reverted.', retryErr);
      return false;
    }
  }

  /** Reflect refresh success/failure on the connection alarm and availability. */
  private async setHealth(ok: boolean, priceOk: boolean, err: unknown): Promise<void> {
    this.consecutiveTotalFailures = ok ? 0 : this.consecutiveTotalFailures + 1;
    const decision = refreshHealthDecision(
      ok,
      priceOk,
      Boolean(this.store().productCode),
      this.consecutiveTotalFailures,
      err,
    );
    if (this.hasCapability('alarm_generic')) {
      await this.setCapabilityValue('alarm_generic', decision.alarm).catch(this.error);
    }
    // Surface a missing tariff price as a non-blocking advisory rather than a
    // connection error, so a price-only gap does not read as "offline" while
    // the account, meter data and live readings are still working.
    if (decision.warning) {
      await this.setWarning(decision.warning).catch(this.error);
    } else {
      await this.unsetWarning().catch(this.error);
    }
    if (decision.fullyHealthy) {
      this.notified401 = false;
      this.lastHealthyRefreshAt = Date.now();
      await this.setStoreValue('lastHealthyRefreshAt', this.lastHealthyRefreshAt).catch((error) => this.error(error));
      if (this.hasCapability('octopus_updated')) {
        await this.setCapabilityValue('octopus_updated', this.formatLocal(new Date())).catch(this.error);
      }
      if (!this.getAvailable()) await this.setAvailable().catch(this.error);
    } else if (decision.markUnavailable) {
      if (decision.authenticationFailure && !this.notified401 && this.notifyEnabled('notify_auth', true)) {
        this.notified401 = true;
        await this.notify(this.homey.__('notification.auth_failed'));
      }
      await this.setUnavailable(decision.message ?? 'Octopus Energy is temporarily unavailable.').catch(this.error);
    } else if (decision.markAvailable && !this.getAvailable()) {
      await this.setAvailable().catch(this.error);
    }
  }

  /** Hook for subclasses to add fuel-specific refresh work (e.g. consumption).
   *  `generation` is the refresh generation for stale-write fencing (BL-08). */
  protected async refreshExtra(generation: number): Promise<boolean> {
    return this.refreshConsumption(generation);
  }

  /**
   * Fetch recent half-hourly consumption and derive:
   *  - usage over the last 24h of available data (octopus_usage_today),
   *  - the cost of that usage incl. one day's standing charge (octopus_cost_today),
   *  - a monotonic cumulative total for Homey Energy (meter_power).
   * Octopus consumption typically lags real time by up to ~24 hours.
   */
  protected async refreshConsumption(generation: number): Promise<boolean> {
    const s = this.store();
    if (!s.mpxn || !s.serial) return false;
    const hasUsage = this.hasCapability('octopus_usage_today');
    const costCap = this.costCapability();
    const hasCost = this.hasCapability(costCap);
    const meterCap = this.energyMeterCapability();
    const hasMeter = Boolean(meterCap) && this.hasCapability(meterCap as string);
    if (!hasUsage && !hasCost && !hasMeter) return false;

    const now = new Date();
    const lastEndIso = this.cumulativeState().cursorIso;
    const historyFrom = new Date(now.getTime() - 30 * 3600_000);
    const fetchFrom = lastEndIso
      ? new Date(Math.min(new Date(lastEndIso).getTime(), historyFrom.getTime()))
      : new Date(now.getTime() - 7 * 86400_000);

    const records = await this.client.consumption(s.fuel, s.mpxn, s.serial, {
      period_from: fetchFrom.toISOString(),
      period_to: now.toISOString(),
      order_by: 'period',
    });
    if (!records.length) return false;

    const sorted = [...records].sort(
      (a, b) => new Date(a.interval_start).getTime() - new Date(b.interval_start).getTime(),
    );
    const last48 = sorted.slice(-48);

    if (hasUsage) {
      const usage = Number(this.toEnergyUnit(sumConsumption(last48)).toFixed(2));
      await this.setCapabilityValue('octopus_usage_today', usage).catch(this.error);
      if (this.previousUsage !== null && usage !== this.previousUsage) {
        this.fireAppTrigger('usage_today_above', { usage }, {
          deviceId: this.getData().id, usage, previous: this.previousUsage,
        });
      }
      this.previousUsage = usage;
    }

    // Settled meter readings do not depend on price availability. Commit them
    // before calculating costs so a pricing gap cannot block Homey Energy.
    if (hasMeter) {
      await this.commitCumulative(sorted, meterCap as string, generation);
    }

    let pricingError: unknown;
    try {
      await this.refreshTodaySoFar(sorted, now);
    } catch (err) {
      pricingError = err;
    }

    if (hasCost) {
      let pence = 0;
      for (const r of last48) {
        const rate = this.rateForRecord(r.interval_start, this.rates, this.nightRates);
        pence += recordCostPence(r, rate, (value) => this.toEnergyUnit(value), this.vatInc());
      }
      if (this.includeStandingChargeInCost()) {
        pence += standingChargePence(this.standingRates, [now], this.vatInc());
      }
      const cost = Number((pence / 100).toFixed(2));
      await this.setCapabilityValue(costCap, cost).catch(this.error);
      if (costCap === 'octopus_cost_today' && this.previousCostToday !== null && cost !== this.previousCostToday) {
        this.fireAppTrigger('cost_today_above', { cost }, {
          deviceId: this.getData().id, cost, previous: this.previousCostToday,
        });
      }
      this.previousCostToday = cost;
    }

    // Let the existing meter_data diagnostics/freshness path retain the failed
    // attempt, rather than treating a retained last-known cost as fresh.
    if (pricingError) throw pricingError;
    return true;
  }

  /**
   * BL-31 — calendar "today so far" tiles (midnight → now, local time), ADDITIVE
   * to the rolling "last 24h" capabilities (which are unchanged). Because the REST
   * consumption feed lags ~24h, most of the day has no settled records after local
   * midnight: in that case the tiles read `null` ("–", i.e. "not settled yet")
   * rather than a misleading 0. Mirrors the day/night cost logic of the rolling
   * tile, windowed to the local day.
   */
  protected async refreshTodaySoFar(sorted: ConsumptionRecord[], now: Date): Promise<void> {
    const hasUsage = this.hasCapability('octopus_usage_today_so_far');
    const hasCost = this.hasCapability('octopus_cost_today_so_far');
    if (!hasUsage && !hasCost) return;

    const dayStart = this.localMidnight(0).getTime();
    const nowMs = now.getTime();
    const todays = sorted.filter((r) => {
      const t = new Date(r.interval_start).getTime();
      return t >= dayStart && t < nowMs;
    });

    if (!todays.length) {
      // No settled data for today yet — honest "unknown", never a false 0.
      if (hasUsage) await this.setCapabilityValue('octopus_usage_today_so_far', null).catch(this.error);
      if (hasCost) await this.setCapabilityValue('octopus_cost_today_so_far', null).catch(this.error);
      return;
    }

    if (hasUsage) {
      const usage = Number(this.toEnergyUnit(sumConsumption(todays)).toFixed(2));
      await this.setCapabilityValue('octopus_usage_today_so_far', usage).catch(this.error);
    }
    if (hasCost) {
      let pence = 0;
      for (const r of todays) {
        const rate = this.rateForRecord(r.interval_start, this.rates, this.nightRates);
        pence += recordCostPence(r, rate, (value) => this.toEnergyUnit(value), this.vatInc());
      }
      if (this.includeStandingChargeInCost()) {
        pence += standingChargePence(this.standingRates, [now], this.vatInc());
      }
      await this.setCapabilityValue('octopus_cost_today_so_far', Number((pence / 100).toFixed(2))).catch(this.error);
    }
  }

  private cumulativeState(): { cursorIso: string | null; cumulative: number | null } {
    const checkpoint = this.getStoreValue('cumulativeCheckpointV1');
    if (checkpoint != null) {
      if (typeof checkpoint.cursorIso !== 'string' || !Number.isFinite(Date.parse(checkpoint.cursorIso))
        || !Number.isFinite(checkpoint.cumulative)) throw new Error('Invalid cumulative meter checkpoint.');
      return checkpoint;
    }
    // Upgrade in place on the first new interval. Existing meters retain their original units and total.
    const legacyTotal = this.getStoreValue('cumulativeMeter');
    const cumulative = legacyTotal == null ? null : Number(legacyTotal);
    if (cumulative !== null && !Number.isFinite(cumulative)) throw new Error('Invalid legacy cumulative meter total.');
    return { cursorIso: this.getStoreValue('lastConsumptionEnd') ?? null, cumulative };
  }

  /** Re-read inside the per-device queue and persist the cursor and total in one store write.
   * The capability is a projection; replay after a restart can safely publish the committed total. */
  private commitCumulative(sorted: ConsumptionRecord[], meterCap: string, generation: number): Promise<void> {
    const run = async (): Promise<void> => {
      if (this.isStaleRefresh(generation)) return;
      const state = this.cumulativeState();
      const update = computeCumulativeUpdate(sorted, state.cursorIso, state.cumulative ?? 0, (raw) => this.toMeterUnit(raw));
      if (update) await this.setStoreValue('cumulativeCheckpointV1', update);
      const total = update?.cumulative ?? state.cumulative;
      if (total !== null) await this.setCapabilityValue(meterCap, total).catch(this.error);
    };
    // Chain onto the queue (running on both fulfil and reject so one failed
    // commit does not block the next), and keep the stored tail non-rejecting.
    const queue = this.cumulativeCommit ?? Promise.resolve();
    const next = queue.then(run, run);
    this.cumulativeCommit = next.catch(() => {});
    return next;
  }

  /**
   * The capability that holds the cumulative meter reading for Homey Energy.
   * Electricity uses meter_power (kWh); gas overrides this with meter_gas (m³).
   */
  protected energyMeterCapability(): string | null {
    return 'meter_power';
  }

  /**
   * Convert a raw consumption value into kWh. Electricity is already kWh;
   * gas may be reported in m³ and is converted by the gas subclass.
   */
  protected toEnergyUnit(value: number): number {
    return value;
  }

  /**
   * Convert a raw consumption value into the cumulative meter's unit
   * (kWh for electricity, m³ for gas).
   */
  protected toMeterUnit(value: number): number {
    return value;
  }

  /** Capability that receives the daily cost/earnings figure. */
  protected costCapability(): string {
    return 'octopus_cost_today';
  }

  private parseHM(s: string): number {
    const [h, m] = String(s).split(':').map((v) => Number(v));
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  }

  /** Whether the local time of an ISO instant falls in the Economy 7 night window. */
  protected isNightTime(iso: string, tz = this.homey.clock.getTimezone()): boolean {
    const parts: Record<string, string> = {};
    for (const p of new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(iso))) parts[p.type] = p.value;
    const mins = Number(parts.hour) * 60 + Number(parts.minute);
    const start = this.parseHM(String(this.getSetting('night_start') || '00:30'));
    const end = this.parseHM(String(this.getSetting('night_end') || '07:30'));
    return start <= end ? (mins >= start && mins < end) : (mins >= start || mins < end);
  }

  /**
   * Pick the unit rate applicable to a consumption record, honouring Economy 7
   * day/night registers when the tariff is two-register.
   */
  protected rateForRecord(iso: string, dayRates: Rate[], nightRates: Rate[]): Rate | null {
    if (this.isTwoRegisterTariff() && this.isNightTime(iso)) {
      return rateAt(nightRates, new Date(iso));
    }
    return rateAt(dayRates, new Date(iso));
  }

  /** Whether a day's standing charge is added to the cost figure (false for export). */
  protected includeStandingChargeInCost(): boolean {
    return true;
  }

  /**
   * The unit rates used to price HISTORICAL consumption over a window.
   *
   * The public REST unit-rate feed is empty for Intelligent Octopus Go accounts
   * (the settlement product publishes no public rows — the account's own
   * HalfHourly agreement is authoritative). The live price already recovers this
   * via `intelligentGoBaseRates`, leaving the resolved series in `this.rates`.
   * The cost-history paths (month cost, peak/off-peak/yesterday breakdown,
   * billing summary) fetch their own REST rates, so for IOG they would price
   * every record at £0. When the REST feed returns no rows for a single-register
   * import meter, fall back to the authoritative live series so those surfaces
   * stay consistent with the live "cost today" tile instead of showing zero.
   *
   * Two-register (Economy 7) meters are never substituted — their day/night
   * registers must not borrow the single-rate series.
   */
  protected costRatesForWindow(restDayRates: Rate[], twoRegister: boolean): Rate[] {
    if (twoRegister || restDayRates.length) return restDayRates;
    return this.rates;
  }

  private periodWindow(): { period_from: string; period_to: string } {
    const now = new Date();
    const from = new Date(now.getTime() - 30 * 3600_000); // cover the last 24h for cost calc
    const to = new Date(now.getTime() + 48 * 3600_000); // up to two days ahead
    return { period_from: from.toISOString(), period_to: to.toISOString() };
  }

  private assertCurrentClient(client: OctopusClient): void {
    if (this.client !== client) throw new SupersededAccountRequestError();
  }

  protected async refreshPrices(): Promise<void> {
    const { client } = this;
    const s = this.store();
    if (!s.productCode || !s.tariffCode) return;

    if (this.isTwoRegisterTariff()) {
      await this.refreshTwoRegisterPrices(s.productCode, s.tariffCode);
      return;
    }

    let rates = await this.client.standardUnitRates(
      s.fuel,
      s.productCode,
      s.tariffCode,
      this.periodWindow(),
    );
    this.assertCurrentClient(client);
    const primaryRates = rates;
    let current = rateAt(rates);
    let rateSource: 'rest' | 'iog-fallback' | 'unknown' = current ? 'rest' : 'unknown';
    let fallbackRates: Rate[] | null = null;
    if (!current) {
      fallbackRates = await this.client.latestStandardUnitRates(s.fuel, s.productCode, s.tariffCode);
      this.assertCurrentClient(client);
      const fallback = rateAt(fallbackRates);
      if (fallback) {
        rates = fallbackRates;
        current = fallback;
        rateSource = 'rest';
      }
    }
    if (!current) {
      const intelligentGoRates = await this.intelligentGoBaseRates();
      const fallback = rateAt(intelligentGoRates ?? []);
      if (fallback && intelligentGoRates) {
        rates = intelligentGoRates;
        current = fallback;
        rateSource = 'iog-fallback';
        this.log('Price-gap recovery: using the account IOG household base schedule.');
      }
    }
    this.assertCurrentClient(client);
    this.rates = rates;
    this.rateSource = rateSource;
    await this.onRatesUpdated();
    this.assertCurrentClient(client);
    if (!current) {
      this.logPriceGapDiagnostic(s, primaryRates, fallbackRates);
      throw new Error('Octopus returned no rate covering the current time.');
    }
    const value = Number(valueOf(current, this.vatInc()).toFixed(4));
    this.currentPrice = value;
    await this.setCapabilityValue('measure_octopus_price', value).catch(this.error);
    this.assertCurrentClient(client);
    await this.onPriceUpdated(value, current);
  }

  /**
   * Recover IOG household base prices when its public product endpoint has no
   * rows. Both legacy day/night and newer four-rate agreements expose the
   * household 23:30-05:30 schedule. Device and settlement prices stay separate.
   */
  private async intelligentGoBaseRates(): Promise<Rate[] | null> {
    const { client } = this;
    const s = this.store();
    if (s.fuel !== 'electricity' || s.isExport || !s.accountNumber || !s.tariffCode || !s.productCode
      || !this.isIntelligentGoTariff()) return null;
    // Capture the ORIGINAL stored codes before adoption may mutate them.
    const priorTariff = `${s.tariffCode ?? ''}`.toUpperCase();
    const priorProduct = `${s.productCode ?? ''}`.toUpperCase();
    try {
      const tariff = await this.activeIogTariff();
      this.assertCurrentClient(client);
      this.lastTariffCheck = Date.now();
      if (!tariff) return null;
      // Adopt the live code first (fixes a stale stored code for ALL typenames),
      // then only synthesise a schedule when the agreement carries an
      // authoritative two-band household schedule. For single-rate/half-hourly
      // types we deliberately do NOT fabricate a day/night schedule — adoption
      // lets the authoritative REST half-hourly rows recover.
      await this.maybeAdoptIogAgreement(tariff);
      this.assertCurrentClient(client);
      // FIRST-CLASS PRICE SOURCE: a HalfHourlyTariff agreement carries its own
      // authoritative half-hourly rows (like Agile REST rows). IOG is frequently
      // published this way with an EMPTY REST feed, so these rows are the only
      // current price — use them directly, never synthesise, never defer to REST.
      if (tariff.unitRates && tariff.unitRates.length) {
        const rows: Rate[] = iogUnitRatesToRates(tariff.unitRates);
        if (rateAt(rows)) {
          // Diagnostic (identifier-free): what bands does this account actually
          // publish? Reveals whether the off-peak rate is available upstream.
          this.log(`Price-gap recovery: HalfHourly rate bands — ${iogRateTypeSummary(tariff.unitRates)}.`);
          // AUTOMATIC day/night: IOG publishes the guaranteed 23:30–05:30 cheap
          // rate as a distinct OFF_PEAK row alongside the STANDARD day row. When
          // both household bands are present, reconstruct the two-band schedule
          // directly — no user configuration needed.
          const published = iogHouseholdBands(tariff.unitRates, Date.now());
          if (published) {
            const { from, to } = this.iogScheduleWindow();
            const synthesised = synthesiseIogDayNightRates(
              published, from, to, (slotStart) => this.isIogNightTime(slotStart),
            );
            this.log('Price-gap recovery: synthesising day/night from the published HalfHourly OFF_PEAK band.');
            return synthesised;
          }
          // IOG is commonly published as a HalfHourlyTariff whose `unitRates`
          // carry ONLY the single standard/day rate (e.g. 28.86p) — the
          // guaranteed off-peak band is NOT exposed as a distinct row. Promoting
          // a flat single-rate series to the authoritative price series flattens
          // every tile (Lowest/Highest/Average, Next price, off-peak cost) and
          // blinds the local cheapest-window planner (community 156860). When the
          // user has configured their IOG night rate, synthesise a proper
          // day/night series over the guaranteed window instead of pricing flat.
          const dayBase = isFlatUnitRates(tariff.unitRates) ? iogFlatDayRate(tariff.unitRates) : null;
          const override = dayBase ? this.iogNightRateOverride() : null;
          if (dayBase && override && override.inc !== dayBase.inc) {
            const { from, to } = this.iogScheduleWindow();
            const synthesised = synthesiseIogDayNightRates(
              {
                dayRate: dayBase.inc,
                nightRate: override.inc,
                preVatDayRate: dayBase.exc,
                preVatNightRate: override.exc,
              },
              from, to, (slotStart) => this.isIogNightTime(slotStart),
            );
            this.log('Price-gap recovery: HalfHourly rows are flat; synthesising day/night from the configured IOG night rate.');
            return synthesised;
          }
          if (hasConflictingIogIntervals(tariff.unitRates)) {
            this.log('Price-gap recovery: conflicting account rate intervals; price is unavailable.');
            return null;
          }
          this.log('Price-gap recovery: pricing from the account HalfHourly agreement rows (authoritative).');
          return rows;
        }
        this.log('Price-gap recovery: HalfHourly agreement rows do not cover now; deferring.');
      }
      if (!tariff.scheduleTrusted) {
        // The live code is adopted; fetch its authoritative REST rows NOW so we
        // recover within THIS refresh instead of waiting a cycle — but only when
        // adoption actually changed the code (else it repeats the same empty call
        // that brought us here). Falls closed to null if REST still has no rows.
        const changed = tariff.tariffCode.toUpperCase() !== priorTariff
          || tariff.productCode.toUpperCase() !== priorProduct;
        if (changed) {
          try {
            const restRates = await this.client.standardUnitRates(
              s.fuel, tariff.productCode, tariff.tariffCode, this.periodWindow(),
            );
            if (rateAt(restRates)) {
              this.log('Price-gap recovery: adopted the live IOG code and recovered its REST rows.');
              return restRates;
            }
          } catch (err) {
            if (mustStopPriceRecovery(err)) throw err;
            this.log('Price-gap recovery: REST retry on the adopted IOG code was unavailable.');
          }
        }
        this.log('Price-gap recovery: adopted the live IOG code; deferring rates to REST (untrusted schedule shape).');
        return null;
      }
      const { from, to } = this.iogScheduleWindow();
      return synthesiseIogDayNightRates(tariff, from, to, (slotStart) => this.isIogNightTime(slotStart));
    } catch (err) {
      if (mustStopPriceRecovery(err)) throw err;
      this.log('Intelligent Octopus Go account-rate fallback was unavailable.');
      return null;
    }
  }

  /**
   * When the household schedule was resolved from a DIFFERENT active agreement
   * than the stored code (the stored code was stale — the reason REST is empty),
   * adopt the real code so future lookups match exactly and the standing charge
   * uses the correct product. GraphQL is the sole source of IOG tariff truth
   * (see the IOG guard in checkTariffChange), so REST cannot revert this.
   */
  private async maybeAdoptIogAgreement(tariff: AccountIogTariff): Promise<void> {
    const { client } = this;
    const s = this.store();
    if (s.fuel !== 'electricity' || s.isExport || !this.isIntelligentGoTariff()) return;
    if (tariff.resolvedVia !== 'fallback') return;
    const sameCode = (s.tariffCode ?? '').toUpperCase() === tariff.tariffCode.toUpperCase()
      && (s.productCode ?? '').toUpperCase() === tariff.productCode.toUpperCase();
    if (sameCode) return;
    try {
      await this.setStoreValue('tariffCode', tariff.tariffCode);
      this.assertCurrentClient(client);
      await this.setStoreValue('productCode', tariff.productCode);
      this.assertCurrentClient(client);
      this.lastStandingRefresh = 0;
      this.lastMonthlyRefresh = 0;
      this.clearTariffReports();
      await this.ensureRegisterCapabilities().catch((err) => this.error(err));
      this.assertCurrentClient(client);
      const app = this.homey.app as Homey.App & { invalidateIogTariff?(a: string): void };
      app.invalidateIogTariff?.(s.accountNumber);
      this.log('Price-gap recovery: adopted the account IOG household tariff code (stored code was stale).');
    } catch (err) {
      if (err instanceof SupersededAccountRequestError) throw err;
      this.error('Could not adopt the resolved IOG tariff code:', err);
    }
  }

  /** Shared, cached active IOG tariff (dedupes the price-recovery and
   *  effective-rate reads to a single account-scoped, budgeted call). */
  private async activeIogTariff(): Promise<AccountIogTariff | null> {
    const s = this.store();
    if (!s.accountNumber || !s.tariffCode || !s.productCode) return null;
    const onResolve = (d: IogResolveDiagnostic): void => {
      this.lastIogResolve = d;
    };
    const app = this.homey.app as (Homey.App & {
      getCachedIogTariff?(a: string, acc: string, t: string, p: string,
        onResolve?: (d: IogResolveDiagnostic) => void): Promise<AccountIogTariff | null>;
    }) | undefined;
    if (app?.getCachedIogTariff) {
      return app.getCachedIogTariff(s.apiKey, s.accountNumber, s.tariffCode, s.productCode, onResolve);
    }
    return this.kraken.getActiveIogTariff(s.accountNumber, s.tariffCode, s.productCode, onResolve);
  }

  /**
   * Sprint 44 — opt-in *estimated* effective rate for Intelligent Octopus Go.
   * Populated only for IOG electricity import meters (null otherwise, so no
   * other tariff gets a spurious "estimate"). The whole-home effective rate
   * equals the authoritative household base; EV device rates are returned
   * separately and never folded in. Never a bill or settled price.
   */
  async getEffectiveRateView(throwOnError = false): Promise<EffectiveRateResult | null> {
    const s = this.store();
    if (s.fuel !== 'electricity' || s.isExport || !this.isIntelligentGoTariff()) return null;
    // Opt-in: the estimate is off by default and only computed when the user has
    // explicitly enabled it (app setting), so no meter surfaces an estimate — or
    // triggers a tariff lookup for it — without consent.
    if (!this.effectiveRateOptIn()) return null;

    let tariff: { evPeak: number | null; evOffPeak: number | null } | null = null;
    try {
      const t = await this.activeIogTariff();
      if (t) {
        const inc = this.vatInc();
        tariff = {
          evPeak: inc ? t.evDevicePeakRate : t.preVatEvDevicePeakRate,
          evOffPeak: inc ? t.evDeviceOffPeakRate : t.preVatEvDeviceOffPeakRate,
        };
      }
    } catch (err) {
      if (throwOnError) throw err;
      tariff = null; // fail closed
    }

    return computeEffectiveRate({
      optedIn: true,
      householdBase: this.currentPrice,
      inGuaranteedWindow: this.isIogNightTime(new Date()),
      activeKinds: this.activeDispatchKinds(),
      tariff,
      finalisedPrevHalfHour: this.finalisedPreviousHalfHourRate(),
    });
  }

  /** Whether the user has opted into the estimated effective rate (default off). */
  private effectiveRateOptIn(): boolean {
    try {
      return Boolean(this.homey.settings.get('effective_rate_estimate'));
    } catch (err) {
      return false;
    }
  }

  /** Kinds of dispatch active right now, from the reconciled dispatch view. */
  private activeDispatchKinds(): EffectiveDispatchKind[] {
    const view = this.getDispatchView() as DispatchView | null;
    if (!view || !Array.isArray(view.active)) return [];
    return view.active.map((w) => w.kind);
  }

  /** REST-authoritative rate for the just-ended half-hour, else null. The IOG
   *  GraphQL base-schedule fallback is intent, not settlement, so it never
   *  yields a "finalised" figure. */
  private finalisedPreviousHalfHourRate(): number | null {
    if (this.rateSource !== 'rest') return null;
    const slot = 30 * 60_000;
    const prev = new Date(Math.floor(Date.now() / slot) * slot - slot);
    const rate = rateAt(this.rates, prev);
    return rate ? Number(valueOf(rate, this.vatInc()).toFixed(2)) : null;
  }

  private isIntelligentGoTariff(): boolean {
    const code = `${this.store().productCode ?? ''}`.toUpperCase();
    return /(^|-)IOG(-|$)/.test(code)
      || (/^INTELLI-/.test(code) && !/^INTELLI-FLUX-/.test(code));
  }

  /**
   * The user-configured IOG off-peak (night) rate, as an inc-VAT + exc-VAT pair,
   * or null when unset/invalid. IOG's guaranteed 23:30–05:30 band is often absent
   * from the account's HalfHourly settlement rows, so this optional setting lets a
   * user restore correct two-band pricing without depending on an unverified
   * upstream schema. exc-VAT is derived using the standard 5% UK domestic
   * electricity VAT rate so it stays consistent with the settlement rows.
   */
  private iogNightRateOverride(): { inc: number; exc: number } | null {
    const raw = Number(this.getSetting('iog_night_rate'));
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return { inc: raw, exc: Number((raw / 1.05).toFixed(4)) };
  }

  /**
   * The horizon over which the IOG day/night schedule is synthesised into
   * `this.rates`. It reaches well back because month-to-date and billing-period
   * cost price IOG history against `this.rates` when the public REST feed is
   * empty (see `costRatesForWindow`); a short window would leave older records
   * unpriced (£0) and undercount the month. Still bounded (a few thousand slots).
   */
  private iogScheduleWindow(): { from: number; to: number } {
    return { from: this.localMidnight(-45).getTime(), to: this.localMidnight(3).getTime() };
  }

  private isIogNightTime(at: Date): boolean {
    const tz = this.homey.clock.getTimezone();
    const parts: Record<string, string> = {};
    for (const part of new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(at)) parts[part.type] = part.value;
    const minutes = Number(parts.hour) * 60 + Number(parts.minute);
    return minutes >= 23 * 60 + 30 || minutes < 5 * 60 + 30;
  }

  /**
   * Emit a privacy-safe summary of a "no rate covering now" failure so a user
   * diagnostic report can distinguish the competing root causes (stale/closed
   * agreement vs wrong tariff variant vs a genuine upstream gap) without ever
   * logging credentials, account/meter identifiers, or raw upstream bodies.
   */
  private logPriceGapDiagnostic(s: MeterStore, primary: Rate[], fallback: Rate[] | null): void {
    try {
      const bounds = (rows: Rate[]): { oldest: string | null; newest: string | null } => {
        const froms = rows
          .map((r) => new Date(r.valid_from).getTime())
          .filter((t) => Number.isFinite(t))
          .sort((a, b) => a - b);
        const day = (t: number): string => new Date(t).toISOString().slice(0, 10);
        return froms.length
          ? { oldest: day(froms[0]), newest: day(froms[froms.length - 1]) }
          : { oldest: null, newest: null };
      };
      const family = `${s.productCode ?? ''}`.toUpperCase().split('-')[0] || null;
      const shape = {
        fuel: s.fuel,
        role: s.isExport ? 'export' : 'import',
        register: this.isTwoRegisterTariff() ? '2R' : '1R',
        productFamily: family,
        dynamic: this.isDynamicTariff(),
        primaryCount: primary.length,
        primaryCurrentFound: rateAt(primary) !== null,
        primaryOpenEnded: primary.filter((r) => !r.valid_to).length,
        primaryBounds: bounds(primary),
        fallbackFetched: fallback !== null,
        fallbackCount: fallback?.length ?? 0,
        fallbackCurrentFound: fallback ? rateAt(fallback) !== null : false,
        fallbackOpenEnded: fallback ? fallback.filter((r) => !r.valid_to).length : 0,
        fallbackBounds: fallback ? bounds(fallback) : null,
        // IOG household-agreement resolution (identifier-free): did the GraphQL
        // fallback find an active agreement, and did the synthesized schedule
        // resolve the price? Distinguishes a stale-code-recovered gap from a
        // genuine "account has no active agreement" gap.
        iogResolve: this.lastIogResolve,
        iogFallbackResolved: this.rateSource === 'iog-fallback',
      };
      this.log('price-gap diagnostic (no identifiers):', JSON.stringify(shape));
    } catch (err) {
      // Diagnostics must never interfere with the refresh outcome.
      this.error('Could not build price-gap diagnostic:', err);
    }
  }

  protected async refreshTwoRegisterPrices(productCode: string, tariffCode: string): Promise<void> {
    const { client } = this;
    let [day, night] = await Promise.all([
      this.client.registerUnitRates('day', productCode, tariffCode, this.periodWindow()),
      this.client.registerUnitRates('night', productCode, tariffCode, this.periodWindow()),
    ]);
    this.assertCurrentClient(client);
    let dayRate = rateAt(day);
    let nightRate = rateAt(night);
    if (!dayRate || !nightRate) {
      [day, night] = await Promise.all([
        this.client.latestRegisterUnitRates('day', productCode, tariffCode),
        this.client.latestRegisterUnitRates('night', productCode, tariffCode),
      ]);
      dayRate = rateAt(day);
      nightRate = rateAt(night);
    }
    // Use the day rates for the headline price and cost approximation; the exact
    // day/night switch time is region-specific and set via device settings.
    this.assertCurrentClient(client);
    this.rates = day;
    this.nightRates = night;
    this.rateSource = 'rest';
    await this.onRatesUpdated();
    this.assertCurrentClient(client);
    if (!dayRate || !nightRate) {
      throw new Error('Octopus returned no current day/night register rate.');
    }
    if (dayRate && this.hasCapability('octopus_price_day')) {
      await this.setCapabilityValue('octopus_price_day', Number(valueOf(dayRate, this.vatInc()).toFixed(2))).catch(this.error);
    }
    this.assertCurrentClient(client);
    if (nightRate && this.hasCapability('octopus_price_night')) {
      await this.setCapabilityValue('octopus_price_night', Number(valueOf(nightRate, this.vatInc()).toFixed(2))).catch(this.error);
    }
    this.assertCurrentClient(client);
    const currentRate = this.isNightTime(new Date().toISOString()) ? nightRate : dayRate;
    const value = Number(valueOf(currentRate, this.vatInc()).toFixed(4));
    this.currentPrice = value;
    await this.setCapabilityValue('measure_octopus_price', value).catch(this.error);
    this.assertCurrentClient(client);
    await this.onPriceUpdated(value, currentRate);
  }

  /** Hook fired after the current price capability is set (Flow triggers etc.). */
  protected async onPriceUpdated(value: number, _rate: Rate): Promise<void> {
    if (this.hasCapability('octopus_price_level')) {
      const level = priceLevel(value, this.thresholds());
      await this.setCapabilityValue('octopus_price_level', level).catch(this.error);
    }
  }

  /** Hook fired after this.rates is replaced (subclasses detect new-rate horizons). */
  protected async onRatesUpdated(): Promise<void> {
    // no-op by default
  }

  /** The furthest-ahead instant covered by the cached rates (ms), or 0. */
  ratesHorizon(): number {
    return computeRatesHorizon(this.rates);
  }

  /** Cheapest / most expensive upcoming rate values (p/kWh) for tonight tokens. */
  upcomingExtremes(): { cheapest: number; cheapestStart: string; expensive: number } | null {
    const ext = computeUpcomingExtremes(this.rates, Date.now(), this.vatInc());
    if (!ext) return null;
    return {
      cheapest: ext.cheapest,
      cheapestStart: this.formatLocal(new Date(ext.cheapestStartIso)),
      expensive: ext.expensive,
    };
  }

  /** Is the current price within the cheapest `percent`% of the next `hours`? */
  isInCheapestPercentile(percent: number, hours: number, at: Date = new Date()): boolean {
    const current = rateAt(this.rates, at);
    if (!current) return false;
    const to = new Date(at.getTime() + hours * 3600_000);
    const window = ratesInWindow(this.rates, this.planningWindowStart(at), to);
    return isWithinCheapestPercentile(window, current, this.vatInc(), percent);
  }

  /** Local time string for the start of the next smart-charge slot, or null. */
  nextChargeStart(durationHours: number, byTime: string, maxPrice?: number): string | null {
    const plan = this.getCheapestPlan(durationHours, byTime, maxPrice);
    const now = Date.now();
    const upcoming = plan.find((r) => new Date(r.valid_from).getTime() >= now)
      ?? plan.find((r) => rateCovers(r, new Date()));
    return upcoming ? this.formatLocal(new Date(upcoming.valid_from)) : null;
  }

  /** Cheap/expensive thresholds (p/kWh) from settings, with sensible defaults. */
  protected thresholds(): { cheap: number; expensive: number } {
    const cheap = Number(this.getSetting('cheap_threshold'));
    const expensive = Number(this.getSetting('expensive_threshold'));
    return {
      cheap: Number.isFinite(cheap) ? cheap : 15,
      expensive: Number.isFinite(expensive) ? expensive : 30,
    };
  }

  // --- Dynamic-pricing intelligence ---------------------------------------

  /** The current price level (plunge/cheap/normal/expensive), or null. */
  getPriceLevel(at: Date = new Date()): PriceLevel | null {
    const rate = rateAt(this.rates, at);
    if (!rate) return null;
    return priceLevel(valueOf(rate, this.vatInc()), this.thresholds());
  }

  /** The cheapest upcoming rate within an optional forward window (hours). */
  getCheapestUpcoming(withinHours?: number): Rate | null {
    const now = new Date();
    const to = withinHours ? new Date(now.getTime() + withinHours * 3600_000) : undefined;
    const forward = this.rates.filter((r) => {
      const end = r.valid_to ? new Date(r.valid_to).getTime() : Infinity;
      return end > now.getTime();
    });
    return cheapestRate(forward, { from: now, to, incVat: this.vatInc() });
  }

  /** The cheapest contiguous block of `slots` half-hours in the forward window. */
  getCheapestWindow(slots: number, withinHours?: number): Rate[] | null {
    const now = new Date();
    const to = withinHours ? new Date(now.getTime() + withinHours * 3600_000) : undefined;
    return cheapestWindow(this.rates, slots, {
      from: this.planningWindowStart(now), to, incVat: this.vatInc(),
    });
  }

  /** Is the current half-hour the cheapest in the (optional) forward window? */
  isCheapestNow(withinHours?: number, at: Date = new Date()): boolean {
    return isCheapestSlotNow(this.rates, at, { withinHours, incVat: this.vatInc() });
  }

  /** Public entry point for the "refresh now" Flow action. */
  async refreshNow(): Promise<void> {
    await this.refresh();
  }

  /** Whether the user has explicitly opted in to boost (write) control. Default OFF:
   *  boost is a real, versionless write to the charger, so it is never inferred. */
  private boostControlEnabled(): boolean {
    return this.homey.settings.get('enable_boost_control') === true;
  }

  private boostTargets(devices: SmartFlexDevice[], accountNumber: string) {
    return devices.filter((d) => d.typename === 'SmartFlexVehicle' || d.typename === 'SmartFlexChargePoint'
      || (d.typename === 'SmartFlexDevice' && (d.category === 'EV' || d.category === 'CHARGE_POINT')))
      .map((d) => {
        const id = opaqueKey(this.homey, JSON.stringify([accountNumber, d.deviceId]));
        const kind = d.category === 'EV' ? 'EV' : this.homey.__('boost.charge_point');
        const name = d.name && d.name !== d.deviceId ? `${d.name} (${kind})` : kind;
        return { deviceId: d.deviceId, id, name };
      });
  }

  async getBoostTargetChoices(query: string): Promise<{ id: string; name: string }[]> {
    if (!this.boostControlEnabled()) throw new Error(this.homey.__('error.boost_disabled'));
    const { apiKey, accountNumber } = this.store();
    const app = this.homey.app as Homey.App & {
      getCachedDevices(k: string, a: string): Promise<SmartFlexDevice[]>;
    };
    const devices = await app.getCachedDevices(apiKey, accountNumber);
    const targets = this.boostTargets(devices, accountNumber);
    const nameCounts = new Map<string, number>();
    for (const target of targets) {
      const label = target.name.toLowerCase();
      nameCounts.set(label, (nameCounts.get(label) ?? 0) + 1);
    }
    const search = query.trim().toLowerCase();
    const matches = targets.filter((d) => d.name.toLowerCase().includes(search));
    const identifiable = matches.filter((d) => nameCounts.get(d.name.toLowerCase()) === 1);
    if (matches.length && !identifiable.length) throw new Error(this.homey.__('error.boost_duplicate_names'));
    return identifiable.map(({ id, name }) => ({ id, name }));
  }

  private async controlBoost(action: 'BOOST' | 'CANCEL', target?: string): Promise<{ currentState: string }> {
    if (!this.boostControlEnabled()) throw new Error(this.homey.__('error.boost_disabled'));
    const client = this.kraken;
    const { accountNumber } = this.store();
    // Membership can change after the picker or the last scheduled poll.
    const devices = await client.getDevices(accountNumber);
    if (client !== this.kraken) throw new Error(this.homey.__('error.boost_target_unavailable'));
    if (!this.boostControlEnabled()) throw new Error(this.homey.__('error.boost_disabled'));
    const targets = this.boostTargets(devices, accountNumber);
    if (!targets.length) throw new Error(this.homey.__('error.no_iog_device'));
    if (target === undefined && targets.length > 1) throw new Error(this.homey.__('error.boost_target_required'));
    const chosen = target === undefined ? targets[0] : targets.find((d) => d.id === target);
    if (!chosen) throw new Error(this.homey.__('error.boost_target_unavailable'));
    return client.updateBoostCharge(chosen.deviceId, action);
  }

  bumpCharge(target?: string): Promise<{ currentState: string }> {
    return this.controlBoost('BOOST', target);
  }

  cancelBoost(target?: string): Promise<{ currentState: string }> {
    return this.controlBoost('CANCEL', target);
  }

  /** Is `at` within the cheapest contiguous `durationHours` block of the next `withinHours`? */
  isWithinCheapestPeriod(durationHours: number, withinHours: number, at: Date = new Date()): boolean {
    const slots = Math.max(1, Math.round(durationHours * 2));
    const win = this.getCheapestWindow(slots, withinHours);
    if (!win || !win.length) return false;
    const start = new Date(win[0].valid_from).getTime();
    const lastTo = win[win.length - 1].valid_to;
    const end = lastTo ? new Date(lastTo).getTime() : Infinity;
    const t = at.getTime();
    return t >= start && t < end;
  }

  /** Find the cheapest `durationHours` block within `withinHours`, for the Flow action. */
  findCheapestSlot(withinHours: number, durationHours: number): { start_time: string; price: number } | null {
    const slots = Math.max(1, Math.round(durationHours * 2));
    const win = this.getCheapestWindow(slots, withinHours);
    if (!win || !win.length) return null;
    const avg = win.reduce((acc, r) => acc + valueOf(r, this.vatInc()), 0) / win.length;
    return {
      start_time: this.formatLocal(new Date(win[0].valid_from)),
      price: Number(avg.toFixed(2)),
    };
  }

  /** Plan the cheapest (non-contiguous) `durationHours` before `byTime`, for the Flow action. */
  findCheapestHours(durationHours: number, byTime: string, maxPrice?: number): { count: number; first_start: string; price: number; saving_pct: number } | null {
    const plan = this.getCheapestPlan(durationHours, byTime, maxPrice);
    if (!plan.length) return null;
    const avg = plan.reduce((acc, r) => acc + valueOf(r, this.vatInc()), 0) / plan.length;
    const window = ratesInWindow(this.rates, new Date(), this.nextLocalTime(byTime))
      .map((r) => valueOf(r, this.vatInc()));
    const dayAvg = window.length ? window.reduce((a, b) => a + b, 0) / window.length : avg;
    const savingPct = dayAvg > 0 ? ((dayAvg - avg) / dayAvg) * 100 : 0;
    return {
      count: plan.length,
      first_start: this.formatLocal(new Date(plan[0].valid_from)),
      price: Number(avg.toFixed(2)),
      saving_pct: Number(savingPct.toFixed(0)),
    };
  }

  /**
   * Find the most expensive contiguous block of `durationHours` within
   * `withinHours` — for exports, the best time to sell. Returns start + avg price.
   */
  findPeakSlot(withinHours: number, durationHours: number): { start_time: string; price: number } | null {
    const slots = Math.max(1, Math.round(Number(durationHours) * 2));
    const now = new Date();
    const to = withinHours ? new Date(now.getTime() + withinHours * 3600_000) : undefined;
    const win = expensiveWindow(this.rates, slots, {
      from: this.planningWindowStart(now), to, incVat: this.vatInc(),
    });
    if (!win || !win.length) return null;
    const avg = win.reduce((a, r) => a + valueOf(r, this.vatInc()), 0) / win.length;
    return { start_time: this.formatLocal(new Date(win[0].valid_from)), price: Number(avg.toFixed(2)) };
  }

  /** Is `at` within the most expensive `durationHours` block of the next `withinHours`? */
  isPeakNow(withinHours: number, durationHours: number, at: Date = new Date()): boolean {
    const slots = Math.max(1, Math.round(Number(durationHours) * 2));
    const to = withinHours ? new Date(at.getTime() + withinHours * 3600_000) : undefined;
    const win = expensiveWindow(this.rates, slots, {
      from: this.planningWindowStart(at), to, incVat: this.vatInc(),
    });
    if (!win || !win.length) return false;
    const start = new Date(win[0].valid_from).getTime();
    const lastTo = win[win.length - 1].valid_to;
    const end = lastTo ? new Date(lastTo).getTime() : Infinity;
    return at.getTime() >= start && at.getTime() < end;
  }

  /** True only in the first slot of the recommended export window. */
  peakWindowStartedNow(withinHours: number, durationHours: number, at: Date = new Date()): boolean {
    const current = rateAt(this.rates, at);
    if (!current || !this.isPeakNow(withinHours, durationHours, at)) return false;
    const previousSlot = new Date(Date.parse(current.valid_from) - 1);
    return !this.isPeakNow(withinHours, durationHours, previousSlot);
  }

  /**
   * Recommend one contiguous charge window using cached price and carbon data.
   * The result is forecast-only and fails closed when either horizon is incomplete.
   */
  getCostCarbonPlan(
    durationHours: number,
    withinHours: number,
    greenness = 0.5,
    energyKwh?: number,
    at: Date = new Date(),
    includeCurrentSlot = false,
  ): CostCarbonPlan {
    return evaluateCostCarbonPlan(this.rates, this.carbonForecastForWeighting(), {
      now: at,
      horizonEnd: new Date(at.getTime() + Number(withinHours) * 60 * 60_000),
      durationSlots: Math.ceil(Number(durationHours) * 2),
      greenness,
      incVat: this.vatInc(),
      energyKwh,
      includeCurrentSlot,
    });
  }

  /** True while the current slot is inside the cost/carbon recommendation. */
  isInCostCarbonWindow(
    durationHours: number,
    withinHours: number,
    greenness = 0.5,
    at: Date = new Date(),
  ): boolean {
    return this.getCostCarbonPlan(
      durationHours,
      withinHours,
      greenness,
      undefined,
      at,
      true,
    ).activeNow;
  }

  /** True only in the first slot of the current cost/carbon recommendation. */
  costCarbonWindowStartedNow(
    durationHours: number,
    withinHours: number,
    greenness = 0.5,
    at: Date = new Date(),
  ): boolean {
    const current = rateAt(this.rates, at);
    const result = this.getCostCarbonPlan(durationHours, withinHours, greenness, undefined, at, true);
    if (!current || !result.activeNow) return false;
    const previousSlot = new Date(Date.parse(current.valid_from) - 1);
    return !this.getCostCarbonPlan(
      durationHours,
      withinHours,
      greenness,
      undefined,
      previousSlot,
      true,
    ).activeNow;
  }

  planGreenCharge(neededKwh: number, chargeRateKw: number, byTime: string, greenness = 0.5): {
    count: number;
    first_start: string;
    end: string;
    price: number;
    carbon: number;
    estimated_cost: number;
    estimated_emissions: number;
    extra_price: number;
    carbon_reduction: number;
    confidence: string;
    estimate_label: string;
  } | null {
    if (!(neededKwh > 0) || !(chargeRateKw > 0)) return null;
    const now = new Date();
    const result = evaluateCostCarbonPlan(this.rates, this.carbonForecastForWeighting(), {
      now,
      horizonEnd: this.nextLocalTime(byTime),
      durationSlots: Math.ceil(neededKwh / (chargeRateKw * 0.5)),
      greenness,
      incVat: this.vatInc(),
      energyKwh: neededKwh,
      energyPerSlotKwh: chargeRateKw * 0.5,
    });
    if (!result.available || !result.start || !result.end
      || result.averagePrice === null || result.averageCarbon === null
      || result.estimatedCost === null || result.estimatedEmissionsKg === null
      || result.extraPriceVsCheapest === null || result.carbonReductionVsCheapest === null) {
      return null;
    }
    return {
      count: result.slots.length,
      first_start: this.formatLocal(new Date(result.start)),
      end: this.formatLocal(new Date(result.end)),
      price: result.averagePrice,
      carbon: result.averageCarbon,
      estimated_cost: result.estimatedCost,
      estimated_emissions: result.estimatedEmissionsKg,
      extra_price: result.extraPriceVsCheapest,
      carbon_reduction: result.carbonReductionVsCheapest,
      confidence: result.confidence,
      estimate_label: result.estimateLabel,
    };
  }

  /** Carbon forecast for weighting; overridden by the electricity device. */
  protected carbonForecastForWeighting(): Array<{ from: string; to: string; intensity: number }> {
    return [];
  }

  /** Format an instant as a short local time string using Homey's timezone. */
  protected formatLocal(d: Date): string {
    const tz = this.homey.clock.getTimezone();
    return new Intl.DateTimeFormat('en-GB', {
      weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz,
    }).format(d);
  }

  /** Whether an app-level notification toggle is enabled. */
  protected notifyEnabled(key: string, def = false): boolean {
    const v = this.homey.settings.get(key);
    return (v === undefined || v === null) ? def : Boolean(v);
  }

  /** Create a Homey timeline notification (best-effort). */
  protected async notify(excerpt: string): Promise<void> {
    try {
      await this.homey.notifications.createNotification({ excerpt });
    } catch (err) {
      this.error('Notification failed:', err);
    }
  }

  /** The next future instant whose local wall-clock time is `hh:mm`. */
  protected nextLocalTime(hhmm: string): Date {
    const now = new Date();
    const [th, tm] = hhmm.split(':').map((v) => Number(v));
    const hour = Number.isFinite(th) ? Math.min(23, Math.max(0, th)) : 7;
    const minute = Number.isFinite(tm) ? Math.min(59, Math.max(0, tm)) : 0;
    const parts = this.localDateParts(now);
    let target = this.zonedTime(parts.year, parts.month, parts.day, hour, minute);
    if (target.getTime() <= now.getTime()) {
      const next = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 1));
      target = this.zonedTime(
        next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), hour, minute,
      );
    }
    return target;
  }

  /**
   * The cheapest `durationHours` of half-hours (non-contiguous) between now and
   * the next occurrence of `byTime` (hh:mm). Sorted ascending by time.
   * `maxPrice` (p/kWh) optionally excludes slots above a cap.
   */
  getCheapestPlan(durationHours: number, byTime: string, maxPrice?: number): Rate[] {
    const slots = Math.max(1, Math.round(Number(durationHours) * 2));
    const to = this.nextLocalTime(byTime);
    const now = new Date();
    const plan = cheapestSlots(this.rates, slots, {
      from: this.planningWindowStart(now), to, incVat: this.vatInc(), maxPrice,
    });
    return plan.length === slots ? plan : [];
  }

  /** Is `at` inside the cheapest plan for the given duration/deadline? */
  isInCheapestPlan(durationHours: number, byTime: string, maxPrice?: number, at: Date = new Date()): boolean {
    return this.getCheapestPlan(durationHours, byTime, maxPrice).some((r) => rateCovers(r, at));
  }

  /**
   * Target-rate (BL-22): the cheapest `durationHours` of half-hours AT OR UNDER
   * `maxPrice` (p/kWh; 0/undefined = no cap) before `byTime`, over the current
   * rates snapshot. Pure, stateless, zero new requests — recomputed on demand.
   * Cap-not-met and an incomplete horizon are first-class results (see
   * `lib/planning/targetRate.ts`). Forward prices are always estimates.
   */
  getTargetRateView(durationHours: number, byTime: string, maxPrice?: number, at: Date = new Date()): TargetRateResult {
    const cap = Number(maxPrice);
    return evaluateTargetRate(this.rates, {
      now: at,
      deadline: this.nextLocalTime(byTime),
      durationSlots: Math.max(1, Math.round(Number(durationHours) * 2)),
      maxPrice: Number.isFinite(cap) && cap > 0 ? cap : undefined,
      incVat: this.vatInc(),
    });
  }

  /** Whether now is inside a satisfiable target-rate window (backs the condition). */
  isInTargetRateWindow(durationHours: number, byTime: string, maxPrice?: number): boolean {
    return this.getTargetRateView(durationHours, byTime, maxPrice).activeNow;
  }

  /** Rising edge: a target-rate slot is active now but was NOT one half-hour ago
   *  — backs the start trigger, evaluated on the existing half-hour price path
   *  (no timer). */
  targetRateStartedNow(durationHours: number, byTime: string, maxPrice?: number): boolean {
    const now = new Date();
    if (!this.getTargetRateView(durationHours, byTime, maxPrice, now).activeNow) return false;
    const before = this.getTargetRateView(durationHours, byTime, maxPrice, new Date(now.getTime() - 30 * 60_000));
    return !before.activeNow;
  }

  /** Plan tokens for the `get_target_rate_plan` action; null only when there is
   *  no data to evaluate (a cap-not-met result still returns tokens with
   *  `target_met:false` so a Flow can branch instead of failing). */
  getTargetRatePlan(durationHours: number, byTime: string, maxPrice?: number): {
    start: string; end: string; average_price: number; max_slot_price: number;
    target_met: boolean; cheapest_available: number; slots: number;
  } | null {
    const v = this.getTargetRateView(durationHours, byTime, maxPrice);
    if (!v.available) return null;
    return {
      start: v.start ?? '',
      end: v.end ?? '',
      average_price: v.averagePrice ?? 0,
      max_slot_price: v.maxSlotPrice ?? 0,
      target_met: v.met,
      cheapest_available: v.cheapestAvailablePrice ?? 0,
      slots: v.slots.length,
    };
  }

  /** A configured price cap (p/kWh) for the smart-charge window, or undefined. */
  protected smartChargeMaxPrice(): number | undefined {
    const v = Number(this.getSetting('smart_charge_max_price'));
    return Number.isFinite(v) && v > 0 ? v : undefined;
  }

  /**
   * Plan an EV/battery charge: pick the cheapest half-hours before `byTime` that
   * deliver `neededKwh` at `chargeRateKw`. Returns slot count, first start,
   * average price and estimated cost. `maxPrice` optionally caps slot price.
   */
  planCharge(neededKwh: number, chargeRateKw: number, byTime: string, maxPrice?: number): {
    count: number; first_start: string; price: number; cost: number;
  } | null {
    const energyNeeded = Number(neededKwh);
    const chargeRate = Number(chargeRateKw);
    if (!Number.isFinite(energyNeeded) || energyNeeded <= 0
      || !Number.isFinite(chargeRate) || chargeRate <= 0) return null;
    const energyPerSlot = chargeRate * 0.5;
    const slots = Math.ceil(energyNeeded / energyPerSlot);
    const to = this.nextLocalTime(byTime);
    const chosen = cheapestSlots(this.rates, slots, {
      from: this.planningWindowStart(), to, incVat: this.vatInc(), maxPrice,
    });
    if (chosen.length < slots) return null;
    const avg = chosen.reduce((a, r) => a + valueOf(r, this.vatInc()), 0) / chosen.length;
    let remaining = energyNeeded;
    const byPrice = [...chosen].sort((a, b) => valueOf(a, this.vatInc()) - valueOf(b, this.vatInc()));
    const costPence = byPrice.reduce((cost, rate) => {
      const energy = Math.min(remaining, energyPerSlot);
      remaining -= energy;
      return cost + energy * valueOf(rate, this.vatInc());
    }, 0);
    return {
      count: chosen.length,
      first_start: this.formatLocal(new Date(chosen[0].valid_from)),
      price: Number(avg.toFixed(2)),
      cost: Number((costPence / 100).toFixed(2)),
    };
  }

  // --- Sprint 47: opt-in planner & tariff analytics ------------------------

  /** Privacy-safe planning seed: a NON-reversible hash of the device id (never
   *  the raw id) plus any user seed. Contains no wall-clock or window timestamps,
   *  so `random` is reproducible for a given device + user seed. Never logged. */
  private plannerSeed(userSeed: string): string {
    let id = '';
    try {
      id = String(this.getData()?.id ?? '');
    } catch (err) {
      id = '';
    }
    return `${seedToUint32(id)}|${userSeed ?? ''}`;
  }

  private priceBasisLabel(): 'vat-inclusive' | 'vat-exclusive' {
    return this.vatInc() ? 'vat-inclusive' : 'vat-exclusive';
  }

  /**
   * Tie-aware extreme contiguous slot (cheapest for import, dearest for export)
   * with a declared window and tie rule. Never clamps negatives.
   */
  findExtremeSlotAdvanced(
    kind: 'import' | 'export', withinHours: number, durationHours: number,
    tie: TieStrategy, userSeed: string,
  ): {
    start_time: string; end_time: string; price: number;
    window_start: string; window_end: string; tie_rule: string;
    price_basis: string; estimate_label: string;
  } | null {
    const slots = Math.max(1, Math.round(Number(durationHours) * 2));
    const now = new Date();
    const from = this.planningWindowStart(now);
    const to = withinHours > 0 ? new Date(now.getTime() + withinHours * 3600_000) : this.nextLocalTime('00:00');
    const rng = createSeededRandom(this.plannerSeed(userSeed));
    const opts = {
      from, to, incVat: this.vatInc(), tie, rng,
    };
    const win = kind === 'export'
      ? selectExpensiveWindow(this.rates, slots, opts)
      : selectCheapestWindow(this.rates, slots, opts);
    if (!win || !win.length) return null;
    const avg = win.reduce((a, r) => a + valueOf(r, this.vatInc()), 0) / win.length;
    const last = win[win.length - 1];
    const lastEnd = last.valid_to ?? new Date(new Date(last.valid_from).getTime() + 30 * 60_000).toISOString();
    return {
      start_time: this.formatLocal(new Date(win[0].valid_from)),
      end_time: this.formatLocal(new Date(lastEnd)),
      price: Number(avg.toFixed(2)),
      window_start: this.formatLocal(from),
      window_end: this.formatLocal(to),
      tie_rule: tie,
      price_basis: this.priceBasisLabel(),
      estimate_label: 'Estimated plan — not a settled bill',
    };
  }

  /**
   * Tie-aware complete plan for `kind` with estimated saving/uplift vs a uniform
   * window baseline. Returns null on insufficient window (never a partial plan).
   */
  planAdvanced(
    kind: 'import' | 'export', neededKwh: number, rateKw: number, byTime: string,
    tie: TieStrategy, userSeed: string,
  ): {
    count: number; first_start: string; last_end: string;
    weighted_average_price: number; estimated_amount: number;
    baseline_amount: number; estimated_saving: number;
    window_start: string; window_end: string; tie_rule: string; estimate_label: string;
  } | null {
    const now = new Date();
    const from = this.planningWindowStart(now);
    const to = this.nextLocalTime(byTime);
    const rng = createSeededRandom(this.plannerSeed(userSeed));
    const plan = planEnergy(this.rates, Number(neededKwh), Number(rateKw), {
      from, to, incVat: this.vatInc(), tie, rng, kind,
    });
    if (!plan) return null;
    // Baseline over the SAME eligible slots the planner can use (whole slots that
    // finish by the deadline) — so the estimate never compares the plan against an
    // infeasible/overrun population. Eligible slots are full 30-min rows, so the
    // simple mean equals the duration-weighted mean.
    const eligible = this.rates
      .filter((r) => {
        const s = new Date(r.valid_from).getTime();
        const e = r.valid_to ? new Date(r.valid_to).getTime() : s + 30 * 60_000;
        return s >= from.getTime() && e <= to.getTime();
      })
      .map((r) => valueOf(r, this.vatInc()));
    const windowAvg = eligible.length
      ? eligible.reduce((a, b) => a + b, 0) / eligible.length
      : plan.weightedAveragePrice;
    const savings = estimatePlanSavings(plan.neededKwh, plan.weightedAveragePrice, windowAvg);
    // estimatePlanSavings is import-oriented (baseline - plan). For export the
    // favourable direction is reversed, so the uplift is plan - baseline.
    const signedSaving = kind === 'export' ? -savings.estimatedSaving : savings.estimatedSaving;
    const last = plan.allocations[plan.allocations.length - 1];
    return {
      count: plan.count,
      first_start: this.formatLocal(new Date(plan.allocations[0].from)),
      last_end: this.formatLocal(new Date(last.to)),
      weighted_average_price: Number(plan.weightedAveragePrice.toFixed(2)),
      estimated_amount: Number((plan.estimatedAmount / 100).toFixed(2)),
      baseline_amount: Number((savings.baselineAmount / 100).toFixed(2)),
      estimated_saving: Number((signedSaving / 100).toFixed(2)),
      window_start: this.formatLocal(from),
      window_end: this.formatLocal(to),
      tie_rule: tie,
      estimate_label: savings.label,
    };
  }

  /** Relative price-band analysis of a whole local tariff day (today/tomorrow). */
  analysePriceDay(which: 'today' | 'tomorrow'): {
    window_start: string; window_end: string; current_band: string;
    time_weighted_average: number; median: number; q1: number; q3: number;
    relative_offpeak_share: number; negative_slots: number; spike_slots: number;
    price_basis: string; tie_rule: string; estimate_label: string;
  } | null {
    const from = which === 'tomorrow' ? this.localMidnight(1) : this.localMidnight(0);
    const to = which === 'tomorrow' ? this.localMidnight(2) : this.localMidnight(1);
    const a = analysePriceWindow(this.rates, from, to, { incVat: this.vatInc() });
    if (!a) return null;
    const current = which === 'today' ? rateAt(this.rates, new Date()) : null;
    const currentBand = current
      ? classifyBand(valueOf(current, this.vatInc()), a.points, a.spikeThreshold)
      : '';
    return {
      window_start: this.formatLocal(from),
      window_end: this.formatLocal(to),
      current_band: currentBand,
      time_weighted_average: Number(a.timeWeightedAverage.toFixed(2)),
      median: Number(a.median.toFixed(2)),
      q1: Number(a.q1.toFixed(2)),
      q3: Number(a.q3.toFixed(2)),
      relative_offpeak_share: Number((a.relativeOffPeakShare * 100).toFixed(0)),
      negative_slots: a.negativeSlots,
      spike_slots: a.spikeSlots,
      price_basis: a.priceBasis,
      tie_rule: a.tieRule,
      estimate_label: 'Relative to the stated local-day window — tariff prices, not settled',
    };
  }

  /** The current price's relative band over today's complete local day, or null
   *  when the day is not fully published or there is no current price. */
  currentPriceBand(): RelativeBand | null {
    const from = this.localMidnight(0);
    const to = this.localMidnight(1);
    const a = analysePriceWindow(this.rates, from, to, { incVat: this.vatInc() });
    const current = rateAt(this.rates, new Date());
    if (!a || !current) return null;
    return classifyBand(valueOf(current, this.vatInc()), a.points, a.spikeThreshold);
  }

  // --- Reporting -----------------------------------------------------------

  private replay?: { tariff: string; report: Awaited<ReturnType<typeof replayTariffs>> };
  private nextReplay = 0;
  private replayBusy = false;

  getTariffReplay() {
    const saved = this.replay;
    return saved && saved.tariff === this.store().tariffCode && saved.report.incVat === this.vatInc() ? saved.report : null;
  }

  async runTariffReplay(days: number, ending: number) {
    const s = this.store();
    const { client } = this;
    const incVat = this.vatInc();
    if (s.fuel !== 'electricity' || s.isExport || !s.tariffCode) throw new Error('Choose an electricity import meter.');
    if (this.replayBusy || Date.now() < this.nextReplay) throw new Error('Wait at least 15 minutes between tariff replays.');
    this.replayBusy = true;
    this.nextReplay = Date.now() + 15 * 60000;
    this.replay = undefined;
    const { tariffCode } = s;
    const check = () => {
      this.assertCurrentClient(client);
      if (tariffCode !== this.store().tariffCode || incVat !== this.vatInc()) throw new SupersededAccountRequestError();
    };
    try {
      const report = await replayTariffs(client, {
        now: new Date(),
        days,
        ending,
        tariff: tariffCode,
        incVat,
        account: s.accountNumber,
        mpan: s.mpxn,
        serial: s.serial,
        check,
        isNight: (iso) => this.isNightTime(iso, 'Europe/London'),
      });
      check();
      this.replay = { tariff: tariffCode, report };
      return {
        best: report.best || 'No complete comparison',
        saving: report.saving?.toFixed(2) ?? 'Unavailable',
        usage: report.results[0].usageCoverage,
        prices: report.results[0].priceCoverage,
      };
    } finally {
      this.replayBusy = false;
    }
  }

  /**
   * Compare the current tariff against a few candidate Octopus products using
   * the last `days` of real consumption. Returns the cheapest option and the
   * estimated annual saving vs. the current tariff.
   */
  async compareTariffs(days: number): Promise<{
    best_product: string;
    current_annual: number;
    best_annual: number;
    annual_saving: number;
    confidence: string;
    note: string;
  } | null> {
    const s = this.store();
    if (!s.productCode || !s.tariffCode || !s.mpxn || !s.serial) return null;
    const region = regionFromTariff(s.tariffCode) ?? 'C';
    const d = Math.min(90, Math.max(7, Math.round(Number(days) || 30)));
    const now = new Date();
    const from = new Date(now.getTime() - d * 86_400_000);
    const window = { period_from: from.toISOString(), period_to: now.toISOString() };

    const records = await this.client.consumption(s.fuel, s.mpxn, s.serial, { ...window, order_by: 'period' });
    if (!records.length) return null;

    const candidates: Array<{ name: string; productCode: string; tariffCode: string; volatility: TariffVolatility }> = [
      {
        name: 'Current',
        productCode: s.productCode,
        tariffCode: s.tariffCode,
        volatility: /AGILE|TRACKER/i.test(s.productCode) ? 'variable' : 'stable',
      },
    ];
    if (s.fuel === 'electricity') {
      for (const [label, frag] of [['Agile', 'agile'], ['Go', 'go'], ['Flexible', 'flexible']]) {
        // eslint-disable-next-line no-await-in-loop
        const code = await this.client.findProductCode(frag);
        if (code && code !== s.productCode) {
          // Resolve the API's real regional code rather than assuming its
          // register/payment-method naming convention.
          // eslint-disable-next-line no-await-in-loop
          const tariffCode = await this.client.tariffCodeForProduct(code, 'electricity', region, 1);
          if (tariffCode) {
            candidates.push({
              name: label, productCode: code, tariffCode, volatility: label === 'Agile' ? 'variable' : 'stable',
            });
          }
        }
      }
    }

    const inputs: TariffCandidateInput[] = [];
    for (const c of candidates) {
      try {
        if (isTwoRegister(c.tariffCode)) {
          // eslint-disable-next-line no-await-in-loop
          const [dayRates, nightRates, standing] = await Promise.all([
            this.client.registerUnitRates('day', c.productCode, c.tariffCode, window),
            this.client.registerUnitRates('night', c.productCode, c.tariffCode, window),
            this.client.standingCharges(s.fuel, c.productCode, c.tariffCode, window),
          ]);
          if (!dayRates.length && !nightRates.length) {
            inputs.push({
              name: c.name, annual: null, volatility: c.volatility, reason: 'no published rates for your region',
            });
            continue;
          }
          const pence = consumptionCostPence(records, dayRates, nightRates, this.costOptions(true));
          const standingPence = standingChargePence(standing, [new Date()], this.vatInc());
          const days = daysSpanned(records);
          inputs.push({
            name: c.name, volatility: c.volatility, annual: (((pence + standingPence * days) / days) * 365) / 100,
          });
        } else {
          // eslint-disable-next-line no-await-in-loop
          const [rates, standing] = await Promise.all([
            this.client.standardUnitRates(s.fuel, c.productCode, c.tariffCode, window),
            this.client.standingCharges(s.fuel, c.productCode, c.tariffCode, window),
          ]);
          if (!rates.length) {
            inputs.push({
              name: c.name, annual: null, volatility: c.volatility, reason: 'no published rates for your region',
            });
            continue;
          }
          const standingPence = standingChargePence(standing, [new Date()], this.vatInc());
          inputs.push({
            name: c.name, volatility: c.volatility, annual: estimateAnnualCost(records, rates, standingPence, this.vatInc()),
          });
        }
      } catch (err) {
        this.error(`Tariff comparison failed for ${c.name}:`, err);
        inputs.push({
          name: c.name, annual: null, volatility: c.volatility, reason: 'could not be priced',
        });
      }
    }
    if (!inputs.some((i) => typeof i.annual === 'number')) return null;

    const comparison = rankTariffs(inputs, 'Current', { daysOfData: daysSpanned(records) });
    // Existing numeric Flow tokens cannot represent an unknown baseline. Do not
    // turn an unpriced current tariff into a fabricated £0 comparison.
    if (comparison.current === null) return null;
    const cheapestName = comparison.currentIsCheapest || !comparison.cheapestEstimateName
      ? 'Your current tariff (already cheapest)'
      : `${comparison.cheapestEstimateName} (estimated cheapest)`;
    return {
      // Token IDs preserved for Flow compatibility; VALUES are now honest.
      best_product: cheapestName,
      current_annual: Number(comparison.current.toFixed(2)),
      best_annual: Number((comparison.cheapestEstimateAnnual ?? comparison.current ?? 0).toFixed(2)),
      annual_saving: comparison.estimatedAnnualSaving,
      confidence: comparison.confidence,
      note: `${comparison.confidenceReason}. Estimate from your recent usage — not a guaranteed saving; review your own usage before switching.`,
    };
  }

  /** Milliseconds offset (local - UTC) for the Homey timezone at instant `date`. */
  private tzOffsetMs(date: Date): number {
    return tzOffset(date, this.homey.clock.getTimezone());
  }

  /** Build the UTC instant for a local wall-clock date/time in the Homey timezone. */
  private zonedTime(year: number, month1: number, day: number, hour = 0, minute = 0): Date {
    return tzZonedTime(year, month1, day, this.homey.clock.getTimezone(), hour, minute);
  }

  /** Local midnight `daysFromNow` days away (DST-safe). */
  protected localMidnight(daysFromNow: number): Date {
    return tzLocalMidnight(this.homey.clock.getTimezone(), daysFromNow);
  }

  /** Start of the current local month (DST-safe). */
  protected localMonthStart(): Date {
    return tzLocalMonthStart(this.homey.clock.getTimezone());
  }

  private localDateParts(date: Date = new Date()): { year: number; month: number; day: number; hour: number; minute: number } {
    return tzLocalDateParts(date, this.homey.clock.getTimezone());
  }

  private daysInLocalMonth(date: Date = new Date()): number {
    return tzDaysInLocalMonth(date, this.homey.clock.getTimezone());
  }

  private elapsedLocalMonthDays(date: Date = new Date()): number {
    return tzElapsedLocalMonthDays(date, this.homey.clock.getTimezone());
  }

  /** The half-hourly prices in effect across today (local), sampled from the
   *  schedule at each :00/:30 slot. Sampling (rather than filtering rows by
   *  `valid_from` within today) makes the stats correct for BOTH discrete rate
   *  rows (Agile — one row per slot, valid_from today) AND long-span rows (IOG
   *  day/night — a few rows covering many hours whose valid_from predates today).
   *  DST-safe: the local-day window is 46/48/50 slots as appropriate. */
  private pricesAcrossToday(): number[] {
    const start = this.localMidnight(0).getTime();
    const end = this.localMidnight(1).getTime();
    const inc = this.vatInc();
    const out: number[] = [];
    for (let t = start; t < end; t += 30 * 60_000) {
      const rate = rateAt(this.rates, new Date(t));
      if (rate) out.push(valueOf(rate, inc));
    }
    return out;
  }

  /** Compute today's price min/max/avg and the next half-hour price. */
  protected async refreshPriceStats(): Promise<void> {
    if (!this.hasCapability('octopus_price_avg_today')) return;
    const todays = this.pricesAcrossToday();
    if (todays.length) {
      const min = Math.min(...todays);
      const max = Math.max(...todays);
      const avg = todays.reduce((a, b) => a + b, 0) / todays.length;
      await this.setCapabilityValue('octopus_price_min_today', Number(min.toFixed(2))).catch(this.error);
      await this.setCapabilityValue('octopus_price_max_today', Number(max.toFixed(2))).catch(this.error);
      await this.setCapabilityValue('octopus_price_avg_today', Number(avg.toFixed(2))).catch(this.error);
    }
    if (this.hasCapability('octopus_price_next')) {
      const next = rateAt(this.rates, new Date(Date.now() + 30 * 60_000));
      if (next) {
        await this.setCapabilityValue('octopus_price_next', Number(valueOf(next, this.vatInc()).toFixed(2))).catch(this.error);
      }
    }
  }

  /** Capability for month-to-date cost (export overrides to earnings). */
  protected monthCostCapability(): string {
    return 'octopus_cost_month';
  }

  /** Capability for projected month cost (export overrides to earnings). */
  protected monthProjectedCapability(): string {
    return 'octopus_cost_projected';
  }

  /** Compute month-to-date and projected monthly cost (incl. standing charge). */
  protected async refreshMonthlyCost(generation?: number): Promise<boolean> {
    const monthCap = this.monthCostCapability();
    if (!this.hasCapability(monthCap)) return false;
    const s = this.store();
    if (!s.mpxn || !s.serial || !s.productCode || !s.tariffCode) return false;
    if (Date.now() - this.lastMonthlyRefresh < MONTHLY_COST_INTERVAL_MS) return false;

    const now = new Date();
    const monthStart = this.localMonthStart();
    const window = { period_from: monthStart.toISOString(), period_to: now.toISOString() };
    const twoRegister = this.isTwoRegisterTariff();
    const [records, dayRates, nightRates, standingHistory] = await Promise.all([
      this.client.consumption(s.fuel, s.mpxn, s.serial, { ...window, order_by: 'period' }),
      twoRegister
        ? this.client.registerUnitRates('day', s.productCode, s.tariffCode, window)
        : this.client.standardUnitRates(s.fuel, s.productCode, s.tariffCode, window),
      twoRegister
        ? this.client.registerUnitRates('night', s.productCode, s.tariffCode, window)
        : Promise.resolve([] as typeof this.rates),
      this.includeStandingChargeInCost()
        ? this.client.standingCharges(s.fuel, s.productCode, s.tariffCode, window)
        : Promise.resolve([] as typeof this.standingRates),
    ]);
    if (!records.length) return false;
    // A superseding refresh may have started during the fetch above; do not let
    // this stale generation overwrite a newer summary (BL-08 / S60 step 3).
    if (this.supersededDuringReporting(generation)) return false;

    // For IOG (and any single-register import meter whose public REST feed is
    // empty), price history from the authoritative live series instead of £0.
    const dayRatesForCost = this.costRatesForWindow(dayRates, twoRegister);

    let pence = consumptionCostPence(records, dayRatesForCost, nightRates, this.costOptions(twoRegister));
    if (this.includeStandingChargeInCost()) {
      const { year, month, day } = this.localDateParts(now);
      const noons: Date[] = [];
      for (let calendarDay = 1; calendarDay <= day; calendarDay++) {
        noons.push(this.zonedTime(year, month, calendarDay, 12));
      }
      pence += standingChargePence(standingHistory, noons, this.vatInc());
    }
    const cost = pence / 100;
    const roundedCost = Number(cost.toFixed(2));
    await this.setCapabilityValue(monthCap, roundedCost).catch(this.error);
    // Budget automation (BL-18a): fire a crossing-gated trigger on the SETTLED
    // month-to-date cost. Month cost resets at the month boundary, so a Flow
    // "monthly cost rises above [budget]" fires once per month naturally. Import
    // electricity only (earnings/export use a different capability).
    if (monthCap === 'octopus_cost_month' && typeof this.previousMonthCost === 'number'
      && roundedCost !== this.previousMonthCost) {
      this.fireAppTrigger('monthly_cost_above', { cost: roundedCost }, {
        deviceId: this.getData().id, cost: roundedCost, previous: this.previousMonthCost,
      });
    }
    if (monthCap === 'octopus_cost_month') this.previousMonthCost = roundedCost;

    const projectedCap = this.monthProjectedCapability();
    if (this.hasCapability(projectedCap)) {
      const elapsed = this.elapsedLocalMonthDays(now);
      const daysInMonth = this.daysInLocalMonth(now);
      const projected = (cost / elapsed) * daysInMonth;
      const roundedProjected = Number(projected.toFixed(2));
      await this.setCapabilityValue(projectedCap, roundedProjected).catch(this.error);
      // Early-warning trigger on the PROJECTED month cost (always an estimate).
      if (projectedCap === 'octopus_cost_projected' && typeof this.previousProjectedCost === 'number'
        && roundedProjected !== this.previousProjectedCost) {
        this.fireAppTrigger('projected_cost_above', { projected: roundedProjected }, {
          deviceId: this.getData().id, projected: roundedProjected, previous: this.previousProjectedCost,
        });
      }
      if (projectedCap === 'octopus_cost_projected') this.previousProjectedCost = roundedProjected;
    }

    await this.refreshDayBreakdown(records, dayRatesForCost, nightRates, standingHistory, generation);
    this.lastMonthlyRefresh = Date.now();
    return true;
  }

  /**
   * Compute a billing-period summary (import cost, standing charge, net, and a
   * clearly-labelled projection + confidence) for the import electricity meter,
   * and persist a masked, privacy-safe mirror for the settings surface. REST is
   * authoritative; the value is a pure recomputation (restart-safe), not an
   * accumulator. No new capabilities or Flow IDs; no version bump.
   */
  protected async refreshBillingSummary(generation?: number): Promise<void> {
    const s = this.store();
    if (s.fuel !== 'electricity' || s.isExport) return; // import electricity only
    if (!s.mpxn || !s.serial || !s.productCode || !s.tariffCode) return;
    if (Date.now() - this.lastBillingRefresh < 2 * 3600_000) return;

    const tz = this.homey.clock.getTimezone();
    const rawDay = Number(this.homey.settings.get('billing_day'));
    const billingDay = Number.isInteger(rawDay) && rawDay >= 1 && rawDay <= 31 ? rawDay : undefined;
    const now = new Date();
    const period = resolveBillingPeriod(now, tz, billingDay);
    const window = { period_from: period.start, period_to: now.toISOString() };
    const twoRegister = this.isTwoRegisterTariff();
    const [records, dayRates, nightRates, standing] = await Promise.all([
      this.client.consumption(s.fuel, s.mpxn, s.serial, { ...window, order_by: 'period' }),
      twoRegister
        ? this.client.registerUnitRates('day', s.productCode, s.tariffCode, window)
        : this.client.standardUnitRates(s.fuel, s.productCode, s.tariffCode, window),
      twoRegister
        ? this.client.registerUnitRates('night', s.productCode, s.tariffCode, window)
        : Promise.resolve([] as Rate[]),
      this.client.standingCharges(s.fuel, s.productCode, s.tariffCode, window),
    ]);
    // IOG parity: price history from the authoritative live series when the
    // public REST feed is empty, so the billing summary never shows £0 usage.
    const dayRatesForCost = this.costRatesForWindow(dayRates, twoRegister);
    // A superseding refresh may have started during the fetch above; do not let
    // this stale generation overwrite a newer summary (S60 step 3).
    if (this.supersededDuringReporting(generation)) return;
    if (!records.length) {
      this.energyDay = undefined;
      this.goHistory = undefined;
      this.recentDay = undefined;
      // No settled data for the current period yet — persist a current-period
      // placeholder so the settings surface never shows the previous period.
      this.lastBillingRefresh = Date.now();
      this.persistBillingSummary(computeBillingSummary({
        period,
        settledThrough: period.start,
        now: now.toISOString(),
        timeZone: tz,
        incVat: this.vatInc(),
        import: {
          records: [], dayRates: dayRatesForCost, nightRates, twoRegister, standing, isNight: (iso: string) => this.isNightTime(iso),
        },
      }));
      return;
    }

    const settledThrough = contiguousSettledThrough(records) ?? records[0].interval_end;
    const exportInput = await this.exportBillingInput(window);
    // Re-check after the export fetch (another network round-trip) before persist.
    if (this.supersededDuringReporting(generation)) return;
    // Price individual UK days independently. Missing standing coverage earlier
    // in the billing period must not hide a verified, energy-only Go night.
    const reportInput = {
      records,
      rates: dayRates,
      standing,
      incVat: this.vatInc(),
      nightRates,
      isNight: twoRegister ? (iso: string) => this.isNightTime(iso, 'Europe/London') : undefined,
    };
    const agreements = this.importAgreements || [];
    this.goHistory = {
      tariff: s.tariffCode,
      report: goCosts(now, period.start, reportInput, s.productCode, s.tariffCode, agreements),
    };
    const yesterday = ukDay(now, -1);
    this.recentDay = undefined;
    if (yesterday.start >= Date.parse(period.start) && covers(agreements, s.tariffCode, yesterday.start, yesterday.end)) {
      const intervals: HalfHour[] = [];
      priceDay(yesterday, reportInput, intervals);
      this.recentDay = {
        date: yesterday.date, tariff: s.tariffCode, incVat: reportInput.incVat, intervals, observed: now.getTime(),
      };
    }
    this.energyDay = {
      tariff: s.tariffCode,
      exportTariff: exportInput?.tariff,
      exportPoint: exportInput?.point,
      value: latestEnergyDay(now, period.start, reportInput,
        exportInput && { ...exportInput, standing: null, incVat: this.vatInc() },
        (agreements.length || /^GO(?:-|$)/i.test(s.productCode))
          ? (start, end) => covers(agreements, s.tariffCode!, start, end) : undefined),
    };
    const summary = computeBillingSummary({
      period,
      settledThrough,
      now: now.toISOString(),
      timeZone: tz,
      incVat: this.vatInc(),
      import: {
        records,
        dayRates: dayRatesForCost,
        nightRates,
        twoRegister,
        standing,
        isNight: (iso: string) => this.isNightTime(iso),
      },
      export: exportInput?.records.length ? exportInput : undefined,
    });
    this.lastBillingRefresh = Date.now();
    this.persistBillingSummary(summary);
  }

  /**
   * Load the account's export meter consumption + export rates for the same
   * window, so net position can deduct export value. Returns undefined when the
   * account has no export meter with an export tariff (the common case), leaving
   * export value as unavailable rather than £0.
   */
  private async exportBillingInput(
    window: { period_from: string; period_to: string },
  ): Promise<{ records: ConsumptionRecord[]; rates: Rate[]; tariff: string; point: string } | undefined> {
    const s = this.store();
    const { client } = this;
    const meters = await client.discoverMeters(s.accountNumber);
    this.assertCurrentClient(client);
    const matches = meters.filter((m) => m.isExport && m.fuel === 'electricity' && m.serial
      && m.serial === s.serial && m.mpxn && m.mpxn !== s.mpxn);
    const exp = matches.length === 1 ? matches[0] : undefined;
    if (!exp || !exp.productCode || !exp.tariffCode) return undefined;
    const [records, rates] = await Promise.all([
      this.client.consumption('electricity', exp.mpxn, exp.serial, { ...window, order_by: 'period' }),
      this.client.standardUnitRates('electricity', exp.productCode, exp.tariffCode, window),
    ]);
    this.assertCurrentClient(client);
    return {
      records, rates, tariff: exp.tariffCode, point: exp.mpxn,
    };
  }

  /** Persist a masked, identifier-safe billing summary for the settings page. */
  private persistBillingSummary(summary: unknown): void {
    try {
      const key = 'billing_summary_v1';
      const all = (this.homey.settings.get(key) || {}) as Record<string, unknown>;
      all[this.maskAccount(this.store().accountNumber)] = { ...(summary as object), updatedAt: new Date().toISOString() };
      const entries = Object.entries(all);
      if (entries.length > 10) {
        for (const [id] of entries.slice(0, entries.length - 10)) delete all[id];
      }
      this.homey.settings.set(key, all);
    } catch (err) {
      this.error('Could not persist billing summary:', err);
    }
  }

  private maskAccount(accountNumber: string): string {
    return maskAccountId(accountNumber);
  }

  /** True when the local hour of an instant is in the typical peak window (16:00–19:00). */
  protected isPeakHour(iso: string): boolean {
    const tz = this.homey.clock.getTimezone();
    const parts: Record<string, string> = {};
    for (const p of new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hour: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(iso))) parts[p.type] = p.value;
    const h = Number(parts.hour);
    return h >= 16 && h < 19;
  }

  /** Calendar-yesterday cost and today's peak/off-peak split (from month data). */
  protected async refreshDayBreakdown(
    records: ConsumptionRecord[], dayRates: Rate[], nightRates: Rate[], standingHistory: Rate[] = [],
    generation?: number,
  ): Promise<void> {
    if (this.supersededDuringReporting(generation)) return;
    const opts = this.costOptions(this.isTwoRegisterTariff());

    if (this.hasCapability('octopus_cost_yesterday')) {
      const yStart = this.localMidnight(-1).getTime();
      const yEnd = this.localMidnight(0).getTime();
      let pence = windowCostPence(records, yStart, yEnd, dayRates, nightRates, opts);
      if (this.includeStandingChargeInCost()) {
        pence += standingChargePence(standingHistory, [new Date(yStart + 12 * 3600_000)], this.vatInc());
      }
      await this.setCapabilityValue('octopus_cost_yesterday', Number((pence / 100).toFixed(2))).catch(this.error);
    }

    if (this.hasCapability('octopus_cost_peak_today')) {
      const tStart = this.localMidnight(0).getTime();
      const { peak, off } = peakOffPeakCostPence(
        records, tStart, dayRates, nightRates, opts, (iso) => this.isPeakHour(iso),
      );
      await this.setCapabilityValue('octopus_cost_peak_today', Number((peak / 100).toFixed(2))).catch(this.error);
      if (this.hasCapability('octopus_cost_offpeak_today')) {
        await this.setCapabilityValue('octopus_cost_offpeak_today', Number((off / 100).toFixed(2))).catch(this.error);
      }
    }
  }

  /** Build the pure-cost options (VAT, register, tz-bound predicates) the
   *  reporting helpers price against. Keeps the tz/settings coupling on the
   *  device while the money maths lives in lib/reporting/cost.ts. */
  private costOptions(twoRegister: boolean): CostOptions {
    return {
      incVat: this.vatInc(),
      twoRegister,
      isNight: (iso) => this.isNightTime(iso),
      toEnergy: (value) => this.toEnergyUnit(value),
    };
  }

  protected async refreshStandingCharge(): Promise<void> {
    if (!this.hasCapability('octopus_standing_charge')) return;
    const s = this.store();
    if (!s.productCode || !s.tariffCode) return;
    if (this.standingRates.length && Date.now() - this.lastStandingRefresh < 6 * 3600_000) return;
    const { client } = this;
    const charges = await client.standingCharges(s.fuel, s.productCode, s.tariffCode);
    this.assertCurrentClient(client);
    this.standingRates = charges;
    const current = rateAt(charges);
    if (!current || !Number.isFinite(valueOf(current, this.vatInc()))) {
      throw new CostCoverageError('Current standing-charge coverage is unavailable.');
    }
    this.lastStandingRefresh = Date.now();
    if (current) {
      const value = Number(valueOf(current, this.vatInc()).toFixed(4));
      await this.setCapabilityValue('octopus_standing_charge', value).catch(this.error);
      this.assertCurrentClient(client);
      if (this.previousStanding !== null && value !== this.previousStanding) {
        this.fireAppTrigger('standing_charge_changed', { charge: value }, { deviceId: this.getData().id });
      }
      this.previousStanding = value;
    }
  }

  protected async refreshBalance(): Promise<void> {
    const { client } = this;
    const { apiKey, accountNumber } = this.store();
    if (!apiKey || !accountNumber) return;
    const app = this.homey.app as Homey.App & { getCachedBalance?(a: string, b: string): Promise<number> };
    const raw = app.getCachedBalance
      ? await app.getCachedBalance(apiKey, accountNumber)
      : await this.kraken.getBalance(accountNumber);
    this.assertCurrentClient(client);
    const balance = Number(raw.toFixed(2));
    await this.setCapabilityValue('measure_octopus_balance', balance).catch(this.error);
    this.assertCurrentClient(client);
    const prev = this.currentBalance;
    this.currentBalance = balance;
    const { date } = ukDay(new Date(), 0);
    this.balanceHistory = [{ date, balance }, ...(this.balanceHistory || []).filter((r) => r.date !== date)].slice(0, 14);
    if (prev !== null && balance !== prev) {
      const state = { deviceId: this.getData().id, balance, previous: prev };
      this.fireAppTrigger('balance_changed', { balance }, state);
      this.fireAppTrigger('balance_below', { balance }, state);
      const threshold = Number(this.homey.settings.get('low_balance_threshold') ?? 0);
      if (prev >= threshold && balance < threshold && this.notifyEnabled('notify_low_balance', false)) {
        await this.notify(this.homey.__('notification.balance_low').replace('{amount}', balance.toFixed(2)));
      }
    }
  }

  /** The last known account balance (£), or null if not yet fetched. */
  getBalance(): number | null {
    return this.currentBalance;
  }

  /** Fetch the Octoplus loyalty points balance (best-effort). */
  protected async refreshPoints(): Promise<void> {
    if (!this.hasCapability('octopus_points')) return;
    const { accountNumber } = this.store();
    if (!accountNumber) return;
    const now = Date.now();
    // Once points are known to be unavailable for this account, back off for a
    // full day so an unenrolled/ineligible account is not polled every cycle.
    if (now < this.pointsUnsupportedUntil) return;
    if (now - this.lastPointsRefresh < 60 * 60_000) return;
    // Advance the cooldown up-front so a transient failure backs off to at most
    // once an hour instead of re-attempting (and re-logging) on every refresh.
    this.lastPointsRefresh = now;
    const points = await this.kraken.getOctoplusPoints(accountNumber);
    if (points === null) {
      this.pointsUnsupportedUntil = now + 24 * 60 * 60_000;
      if (!this.pointsUnsupportedLogged) {
        this.pointsUnsupportedLogged = true;
        this.log('Octoplus points are unavailable for this account; pausing points refresh for 24h.');
      }
      return;
    }
    this.pointsUnsupportedLogged = false;
    await this.setCapabilityValue('octopus_points', points).catch(this.error);
  }

  /** Fire an app-level Flow trigger (device matching handled by app.ts). */
  protected fireAppTrigger(id: string, tokens: Record<string, unknown>, state: Record<string, unknown>): void {
    try {
      this.homey.flow.getTriggerCard(id)
        .trigger(tokens, state)
        .catch((err) => this.error(`Trigger ${id} failed:`, err));
    } catch (err) {
      // Card not defined — ignore.
    }
  }

  // --- Scheduling ----------------------------------------------------------

  /** Whether the tariff can change at a half-hour boundary. */
  protected isDynamicTariff(): boolean {
    const code = `${this.store().productCode ?? ''}`.toUpperCase();
    return /AGILE|FLUX|INTELLI|COSY|AIRA|SNUG/.test(code)
      || /(^|-)IOG(-|$)/.test(code)
      || /(^|-)GO(-|$)/.test(code);
  }

  /** Build the refresh-timer scheduler. Config is read fresh on each start()
   *  so a tariff or poll-interval change takes effect on the next start. */
  private buildScheduler(): DeviceScheduler {
    return new DeviceScheduler({
      host: this.homey,
      refresh: () => this.refresh(),
      config: () => ({
        isDynamic: this.isDynamicTariff(),
        isAgile: /AGILE/i.test(this.store().productCode ?? ''),
        pollIntervalMinutes: Number(this.settings().poll_interval) || 30,
      }),
      nextLocalTime: (hhmm) => this.nextLocalTime(hhmm),
      onError: (message, err) => this.error(message, err),
    });
  }

  private scheduleRefresh(): void {
    if (!this.scheduler) this.scheduler = this.buildScheduler();
    this.scheduler.start();
  }

  private stopTimers(): void {
    this.scheduler?.stop();
  }

  // --- Lifecycle -----------------------------------------------------------

  async onSettings({ changedKeys }: { changedKeys: string[] }): Promise<void> {
    if (changedKeys.includes('poll_interval')) {
      this.homey.setTimeout(() => this.scheduleRefresh(), 100);
    }
    if (changedKeys.some((k) => [
      'vat', 'cheap_threshold', 'expensive_threshold', 'smart_charge_hours',
      'smart_charge_by', 'smart_charge_max_price', 'night_start', 'night_end',
      'carbon_region', 'gas_units', 'gas_cv', 'iog_night_rate',
    ].includes(k))) {
      this.homey.setTimeout(() => this.refresh().catch((err) => this.error(err)), 200);
    }
  }

  // Homey accepts asynchronous lifecycle hooks; its onDeleted type is void.
  // eslint-disable-next-line @typescript-eslint/no-misused-promises
  async onDeleted(): Promise<void> {
    this.chargingController?.stop();
    this.stopTimers();
  }

  async onUninit(): Promise<void> {
    this.chargingController?.stop();
    this.stopTimers();
  }
}
