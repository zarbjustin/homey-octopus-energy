'use strict';

import type { RewardEntry } from './octoplus';
import { AccountPoller } from './AccountPoller';
import { isBudgetError } from './KrakenBudget';
import { opaqueKey, opaqueKeyMigrating } from './diagnosticsKey';
import { redactSecrets } from './redact';
import { reconcileSessions, SessionLedger, SessionEmission } from './sessionLifecycle';

const SESSION_CARDS = {
  happy_hour: {
    announced: 'happy_hour_announced',
    starting_soon: 'happy_hour_starting_soon',
    started: 'happy_hour_started',
    ended: 'happy_hour_ended',
  },
  saving_session: {
    announced: 'saving_session_announced',
    starting_soon: 'saving_session_starting_soon',
    started: 'saving_session_started',
    ended: 'saving_session_ended',
  },
  free_electricity: {
    announced: 'free_electricity_announced',
    starting_soon: 'free_electricity_starting_soon',
    started: 'free_electricity_started',
    ended: 'free_electricity_ended',
  },
};

interface PollerState extends SessionLedger {
  happy?: SessionLedger;
  eligibilityChecked?: boolean;
  feKnown?: string[];
  feStartingSoon?: string[];
  feStarted?: string[];
  feEnded?: string[];
  feRecords?: SessionLedger['records'];
  feActiveUntil?: number;
}

interface PollDiagnostics {
  lastAttempt: string;
  lastSuccess?: string;
  lastError?: string;
  sessionCount?: number;
  freeElectricityCount?: number;
  freeElectricityLastError?: string;
  saving?: ReturnType<typeof reconcileSessions>['counts'];
  freeElectricity?: ReturnType<typeof reconcileSessions>['counts'];
  happyHour?: ReturnType<typeof reconcileSessions>['counts'];
  triggerAttempts?: number;
  history?: { at: string; summary: string }[];
}

function describe(result: ReturnType<typeof reconcileSessions>): string {
  const { counts, emissions } = result;
  const kinds = [...new Set(emissions.map((event) => event.kind))];
  const reasons = [
    counts.expired && 'expired',
    counts.suppressed && 'invalid or quiet seed',
    counts.overflow && 'ledger full',
    counts.unjoined && 'not joined',
    counts.seeded && 'already active on discovery',
  ].filter(Boolean);
  if (kinds.length) reasons.push(`attempted ${kinds.join(', ')}`);
  if (!reasons.length) reasons.push(counts.returned ? 'already seen or not due' : 'none found');
  return reasons.join(' · ');
}

interface FeedSnapshot {
  confirmed: boolean;
  observedAt: string;
  events: ReturnType<typeof reconcileSessions>['visible'];
  failed: boolean;
}

/** Account-scoped, persisted at-most-once lifecycle attempts; no historical replay. */
export class SavingSessionsPoller extends AccountPoller {

  private readonly calendar = new Map<string, { saving: FeedSnapshot; free?: FeedSnapshot; happy?: FeedSnapshot; tokens: number | null; history: RewardEntry[] }>();

  invalidate(account: string) {
    this.calendar.delete(account);
  }

  getCalendar(account: string, now = Date.now()) {
    const entry = this.calendar.get(account);
    const view = (source?: FeedSnapshot) => (source ? {
      observedAt: source.observedAt,
      confirmed: source.confirmed,
      stale: source.failed || now < Date.parse(source.observedAt) || now - Date.parse(source.observedAt) > this.intervalMs * 1.5,
      events: source.events.filter((e) => e.end > now).map((e) => ({ ...e })),
    } : null);
    return {
      history: (entry?.history || []).map((row) => ({ ...row })),
      saving: view(entry?.saving),
      free: view(entry?.free),
      happy: view(entry?.happy),
      tokens: entry?.tokens ?? null,
    };
  }

  // The legacy app card has no meter picker. Never let another account
  // authorise a load. Reject unknowns in both directions of an inverted card.
  active(kind: string, selected?: string): boolean {
    const accounts = this.accounts();
    const account = selected ?? (accounts.length === 1 ? accounts[0].accountNumber : undefined);
    if (!account || !accounts.some((a) => a.accountNumber === account)) throw new Error('Choose one Octopus meter.');
    if (kind !== 'saving' && kind !== 'free' && kind !== 'happy') throw new Error('Unknown event type.');
    const now = Date.now();
    const feed = this.getCalendar(account, now)[kind];
    if (!feed || feed.stale || !feed.confirmed) throw new Error('Current Octoplus participation is unavailable.');
    return feed.events.some((e) => e.joined === true && e.start <= now && now < e.end);
  }

