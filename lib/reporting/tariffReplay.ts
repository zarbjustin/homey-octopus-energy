'use strict';

import { OctopusClient, OctopusApiError } from '../OctopusClient';
import {
  isTwoRegister, productCodeFromTariff, regionFromTariff, Rate,
} from '../rates';
import { ukDay, priceDay } from './dailyReplay';

type Offer = Awaited<ReturnType<OctopusClient['listProducts']>>[number];
const families = [
  ['Go', /^GO-(?:FIX-)?\d/], ['Agile', /^AGILE-(?:FLEX-)?\d/],
  ['Tracker', /^(?:SILVER|TRACKER)-(?:FLEX-)?\d/], ['Cosy', /^COSY-(?:FLEX-)?\d/],
] as const;

interface ReplayInput {
  account: string; mpan: string; serial: string; tariff: string;
  days: number; ending: number; incVat: boolean; now: Date;
  isNight: (iso: string) => boolean;
  check: () => void;
}

function product(products: Offer[], family: RegExp, now: Date) {
  return products.filter((p) => p.direction === 'IMPORT' && family.test(p.code)
    && (p.available_to === null || Date.parse(p.available_to) > now.getTime()))
    .sort((a, b) => b.code.localeCompare(a.code))[0]?.code;
}

type Prices = { rates: Rate[]; standing: Rate[]; nightRates?: Rate[] };
const empty: Prices = { rates: [], standing: [] };

// One historical window per product. Only a genuine missing resource is
// optional. Abort the entire chain on throttling, denied access or supersession.
export async function replayTariffs(client: OctopusClient, input: ReplayInput) {
  const {
    days, ending, now, incVat, check,
  } = input;
  if (!Number.isInteger(days) || days < 1 || days > 31 || !Number.isInteger(ending) || ending < 1 || ending > 7) {
    throw new Error('Choose 1–31 complete days ending 1–7 days ago.');
  }
  const region = regionFromTariff(input.tariff);
  if (!region || !input.mpan || !input.serial || !input.account) throw new Error('Missing import meter or tariff region.');
  const dates = Array.from({ length: days }, (_, i) => ukDay(now, i + 1 - days - ending));
  const window = { period_from: new Date(dates[0].start).toISOString(), period_to: new Date(dates[days - 1].end).toISOString() };
  async function read<T>(request: () => Promise<T>): Promise<T> {
    check();
    try {
      return await request();
    } finally {
      check();
    }
  }
  const account = await read(() => client.getAccount(input.account));
  const points = account.properties.flatMap((p) => p.electricity_meter_points || []).filter((p) => (
    !p.is_export && p.mpan === input.mpan && p.meters.some((m) => m.serial_number === input.serial)
  ));
  if (points.length !== 1 || account.number !== input.account) throw new Error('Cannot verify this import meter.');
  const actual = dates.map(({ start, end }) => {
    const agreements = points[0].agreements.map((a) => ({
      from: a.valid_from === null ? -Infinity : Date.parse(a.valid_from),
      to: a.valid_to === null ? Infinity : Date.parse(a.valid_to),
      code: a.tariff_code,
    }));
    if (agreements.some((a) => !(a.from < a.to))) return null;
    const active = agreements.filter((a) => a.from < end && a.to > start);
    const [a] = active;
    return active.length === 1 && a.from <= start && a.to >= end && regionFromTariff(a.code) === region ? a.code : null;
  });
  const codes = [...new Set(actual.filter((c): c is string => !!c))];
  if (codes.length > 4) throw new Error('Choose a shorter period with fewer tariff changes.');
  const records = await read(() => client.consumption('electricity', input.mpan, input.serial, { ...window, order_by: 'period' }));
  const cache = new Map<string, Prices>();
  async function fetchPrices(tariff: string) {
    if (cache.has(tariff)) return;
    const code = productCodeFromTariff(tariff);
    try {
      const rates = isTwoRegister(tariff)
        ? await read(() => client.registerUnitRates('day', code, tariff, window))
        : await read(() => client.standardUnitRates('electricity', code, tariff, window));
      const nightRates = isTwoRegister(tariff)
        ? await read(() => client.registerUnitRates('night', code, tariff, window)) : undefined;
      const standing = await read(() => client.standingCharges('electricity', code, tariff, window));
      cache.set(tariff, { rates, nightRates, standing });
    } catch (err) {
      if (!(err instanceof OctopusApiError && err.status === 404)) throw err;
      cache.set(tariff, empty);
    }
  }
  function evaluate(name: string, tariffs: Array<string | null>) {
    const rows = dates.map((date, i) => {
      const code = tariffs[i];
      const prices = (code && cache.get(code)) || empty;
      return {
        tariff: code,
        ...priceDay(date, {
          ...prices, records, incVat, isNight: prices.nightRates ? input.isNight : undefined,
        }),
      };
    });
    const slots = rows.reduce((sum, d) => sum + d.slots, 0);
    const percent = (key: 'priced' | 'measured') => Math.floor((10000 * rows.reduce((sum, d) => sum + d[key], 0)) / slots) / 100;
    const total = rows.every((d) => d.total !== null) ? rows.reduce((sum, d) => sum + d.total!, 0) : null;
    return {
      name, rows, total, priceCoverage: percent('priced'), usageCoverage: percent('measured'),
    };
  }
  // Sequential by design so a throttle prevents even starting the next read.
  /* eslint-disable no-await-in-loop */
  for (const code of codes) await fetchPrices(code);
  const baseline = evaluate('Account', actual);
  const results = [baseline];
  const products = await read(() => client.listProducts());
  for (const [name, match] of families) {
    const code = product(products, match, now);
    let tariff: string | null = null;
    if (code) {
      try {
        tariff = await read(() => client.tariffCodeForProduct(code, 'electricity', region, 1));
      } catch (err) {
        if (!(err instanceof OctopusApiError && err.status === 404)) throw err;
      }
      if (tariff && (regionFromTariff(tariff) !== region || productCodeFromTariff(tariff) !== code)) tariff = null;
      if (tariff) await fetchPrices(tariff);
    }
    results.push(evaluate(name, dates.map(() => tariff)));
  }
  /* eslint-enable no-await-in-loop */
  check();
  const eligible = results.filter((r) => r.total !== null).sort((a, b) => a.total! - b.total!);
  const best = baseline.total !== null && eligible.length > 1 ? eligible[0] : null;
  const go = results.find((r) => r.name === 'Go')!;
  const agile = results.find((r) => r.name === 'Agile')!;
  const matched = baseline.rows.map((row, i) => {
    const a = agile.rows[i];
    const g = go.rows[i];
    return {
      date: row.date,
      measured: row.measured,
      slots: row.slots,
      account: row.total,
      go: g.total,
      agile: a.total,
      savingOnGo: row.total === null || g.total === null || a.total === null ? null : a.total - g.total,
    };
  });
  return {
    matched,
    region,
    incVat,
    results,
    observed: now.toISOString(),
    best: best?.name ?? '',
    saving: best ? (baseline.total! - best.total!) / 100 : null,
  };
}
