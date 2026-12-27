'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { ukDay, priceDay } = require('../.homeybuild/lib/reporting/dailyReplay');
const { goCosts, goReport, meterAgreements } = require('../.homeybuild/lib/reporting/goCosts');
const { CarbonHistory } = require('../.homeybuild/lib/reporting/carbonHistory');

const SLOT = 1800000;
const iso = (ms) => new Date(ms).toISOString();
const tariff = 'E-1R-GO-FIX-26-A';
const agreement = { tariff_code: tariff, valid_from: null, valid_to: null };
function data(date = '2026-12-12', length = 10) {
  const day = ukDay(new Date(`${date}T12:00Z`), 0);
  const boundary = day.start + SLOT;
  const end = boundary + length * SLOT;
  const rate = (a, b, cost) => ({
    valid_from: iso(a), valid_to: iso(b), value_inc_vat: cost, value_exc_vat: cost / 1.05,
  });
  const rates = [rate(day.start, boundary, 30), rate(boundary, end, 8), rate(end, day.end, 30)];
  const records = Array.from({ length: (day.end - day.start) / SLOT }, (_, i) => ({
    consumption: 1, interval_start: iso(day.start + i * SLOT), interval_end: iso(day.start + (i + 1) * SLOT),
  }));
  const input = {
    rates, records, standing: [rate(day.start, day.end, 50)], incVat: true,
  };
  const get = (now = day.end, agreements = [agreement], product = 'GO-FIX-26') => (
    goCosts(new Date(now), iso(day.start), input, product, tariff, agreements)
  );
  return {
    day, input, get, end,
  };
}

test('the 68p Go reproduction assigns midday usage to the day rate and preserves the total', () => {
  const { day, input, get } = data();
  for (const [i, row] of input.records.entries()) row.consumption = [2, 24, 34].includes(i) ? 1 : 0;
  const result = get();
  assert.deepEqual(result.full.low, { kWh: 1, pence: 8 });
  assert.deepEqual(result.full.high, { kWh: 2, pence: 60 });
  assert.equal(result.full.share.toFixed(2), '33.33');
  const rows = [];
  const total = priceDay(day, input, rows);
  assert.equal(rows[24].rate, 30);
  assert.equal(rows.reduce((n, r) => n + r.pence, 0), 68);
  assert.equal(total.total, 118);
  const before = goReport(result, day.end + SLOT);
  assert.equal(before.ready, true);
  assert.equal(before.night_cost, '8.00p');
  assert.equal(before.day_cost, '60.00p');
  assert.equal(goReport(result, day.end + 7 * 3600000).ready, false);
});

for (const [date, night, slots] of [['2026-03-29', 8, 46], ['2026-10-25', 12, 50], ['2026-12-12', 10, 48]]) {
  test(`standard Go uses elapsed UK half-hours on ${date}`, () => {
    const { get, input, end } = data(date, night);
    const result = get();
    assert.equal(result.full.low.kWh, night);
    assert.equal(result.full.high.kWh, slots - night);
    assert.equal(result.full.date, date);
    assert.equal(result.night.pence, night * 8);
    assert.equal(get(end - 1).night, null);
    assert.equal(get(end).night.kWh, night);
    input.records.splice(night + 1);
    const morning = get(end + 7200000);
    assert.equal(morning.full, null);
    assert.equal(goReport(morning, end + 7200000).ready, true);
    input.records.pop();
    const late = goReport(get(end + 7200000), end + 7200000);
    assert.equal(late.ready, false);
    assert.equal(late.night_usage, 'Unavailable');
  });
}

test('missing, switched, conflicting or Intelligent agreements never produce a standard Go ranking', () => {
  const { day, get, input } = data();
  assert.equal(get(day.end, [], 'INTELLI-GO-26'), null);
  for (const agreements of [[], [agreement, agreement], [{ ...agreement, valid_from: 'invalid' }],
    [{ ...agreement, valid_from: iso(day.start + 4 * SLOT) }], [{ ...agreement, tariff_code: 'E-1R-AGILE-A' }]]) {
    assert.equal(get(day.end, agreements).full, null);
    assert.equal(get(day.end, agreements).night, null);
  }
  assert.equal(get(day.end, [{ ...agreement, valid_to: iso(day.start + 22 * SLOT) }]).full, null);
  input.rates.push(input.rates[1]);
  assert.equal(get().night, null);
  input.rates.pop();
  input.records.push(input.records[1]);
  assert.equal(get().night, null);
  const intervals = [];
  priceDay(day, input, intervals);
  assert.match(intervals[1].reason, /duplicate/);
  assert.equal(intervals[1].pence, null);
});

test('agreement discovery isolates the paired import meter and rejects ambiguous matches', () => {
  const point = { mpan: 'm', meters: [{ serial_number: 's' }], agreements: [agreement] };
  const meter = { accountNumber: 'a', serial: 's', mpxn: 'm' };
  const account = { number: 'a', properties: [{ electricity_meter_points: [point] }] };
  assert.deepEqual(meterAgreements(account, meter), [agreement]);
  assert.deepEqual(meterAgreements(account, { ...meter, serial: 'x' }), []);
  assert.deepEqual(meterAgreements(account, { ...meter, accountNumber: 'x' }), []);
  account.properties.push(account.properties[0]);
  assert.deepEqual(meterAgreements(account, meter), []);
});

test('zero usage does not invent a share and VAT is respected', () => {
  const { get, input } = data();
  input.incVat = false;
  assert.equal(get().night.pence.toFixed(2), '76.19');
  input.records.forEach((r) => {
    r.consumption = 0;
  });
  assert.equal(get().full.share, null);
  assert.equal(get().night.pence, 0);
});

test('carbon weighting requires full forecasts and resets on region changes', () => {
  const history = new CarbonHistory();
  const rows = [{ start: 0, kWh: 1 }, { start: SLOT, kWh: 3 }];
  const points = rows.map((r, i) => ({ from: iso(r.start), to: iso(r.start + SLOT), intensity: [100, 300][i] }));
  history.observe(1, points.slice(0, 1), 0);
  assert.equal(history.weighted(1, rows), null);
  history.observe(1, points, 0);
  assert.equal(history.weighted(1, rows), 250);
  assert.equal(history.weighted(2, rows), null);
  history.observe(2, [], 0);
  assert.equal(history.weighted(1, rows), null);
});
