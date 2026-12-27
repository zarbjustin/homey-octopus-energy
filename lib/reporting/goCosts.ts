import type { Account, Agreement } from '../OctopusClient';
import { goPeriod } from '../pricing/goOffPeak';
import { localDateParts, zonedTime } from '../timezone';
import {
  DayInput, HalfHour, priceDay, ukDay,
} from './dailyReplay';

const UK = 'Europe/London';

export function meterAgreements(data: Account, meter: { accountNumber: string; mpxn: string; serial: string }) {
  if (data.number !== meter.accountNumber) return [];
  const matches = data.properties.flatMap((p) => p.electricity_meter_points || []).filter((p) => (
    !p.is_export && p.mpan === meter.mpxn && p.meters.some((m) => m.serial_number === meter.serial)
  ));
  return matches.length === 1 ? matches[0].agreements : [];
}

export function covers(agreements: Agreement[], tariff: string, start: number, end: number) {
  const periods = agreements.map((a) => ({
    code: a.tariff_code,
    start: a.valid_from === null ? -Infinity : Date.parse(a.valid_from),
    end: a.valid_to === null ? Infinity : Date.parse(a.valid_to),
  }));
  if (periods.some((p) => !(p.start < p.end))) return false;
  const overlap = periods.filter((p) => p.start < end && p.end > start);
  return overlap.length === 1 && overlap[0].code === tariff && overlap[0].start <= start && overlap[0].end >= end;
}

function total(rows: HalfHour[]) {
  return rows.reduce((acc, row) => ({
    kWh: acc.kWh + row.kWh!,
    pence: acc.pence + row.pence!,
  }), { kWh: 0, pence: 0 });
}

// A complete overnight interval may arrive before the rest of that UK day.
// Never join the night of one day to the daytime of a different day.
export function goCosts(now: Date, from: string, input: DayInput, product: string, tariff: string, agreements: Agreement[]) {
  if (!/^GO(?:-|$)/i.test(product) || input.isNight || !Number.isFinite(Date.parse(from))) return null;
  let night: { date: string; kWh: number; pence: number } | null = null;
  let full: { date: string; low: ReturnType<typeof total>; high: ReturnType<typeof total>; share: number | null } | null = null;
  const rates = input.rates.filter((r) => !r.payment_method || r.payment_method === 'DIRECT_DEBIT');
  let due = '';
  for (let offset = 0; offset >= -32; offset--) {
    const day = ukDay(now, offset);
    const { year, month, day: d } = localDateParts(new Date(day.start), UK);
    const start = zonedTime(year, month, d, UK, 0, 30).getTime();
    const end = zonedTime(year, month, d, UK, 5, 30).getTime();
    if (end > now.getTime()) continue;
    if (!due) due = day.date;
    if (start < Date.parse(from)) break;
    if (!covers(agreements, tariff, start, end)) continue;
    const rows: HalfHour[] = [];
    priceDay(day, input, rows);
    const low = rows.filter((r) => r.start >= start && r.start < end);
    if (!low.every((r) => r.pence !== null && goPeriod(product, rates, r.start)?.offPeak === true)) continue;
    const sum = total(low);
    if (!night) night = { date: day.date, ...sum };
    if (day.end > now.getTime() || day.start < Date.parse(from) || !covers(agreements, tariff, day.start, day.end)) continue;
    const high = rows.filter((r) => r.start < start || r.start >= end);
    if (!high.every((r) => r.pence !== null && goPeriod(product, rates, r.start)?.offPeak === false)) continue;
    const daytime = total(high);
    const energy = daytime.kWh + sum.kWh;
    full = {
      date: day.date, low: sum, high: daytime, share: energy > 0 ? 100 * (sum.kWh / energy) : null,
    };
    break;
  }
  return {
    due, night, full, incVat: input.incVat, observed: now.getTime(),
  };
}

export function goReport(report: ReturnType<typeof goCosts>, now: number) {
  if (!report) throw new Error('Waiting for standard Go prices and account history.');
  const { night, full } = report;
  const format = (n: number | undefined, unit: string) => (n === undefined ? 'Unavailable' : n.toFixed(2) + unit);
  const stale = now < report.observed || now - report.observed > 3 * 3600000;
  const today = localDateParts(new Date(now), UK);
  const boundary = zonedTime(today.year, today.month, today.day, UK, 5, 30).getTime();
  const due = ukDay(new Date(now), now >= boundary ? 0 : -1).date;
  const ready = !stale && !!night && night.date === due;
  const availability = ready ? 'Complete night' : 'Awaiting verified rates and readings';
  return {
    ready,
    status: stale ? 'Stale report' : availability,
    due,
    night_date: night?.date || '',
    night_usage: format(night?.kWh, ' kWh'),
    night_cost: format(night?.pence, 'p'),
    day_date: full?.date || '',
    low_usage: format(full?.low.kWh, ' kWh'),
    low_cost: format(full?.low.pence, 'p'),
    day_usage: format(full?.high.kWh, ' kWh'),
    day_cost: format(full?.high.pence, 'p'),
    night_share: format(full?.share ?? undefined, '%'),
    basis: `Energy only · VAT ${report.incVat ? 'included' : 'excluded'}`,
  };
}
