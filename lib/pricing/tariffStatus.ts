import { Rate, valueOf } from '../rates';
import type { RecoveryState } from '../BackgroundRecovery';

export function tariffStatus(input: {
  rates: Rate[]; now: number; zone: string; incVat: boolean; tariff: string | null;
  source: string; checked: number; state: string; recovery?: RecoveryState;
  agreementRecovery?: RecoveryState; dualRegister: boolean;
}): string[] {
  const {
    rates, now, zone, incVat, tariff, source, checked, state, recovery, agreementRecovery, dualRegister,
  } = input;
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
  });
  const label = source === 'iog-fallback' ? 'Intelligent Go household estimate' : 'Published unit rates';
  const lines = [tariff || 'Waiting for an active tariff',
    checked ? `Agreement checked ${format.format(checked)}` : 'No agreement check recorded this session'];
  for (const [area, failure] of [['Agreement', agreementRecovery], ['Prices', recovery]] as const) {
    if (!failure) continue;
    const reason = { 401: 'Check the API key', 403: 'Access denied', 429: 'Rate limited' }[failure.status ?? 0]
      || 'Source unavailable';
    const wait = failure.authBlocked ? '' : ` · next scheduled retry after ${format.format(failure.retryAt)}`;
    lines.push(`${area} · ${reason}${wait}`);
  }
  if (dualRegister) return [...lines, 'Day and night registers use separate schedules. See meter prices.'];
  const periods = rates.map((r) => ({
    start: Date.parse(r.valid_from),
    end: r.valid_to === null ? Infinity : Date.parse(r.valid_to),
    value: valueOf(r, incVat),
  })).filter((r) => r.end > now && r.start < r.end).sort((a, b) => a.start - b.start);
  const first = periods[0];
  if (!first || first.start > now || !Number.isFinite(first.value) || source === 'unknown') {
    return [...lines, 'Waiting for a rate covering now'];
  }
  const price = (v: number) => `${Number(v.toFixed(4))} p/kWh`;
  lines.push(`${label} · ${state} · ${price(first.value)} ${incVat ? 'incl.' : 'excl.'} VAT`);
  let until = first.end;
  let change = '';
  for (const period of periods.slice(1)) {
    if (period.start < until) return [...lines.slice(0, -1), 'Overlapping prices · waiting for clear coverage'];
    if (period.start !== until || !Number.isFinite(period.value)) break;
    if (!change && period.value !== first.value) change = `Next ${format.format(until)} · ${price(period.value)}`;
    until = period.end;
  }
  lines.push(change || 'No price change published within coverage',
    Number.isFinite(until) ? `Covered until ${format.format(until)}` : 'No published end');
  return lines;
}