  protected readonly intervalMs = 15 * 60_000;

  protected async poll(): Promise<void> {
    for (const creds of this.accounts()) {
      // Keep writes ordered; failed persistence cannot emit or block siblings.
      try {
        // eslint-disable-next-line no-await-in-loop
        await this.pollAccount(creds);
      } catch (err) {
        this.invalidate(creds.accountNumber);
        this.app.error('Session persistence failed; lifecycle attempts suppressed:',
          redactSecrets(err, [creds.apiKey, creds.accountNumber]));
      }
    }
  }

  private async pollAccount(creds: { apiKey: string; accountNumber: string }): Promise<void> {
    // A previous account may have been waiting while this key was replaced.
    const configured = () => this.accounts().some((c) => c.accountNumber === creds.accountNumber
      && c.apiKey === creds.apiKey);
    if (!configured()) return;
    const client = this.kraken(creds);
    const app = this.app as typeof this.app & {
      isCurrentKrakenClient(account: string, candidate: typeof client): boolean;
    };
    const current = () => app.isCurrentKrakenClient(creds.accountNumber, client) && configured();
    const attemptedAt = new Date().toISOString();
    let sessions;
    try {
      sessions = await client.getSavingSessions(creds.accountNumber);
    } catch (err) {
      if (!current()) return;
      const entry = this.calendar.get(creds.accountNumber);
      if (entry) entry.saving.failed = true;
      if (entry?.free) entry.free.failed = true;
      if (entry?.happy) entry.happy.failed = true;
      const previous = this.diagnosticFor(creds.accountNumber);
      const message = isBudgetError(err) ? undefined
        : redactSecrets(err, [creds.apiKey, creds.accountNumber]);
      if (message && previous?.lastError !== message) this.app.error('Saving Sessions poll failed:', message);
      this.updateDiagnostics(creds.accountNumber, { ...previous, lastAttempt: attemptedAt, lastError: message },
        message ? 'Saving check failed' : 'Saving check deferred');
      return;
    }
    if (!current()) return;
    let sessionsFree;
    let freeElectricityLastError: string | undefined;
    try {
      sessionsFree = await client.getFreeElectricitySessions(creds.accountNumber);
    } catch (err) {
      if (!current()) return;
      freeElectricityLastError = redactSecrets(err, [creds.apiKey, creds.accountNumber]);
    }
    if (!current()) return;
    const stored = this.app.homey.settings.get('saving_sessions_state_v2');
    const validRoot = stored && typeof stored === 'object' && !Array.isArray(stored);
    const allState = (validRoot ? structuredClone(stored) : {}) as Record<string, PollerState>;
    const key = opaqueKeyMigrating(this.app.homey, allState as Record<string, unknown>, creds.accountNumber);
    const state = allState[key];
    const corrupt = (!!stored && !validRoot) || (state !== undefined && (state === null
      || typeof state !== 'object' || Array.isArray(state) || !Array.isArray(state.known)
      || !Array.isArray(state.started) || !Array.isArray(state.ended)));
    // Older ledgers treated all Power Ups as joined and classified Happy Hours
    // as Power Downs. Preserve deduplication, discard assumed active evidence.
    if (state && !state.eligibilityChecked) {
      for (const records of [state.records, state.feRecords]) {
        if (Array.isArray(records)) {
          for (const r of records) if (r && typeof r === 'object') r.activeObserved = false;
        }
      }
    }
    const saving = reconcileSessions(sessions, state, Date.now(), corrupt);
    let free: ReturnType<typeof reconcileSessions> | undefined;
    const happy = sessionsFree && reconcileSessions(
      sessionsFree.filter((s) => s.eventType === 'WEEKEND_HAPPY_HOUR'), state?.happy, Date.now(), corrupt,
    );
    if (sessionsFree) {
      free = reconcileSessions(sessionsFree.filter((s) => s.eventType !== 'WEEKEND_HAPPY_HOUR'), state ? {
        records: state.feRecords,
        known: state.feKnown,
        started: state.feStarted,
        ended: state.feEnded,
        startingSoon: state.feStartingSoon,
      } : undefined, Date.now(), corrupt);
    }
    const at = new Date().toISOString();
    allState[key] = {
      ...state,
      ...saving.ledger,
      eligibilityChecked: true,
      ...(happy ? { happy: happy.ledger } : {}),
      ...(free ? {
        feRecords: free.ledger.records,
        feKnown: free.ledger.known,
        feStartingSoon: free.ledger.startingSoon,
        feStarted: free.ledger.started,
        feEnded: free.ledger.ended,
        feActiveUntil: free.activeUntil,
      } : {}),
    };
    // Persist before dispatch: a failed write emits nothing; a failed Flow is never retried.
    this.app.homey.settings.set('saving_sessions_state_v2', allState);
    const previous = this.calendar.get(creds.accountNumber);
    const meta = client.getOctoplusMeta?.(creds.accountNumber);
    const snapshot = (result: typeof saving): FeedSnapshot => ({
      observedAt: meta?.observedAt ?? at,
      events: result.visible,
      failed: false,
      confirmed: (meta?.confirmed ?? result.visible.every((e) => e.joined !== null))
        && !result.counts.overflow && !result.counts.suppressed,
    });
    this.calendar.set(creds.accountNumber, {
      saving: snapshot(saving),
      tokens: meta?.tokens ?? null,
      history: meta?.history ?? [],
      free: free ? snapshot(free) : previous?.free && { ...previous.free, failed: true },
      happy: happy ? snapshot(happy) : previous?.happy && { ...previous.happy, failed: true },
    });
    const host = this.app as typeof this.app & { onOctoplusRefresh?(account: string): void };
    try {
      host.onOctoplusRefresh?.(creds.accountNumber);
    } catch {
      this.app.error('Unable to notify programme observers.');
    }
    const dispatch = (prefix: keyof typeof SESSION_CARDS, result?: typeof saving) => {
      if (!result) return 0;
      const { confirmed } = snapshot(result);
      const attempts = result.emissions.filter((e) => e.kind === 'announced' || confirmed);
      for (const event of attempts) this.emitSession(prefix, event);
      return attempts.length;
    };
    const triggerAttempts = dispatch('saving_session', saving) + dispatch('happy_hour', happy)
      + dispatch('free_electricity', free);
    this.updateDiagnostics(creds.accountNumber, {
      lastAttempt: attemptedAt,
      lastSuccess: at,
      sessionCount: sessions.length,
      freeElectricityCount: free?.counts.returned,
      freeElectricityLastError,
      saving: saving.counts,
      freeElectricity: free?.counts,
      happyHour: happy?.counts,
      triggerAttempts,
    }, `Saving · ${describe(saving)}. Power Up · ${free ? describe(free) : 'check failed'}. Happy Hour · ${happy ? describe(happy) : 'check failed'}`);
  }

