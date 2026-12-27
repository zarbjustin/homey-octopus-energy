'use strict';

import { ConsumptionRecord, Rate, valueOf } from '../rates';
import { localMidnight } from '../timezone';

const SLOT = 1800000;
const UK = 'Europe/London';

export interface DayInput {
  records: ConsumptionRecord[];
  rates: Rate[];
  standing: Rate[] | null; // null only for export
  incVat: boolean;
  nightRates?: Rate[];
  isNight?: (iso: string) => boolean;
}

export function ukDay(now: Date, offset: number) {
  const start = localMidnight(UK, offset, now).getTime();
  const end = localMidnight(UK, offset + 1, now).getTime();
  return { start, end, date: new Date(start + 12 * 3600000).toISOString().slice(0, 10) };
}

// Use the direct debit schedule where published. Partial or conflicting
// periods cannot establish a price for a full settlement interval.
function schedule(rates: Rate[], start: number, end: number, inc: boolean) {
  const rows = rates.filter((r) => !r.payment_method || r.payment_method === 'DIRECT_DEBIT')
    .map((r) => ({ from: Date.parse(r.valid_from), to: r.valid_to === null ? Infinity : Date.parse(r.valid_to), value: valueOf(r, inc) }))
    .filter((r) => r.from < end && r.to > start);
  return (a: number, b: number) => {
    const active = rows.filter((r) => r.from < b && r.to > a);
    const [r] = active;
    return active.length === 1 && r.from <= a && r.to >= b && Number.isFinite(r.value) ? r.value : null;
  };
}

export interface HalfHour {
  start: number; kWh: number | null; rate: number | null; pence: number | null; reason: string;
}

export function priceDay(day: ReturnType<typeof ukDay>, input: DayInput, detail?: HalfHour[]) {
  const { start, end, date } = day;
  const slots = (end - start) / SLOT;
  const unit = schedule(input.rates, start, end, input.incVat);
  const night = schedule(input.nightRates || [], start, end, input.incVat);
  const standing = input.standing === null ? 0 : schedule(input.standing, start, end, input.incVat)(start, end);
  const usage = new Map<number, number | null>();
  for (const record of input.records) {
    const a = Date.parse(record.interval_start);
    const b = Date.parse(record.interval_end);
    if (a >= end || b <= start) continue;
    if (b - a !== SLOT || (a - start) % SLOT !== 0) {
      for (let t = start; t < end; t += SLOT) if (!(a >= t + SLOT || b <= t)) usage.set(t, null);
    } else {
      const q = record.consumption;
      usage.set(a, usage.has(a) || !Number.isFinite(q) || q < 0 ? null : q);
    }
  }
  let priced = 0;
  let measured = 0;
  let energy = 0;
  let volume = 0;
  for (let t = start; t < end; t += SLOT) {
    const isNight = input.isNight?.(new Date(t).toISOString());
    const p = (isNight ? night : unit)(t, t + SLOT);
    const q = usage.get(t);
    if (detail) {
      const missing = usage.has(t) ? 'Invalid or duplicate reading' : 'Reading missing';
      const issue = q == null ? missing : '';
      detail.push({
        start: t,
        kWh: q ?? null,
        rate: p,
        pence: p !== null && q != null ? p * q : null,
        reason: [issue, p === null ? 'Missing or ambiguous price' : ''].filter(Boolean).join(' · '),
      });
    }
    if (p !== null) priced++;
    if (q != null) {
      measured++;
      volume += q;
      if (p !== null) energy += p * q;
    }
  }
  const complete = priced === slots && measured === slots && Number.isFinite(energy);
  return {
    date,
    slots,
    priced,
    measured,
    kWh: measured === slots ? volume : null,
    energy: complete ? energy : null,
    standing,
    total: complete && standing !== null ? energy + standing : null,
  };
}

export function latestEnergyDay(now: Date, from: string, input: DayInput, output?: DayInput,
  eligible?: (start: number, end: number) => boolean) {
  for (let i = 1; i <= 32; i++) {
    const day = ukDay(now, -i);
    if (day.start < Date.parse(from)) break;
    if (eligible && !eligible(day.start, day.end)) continue;
    const intervals: HalfHour[] = [];
    const cost = priceDay(day, input, intervals);
    if (cost.total !== null) {
      const credit = output ? priceDay(day, output).total : null;
      return {
        ...cost,
        intervals,
        incVat: input.incVat,
        observed: now.getTime(),
        credit,
        net: credit === null ? null : cost.total - credit,
      };
    }
  }
  return null;
}
