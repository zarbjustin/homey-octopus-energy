'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ukDay, priceDay, latestEnergyDay } = require('../.homeybuild/lib/reporting/dailyReplay');

const iso = (t) => new Date(t).toISOString();
const rate = (p, start = 0, end = null) => ({
  valid_from: iso(start), valid_to: end && iso(end), value_inc_vat: p, value_exc_vat: p / 1.05,
});
function input(day) {
  const records = Array.from({ length: (day.end - day.start) / 1800000 }, (_, i) => ({
    consumption: 0.5, interval_start: iso(day.start + i * 1800000), interval_end: iso(day.start + (i + 1) * 1800000),
  }));
  return {
    records, rates: [rate(10)], standing: [rate(42)], incVat: true,
  };
}

for (const [date, slots] of [['2026-03-29', 46], ['2026-10-25', 50], ['2026-11-03', 48]]) {
  test(`UK day prices exact elapsed slots, one standing charge and signed export on ${date}`, () => {
    const day = ukDay(new Date(`${date}T12:00Z`), 0);
    const data = input(day);
    const energy = latestEnergyDay(new Date(day.end), iso(day.start), data, { ...data, rates: [rate(-2)], standing: null });
    assert.equal(energy.date, date);
    assert.equal(energy.slots, slots);
    assert.equal(energy.energy, 5 * slots);
    assert.equal(energy.net, 6 * slots + 42);
    assert.equal(priceDay(day, { ...data, rates: [rate(-3)] }).total, 42 - slots * 1.5);
  });
}
test('incomplete or ambiguous intervals cannot become zero-cost estimates or net credits', () => {
  const day = ukDay(new Date('2026-07-14T12:00Z'), 0);
  const data = input(day);
  for (const change of [{ records: data.records.slice(1) }, { records: [...data.records, data.records[0]] },
    { rates: [rate(10), rate(9)] }, { rates: [rate(9, day.start + 100)] }, { standing: [] }]) {
    assert.equal(priceDay(day, { ...data, ...change }).total, null);
  }
  const energy = latestEnergyDay(new Date(day.end), iso(day.start), data, { ...data, records: [], standing: null });
  assert.equal(energy.net, null);
  assert.equal(energy.credit, null);
  assert.equal(energy.total, 282);
});
test('register selection and mid-day tariff changes follow the same actual usage', () => {
  const day = ukDay(new Date('2026-11-03T12:00Z'), 0);
  const split = day.start + 43200000;
  const data = input(day);
  const result = priceDay(day, {
    ...data,
    rates: [rate(8, 0, split), rate(10, split)],
    nightRates: [rate(2)],
    isNight: (at) => Date.parse(at) < day.start + 3600000,
  });
  assert.equal(result.total, 2 + 88 + 120 + 42);
  assert.equal(priceDay(day, { ...data, incVat: false }).standing, 40);
});