  private emitSession(prefix: keyof typeof SESSION_CARDS, event: SessionEmission): void {
    const r = event.session;
    const tokens: Record<string, string | number> = {};
    if (event.kind === 'announced' || event.kind === 'starting_soon') {
      tokens.start = this.fmt(new Date(r.start).toISOString());
    }
    if (event.kind !== 'ended') {
      tokens.end = this.fmt(new Date(r.end).toISOString());
      if (prefix === 'saving_session' && r.reward !== null) tokens.reward = r.reward;
    }
    this.fire(SESSION_CARDS[prefix][event.kind], tokens,
      event.minutesUntil === undefined ? undefined : { minutesUntil: event.minutesUntil });
    if (event.kind === 'started') {
      const setting = prefix === 'saving_session' ? 'notify_saving_sessions' : 'notify_free_electricity';
      const enabled = this.app.homey.settings.get(setting);
      if (enabled === undefined || enabled === null || enabled) {
        this.app.homey.notifications.createNotification({
          excerpt: this.app.homey.__(`notification.${prefix}_started`),
        }).catch(() => this.app.error('Session notification attempt failed'));
      }
    }
  }

  private diagnostics(): Record<string, PollDiagnostics> {
    return structuredClone(this.app.homey.settings.get('saving_sessions_diagnostics_v1') || {});
  }

  private diagnosticFor(accountNumber: string): PollDiagnostics | undefined {
    const all = this.diagnostics();
    return all[opaqueKey(this.app.homey, accountNumber)] ?? all[accountNumber];
  }

  private updateDiagnostics(accountNumber: string, value: PollDiagnostics, summary: string): void {
    const all = this.diagnostics();
    const key = opaqueKeyMigrating(this.app.homey, all as Record<string, unknown>, accountNumber);
    const history = all[key]?.history;
    const recent = Array.isArray(history) ? history.slice(0, 6) : [];
    // Repeated quiet polls should not evict the last meaningful attempt.
    if (!value.triggerAttempts && recent[0]?.summary === summary) recent.shift();
    const at = new Date().toISOString();
    all[key] = { ...value, history: [{ at, summary }, ...recent.slice(0, 5)] };
    this.app.homey.settings.set('saving_sessions_diagnostics_v1', all);
  }
}
