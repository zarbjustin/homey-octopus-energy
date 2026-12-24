import { Rate, valueOf } from '../rates';
import { nextLocalDeadline } from '../timezone';
import { CarbonForecastPoint } from './costCarbon';

const SLOT = 1800000;
type Interval = { start: number; end: number; value: number };
const round = (value: number) => Number(value.toFixed(4));
const iso = (value: number) => new Date(value).toISOString();

function periods(rates: Rate[], incVat: boolean): Interval[] {
  return rates.map((r) => ({
    start: Date.parse(r.valid_from),
    end: r.valid_to === null ? Infinity : Date.parse(r.valid_to),
    value: valueOf(r, incVat),
  })).sort((a, b) => a.start - b.start);
}

/** Integrate a constant load over the exact elapsed time, including partial first/last periods. */
function average(rows: Interval[], start: number, end: number): number | null {
  let cursor = start;
  let sum = 0;
  for (const row of rows) {
    if (!(row.start < row.end)) return null;
    if (row.start >= end || row.end <= start) continue;
    if (Math.max(start, row.start) !== cursor || !Number.isFinite(row.value)) return null;
    const until = Math.min(end, row.end);
    sum += row.value * (until - cursor);
    cursor = until;
  }
  return cursor === end && Number.isFinite(sum) ? sum / (end - start) : null;
}

export interface LoadRequest {
  now: number; zone: string; by: string; duration: number; energy: number;
  rates: Rate[]; incVat: boolean; carbon?: CarbonForecastPoint[];
}

export function finishTime(by: string, zone: string, now: number): number {
  // A concrete UTC finish stays fixed when the dashboard refreshes.
  if (typeof by === 'string' && by.endsWith('Z')) {
    const instant = Date.parse(by);
    if (!Number.isFinite(instant) || new Date(instant).toISOString() !== by) {
      throw new Error('Use HH:MM or an exact UTC timestamp including milliseconds.');
    }
    return instant;
  }
  return nextLocalDeadline(by, zone, now);
}

export function compareLoad(request: LoadRequest) {
  const {
    now, zone, by, duration, energy, rates, incVat, carbon,
  } = request;
  if (!Number.isFinite(now) || !Number.isFinite(duration) || !Number.isInteger(duration * 2) || duration < 0.5 || duration > 12
    || !Number.isFinite(energy) || energy <= 0 || energy > 500) throw new Error('Check duration and energy.');
  const deadline = finishTime(by, zone, now);
  const length = duration * 3600000;
  if (deadline - now > 25 * 3600000 || now + length > deadline) {
    throw new Error('No complete run before the next finish time.');
  }
  const rows = periods(rates, incVat);
  if (average(rows, now, deadline) === null) throw new Error('Incomplete or overlapping prices before the deadline.');
  const forecast = (carbon || []).map((c) => ({
    start: Date.parse(c.from), end: Date.parse(c.to), value: c.intensity,
  })).sort((a, b) => a.start - b.start);
  const window = (start: number) => {
    const end = start + length;
    const price = average(rows, start, end);
    if (price === null) throw new Error('Price unavailable.');
    const intensity = average(forecast, start, end);
    return {
      start: iso(start),
      end: iso(end),
      price: round(price),
      cost: round(price * energy),
      grams: intensity === null ? null : round(intensity * energy),
    };
  };
  const slots: Array<{ start: string; price: number }> = [];
  for (let at = Math.ceil(now / SLOT) * SLOT; at + SLOT <= deadline; at += SLOT) {
    const price = average(rows, at, at + SLOT);
    if (price === null) throw new Error('Missing future half-hour.');
    slots.push({ start: iso(at), price });
  }
  const immediate = window(now);
  let later: ReturnType<typeof window> | null = null;
  let after: ReturnType<typeof window> | null = null;
  for (let at = (Math.floor(now / SLOT) + 1) * SLOT; at + length <= deadline; at += SLOT) {
    const candidate = window(at);
    if (at >= now + length && (!after || candidate.cost < after.cost)) after = candidate;
    if (!later || candidate.cost < later.cost) later = candidate;
  }
  const best = later && later.cost < immediate.cost ? later : immediate;
  const carbonDifference = immediate.grams !== null && best.grams !== null ? round(immediate.grams - best.grams) : null;
  return {
    immediate,
    slots,
    count: duration * 2,
    later,
    after,
    best,
    deadline: iso(deadline),
    incVat,
    energy,
    zone,
    wait: best !== immediate,
    saving: round(immediate.cost - best.cost),
    carbonDifference,
  };
}

/** Same flexible load, with enough on-site surplus for the immediate run.
 * Using it directly has zero grid cash cost. Selling now funds a later purchase.
 * Storage, when requested, covers only the delivered fraction of that later load. */
export function compareSurplus(load: ReturnType<typeof compareLoad>, exports: Rate[], efficiency?: number) {
  if (!load.after) {
    throw new Error('Choose a later finish time for a separate purchase window.');
  }
  if (efficiency !== undefined && (!Number.isFinite(efficiency) || efficiency <= 0 || efficiency > 100)) {
    throw new Error('Enter a round-trip efficiency above 0 and up to 100%.');
  }
  const price = average(periods(exports, load.incVat), Date.parse(load.immediate.start), Date.parse(load.immediate.end));
  if (price === null) throw new Error('Export prices do not cover the surplus period.');
  const revenue = round(price * load.energy);
  return {
    exportPrice: round(price),
    revenue,
    later: load.after,
    netCost: round(load.after.cost - revenue),
    storage: efficiency === undefined ? null : {
      efficiency,
      gridKwh: round(load.energy * (1 - efficiency / 100)),
      cost: round(load.after.cost * (1 - efficiency / 100)),
    },
  };
}
