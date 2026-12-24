import { Rate, valueOf } from '../rates';

export interface Coverage {
  state: 'complete' | 'gap' | 'unknown';
  gapAt: number | null;
  reason: string;
}

/** Half-open horizon. No interpolation, precedence rule or assumed rate after a finite end. */
export function inspectCoverage(rates: Rate[], now: number, end: number, incVat: boolean): Coverage {
  const unknown = (reason: string): Coverage => ({ state: 'unknown', gapAt: null, reason });
  if (!Number.isFinite(now) || !Number.isFinite(end) || end <= now) return unknown('Invalid price window');
  const rows: Array<{ start: number; stop: number }> = [];
  for (const rate of rates) {
    const start = Date.parse(rate.valid_from);
    const stop = rate.valid_to === null ? Infinity : Date.parse(rate.valid_to);
    if (!(start < stop)) return unknown('Invalid rate period');
    if (start >= end || stop <= now) continue;
    if (!Number.isFinite(valueOf(rate, incVat))) return unknown('Invalid unit price');
    rows.push({ start: Math.max(now, start), stop: Math.min(stop, end) });
  }
  let cursor = now;
  let gapAt: number | null = null;
  for (const row of rows.sort((a, b) => a.start - b.start)) {
    if (row.start < cursor) return unknown('Overlapping price periods');
    if (row.start > cursor && gapAt === null) gapAt = cursor;
    cursor = row.stop;
  }
  if (cursor < end && gapAt === null) gapAt = cursor;
  return gapAt === null ? { state: 'complete', gapAt, reason: 'Complete published prices' }
    : { state: 'gap', gapAt, reason: 'Missing published price' };
}

export function coverageTransition(previous: boolean | null, next: boolean | null) {
  if (next === null || previous === null || previous === next) return { last: next ?? previous, event: null };
  return { last: next, event: next ? 'restored' : 'lost' };
}
