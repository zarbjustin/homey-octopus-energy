import type { SavingSession } from './KrakenClient';

type Id = string | number;
interface EventRow {
  id?: Id;
  eventId?: Id;
  startAt?: string;
  endAt?: string;
  eventType?: string;
  rewardPerKwhInOctoPoints?: number | string | null;
  tokenCost?: number;
  rewardGivenInOctoPoints?: number | null;
  targetRegion?: Array<{ regionId?: Id }>;
}

export interface SessionResponse {
  events?: EventRow[];
  account?: {
    signedUpMeterPoint?: { regionId?: Id } | null;
    joinedEvents?: EventRow[];
    tokenBalance?: number;
  };
}

function identity(value: unknown) {
  if ((typeof value !== 'string' && !Number.isSafeInteger(value)) || !String(value).trim() || String(value).length > 256) {
    throw new Error('Invalid Octoplus event ID.');
  }
  return String(value);
}

export interface RewardEntry {
  type: string; start: number; end: number; points: number | null;
}

export function normaliseOctoplus(raw?: SessionResponse, now = Date.now()) {
  if (!Array.isArray(raw?.events)) throw new Error('Missing Octoplus event list.');
  const { account } = raw;
  const region = account?.signedUpMeterPoint?.regionId;
  const bookings = account?.joinedEvents;
  if (bookings != null && !Array.isArray(bookings)) throw new Error('Invalid Octoplus bookings.');
  const joined = new Map<string, EventRow>();
  for (const row of bookings || []) {
    const id = identity(row?.eventId);
    if (joined.has(id)) throw new Error('Conflicting Octoplus bookings.');
    joined.set(id, row);
  }
  const seen = new Set<string>();
  const sessions: SavingSession[] = [];
  function append(id: string, event: EventRow, booking?: EventRow) {
    const { startAt, endAt, eventType } = event;
    if (eventType !== 'TURN_DOWN' && eventType !== 'TURN_UP' && eventType !== 'WEEKEND_HAPPY_HOUR') return;
    if (typeof startAt !== 'string' || typeof endAt !== 'string' || !(Date.parse(startAt) < Date.parse(endAt))
      || ![startAt, endAt].every((v) => /(?:Z|[+-]\d\d:\d\d)$/.test(v))) throw new Error('Invalid Octoplus window.');
    if (booking && ((booking.eventType != null && booking.eventType !== eventType)
      || (booking.startAt != null && Date.parse(booking.startAt) !== Date.parse(startAt))
      || (booking.endAt != null && Date.parse(booking.endAt) !== Date.parse(endAt)))) {
      throw new Error('Octoplus booking and offer disagree.');
    }
    const reward = event.rewardPerKwhInOctoPoints;
    const rewardPerKwh = (typeof reward === 'number' || (typeof reward === 'string' && reward.trim()))
      && Number.isFinite(Number(reward)) && Number(reward) >= 0 ? Number(reward) : null;
    sessions.push({
      id,
      startAt,
      endAt,
      eventType,
      rewardPerKwh,
      joined: Array.isArray(bookings) ? !!booking : undefined,
      ...(Number.isSafeInteger(event.tokenCost) && event.tokenCost! >= 0 ? { tokenCost: event.tokenCost } : {}),
    });
  }
  for (const event of raw.events) {
    const id = identity(event?.id);
    if (seen.has(id)) throw new Error('Duplicate Octoplus offer.');
    seen.add(id);
    const regions = event.targetRegion ?? [];
    if (!Array.isArray(regions)) throw new Error('Invalid Octoplus region.');
    if (regions.length && (region == null || !regions.some((r) => r?.regionId != null && String(r.regionId) === String(region)))) continue;
    append(id, event, joined.get(id));
  }
  // A booked Happy Hour can disappear from available offers. Never revive
  // withdrawn ordinary offers from booking history.
  for (const [id, booking] of joined) {
    if (!seen.has(id) && booking.eventType === 'WEEKEND_HAPPY_HOUR') append(id, booking, booking);
  }
  // Show only the supplier's reported award. A rate per kWh or a booking
  // cannot establish the amount credited. No account or event IDs leave here.
  const history: RewardEntry[] = [];
  for (const row of joined.values()) {
    const {
      eventType, startAt, endAt, rewardGivenInOctoPoints: points,
    } = row;
    if (!eventType || !['TURN_UP', 'TURN_DOWN', 'WEEKEND_HAPPY_HOUR'].includes(eventType)
      || !startAt || !endAt || ![startAt, endAt].every((v) => /(?:Z|[+-]\d\d:\d\d)$/.test(v))) continue;
    const start = Date.parse(startAt);
    const end = Date.parse(endAt);
    if (start < end && end <= now && end >= now - 30 * 86400000) {
      history.push({
        type: eventType, start, end, points: typeof points === 'number' && Number.isFinite(points) && points >= 0 ? points : null,
      });
    }
  }
  const balance = account?.tokenBalance;
  return {
    sessions,
    history: history.sort((a, b) => b.end - a.end).slice(0, 10),
    tokens: Number.isSafeInteger(balance) && balance! >= 0 ? balance! : null,
    confirmed: Array.isArray(bookings),
  };
}
