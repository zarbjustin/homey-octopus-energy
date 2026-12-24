'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { currentDailyRank, buildPriceWidgetDay } = require('../.homeybuild/lib/pricing/widgetDay');

const original = Module._load;
Module._load = function load(request, parent, main) {
  if (request === 'homey') return { Driver: class Driver {}, Device: class Device {} };
  return original.call(this, request, parent, main);
};
const Driver = require('../.homeybuild/drivers/electricity/driver');
const Device = require('../.homeybuild/drivers/electricity/device');
const Gas = require('../.homeybuild/drivers/gas/device');

Module._load = original;

const SLOT = 1800000;
const zone = 'Europe/London';
const base = Date.parse('2026-01-10T00:00Z');
const time = (start, n) => new Date(start + n * SLOT).toISOString();
function rows(start, length) {
  return Array.from({ length }, (_, i) => ({
    valid_from: time(start, i),
    valid_to: time(start, i + 1),
    value_inc_vat: (i % 7) - 3,
    value_exc_vat: 4 - (i % 7),
  }));
}
function fixture(rates) {
  const device = new Device();
  device.homey = { clock: { getTimezone: () => zone } };
  device.getStoreValue = () => 'synthetic-tariff';
  device.getSettings = () => ({});
  device.thresholds = () => ({ cheap: 3, expensive: 6 });
  device.rateSource = 'rest';
  device.rates = rates;
  device.getDataFreshness = () => ({ problem: false, sources: { prices: { state: 'current' } } });
  return device;
}
async function listeners() {
  const result = {};
  function get(id) {
    return {
      registerArgumentAutocompleteListener() {},
      registerRunListener(fn) {
        result[id] = fn;
        return this;
      },
    };
  }
  const driver = new Driver();
  driver.log = () => {};
  driver.homey = { flow: { getActionCard: get, getConditionCard: get, getDeviceTriggerCard: get } };
  await driver.onInit();
  return result;
}

for (const [date, count] of [['2026-03-29T00:00Z', 46], ['2026-01-10T00:00Z', 48], ['2026-10-24T23:00Z', 50]]) {
  test(`daily Flow matches the widget in all ${count} slots for either VAT choice and negative ties`, async (t) => {
    const start = Date.parse(date);
    t.mock.timers.enable({ apis: ['Date'], now: start });
    const flow = await listeners();
    const device = fixture(rows(start, count).reverse());
    for (const incVat of [true, false]) {
      device.vatInc = () => incVat;
      const day = buildPriceWidgetDay(device.rates, {
        timeZone: zone, now: new Date(start), dayOffset: 0, cheapestCount: 6, incVat, thresholds: device.thresholds(),
      });
      assert.equal(day.slots.filter((s) => s.cheapest).length, 6);
      const expected = Array.from({ length: 6 }, (_, i) => i * 7 + (incVat ? 0 : 6));
      for (let i = 0; i < count; i += 1) {
        t.mock.timers.setTime(start + i * SLOT);
        assert.equal(day.slots[i].cheapest, expected.includes(i));
        assert.equal(await flow.daily_cheapest_now({ device, count: 6 }), day.slots[i].cheapest);
      }
    }
  });
}

test('missing, overlapping, stale and malformed days cannot authorise either branch', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: base });
  const flow = await listeners();
  const good = rows(base, 48);
  const device = fixture(good);
  for (const rates of [good.slice(0, -1), [...good, good[5]], [...good.slice(0, 47), good[3]],
    [...good.slice(1), { ...good[0], value_inc_vat: NaN }], [{ ...good[0], valid_to: null }]]) {
    device.rates = rates;
    assert.equal(currentDailyRank(rates, new Date(base), zone, true), null);
    await assert.rejects(flow.daily_cheapest_now({ count: 6, device }), /fresh/);
    assert.equal(device.getAgileDayData().todayRanked, false);
  }
  device.rates = good;
  for (const count of [0, 25, 1.5, NaN]) assert.throws(() => device.isDailyCheapest(count));
  device.getDataFreshness = () => ({ sources: { prices: { state: 'stale' } } });
  await assert.rejects(flow.daily_cheapest_now({ count: 6, device }), /fresh/);
  assert.equal(device.getAgileDayData().today.some((s) => s.cheapest), false);
});

test('only observed selection changes fire per count, including midnight and equal prices', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: base });
  const flow = await listeners();
  const device = fixture(rows(base, 96).map((r) => ({ ...r, value_inc_vat: 8 })));
  const attempts = [];
  device.trigger = (id, tokens, state) => attempts.push({ id, state });
  for (const index of [0, 0, 1, 2, 2, 47, 48, 49]) {
    t.mock.timers.setTime(base + index * SLOT);
    device.afterPriceRefresh(true);
  }
  const accepted = [];
  for (const { id, state } of attempts) {
    if (await flow[id]({ count: 2 }, state)) accepted.push(id);
  }
  assert.deepEqual(accepted, ['daily_cheapest_left', 'daily_cheapest_entered']);
  assert.equal(attempts.length, 4);
  device.afterPriceRefresh(false);
  t.mock.timers.tick(SLOT);
  device.afterPriceRefresh(true);
  assert.equal(attempts.length, 4, 'recovery seeds a new baseline');
});

test('Advanced Flow compares the same load and never substitutes zero for missing carbon', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: base });
  const flow = await listeners();
  const device = fixture(rows(base, 48));
  device.isTwoRegisterTariff = () => false;
  device.rates[0].value_inc_vat = 30;
  device.rates[1].value_inc_vat = 8;
  const result = await flow.compare_run_now({
    device, duration: 0.5, energy: 2, by: '01:00',
  });
  assert.deepEqual(result, {
    wait: true,
    start: time(base, 1),
    end: time(base, 2),
    now_pence: 60,
    best_pence: 16,
    saving_pence: 44,
    carbon_difference: 'Unavailable',
  });
});

test('tracked gas preserves the capability, cubic metres and kWh in both input modes', () => {
  const device = new Gas();
  assert.equal(device.energyMeterCapability(), 'meter_gas');
  for (const [mode, input] of [['m3', 2], ['kwh', 22]]) {
    device.getSetting = (key) => (key === 'gas_cv' ? 11 : mode);
    assert.equal(device.toEnergyUnit(input), 22);
    assert.equal(device.toMeterUnit(input), 2);
  }
});

test('every widget requests a choice when multiple meters are eligible', async () => {
  for (const name of ['agile', 'price', 'summary', 'timeline', 'carbon', 'export', 'optimiser']) {
    const api = require(`../widgets/${name}/api.js`);
    const homey = { drivers: { getDriver: () => ({ getDevices: () => [{}, {}] }) } };
    assert.match((await api.getData({ homey, query: {} })).error, /Choose a meter/);
  }
});

test('coverage Flows distinguish a confirmed gap from unknown, suppress repeats and require real recovery', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: base });
  const device = fixture(rows(base, 48));
  const flow = await listeners();
  const args = { device, by: '06:00' };
  const fired = [];
  const notes = [];
  const settings = { notify_price_coverage: true, coverage_hours: 6 };
  device.homey.settings = { get: (key) => settings[key] };
  device.getName = () => 'Example';
  device.trigger = (name, tokens) => fired.push({ name, tokens });
  device.notify = async (message) => notes.push(message);
  device.client = new Proxy({}, { get: () => assert.fail('Unexpected fetch') });
  assert.equal(await flow.prices_cover_until(args), true);
  device.afterPriceRefresh(true);
  device.rates.splice(3, 1);
  assert.equal(await flow.prices_cover_until(args), false);
  assert.equal((await flow.price_coverage_status(args)).gap, time(base, 3));
  device.afterPriceRefresh(true);
  device.afterPriceRefresh(true);
  device.rates = rows(base, 48);
  device.rates[3].value_inc_vat = -45;
  device.afterPriceRefresh(true);
  for (const status of [403, 429]) {
    device.backgroundRecovery().failure('prices', { status }, base);
    device.afterPriceRefresh(false);
    await assert.rejects(flow.prices_cover_until(args), new RegExp(String(status)));
    await assert.rejects(async () => !(await flow.prices_cover_until(args)), new RegExp(String(status)));
  }
  device.backgroundRecovery().success('prices');
  device.afterPriceRefresh(false);
  assert.equal(notes.length, 3, 'retry timer cannot imply recovery');
  device.afterPriceRefresh(true);
  assert.deepEqual(fired.map((r) => r.name), [
    'price_coverage_lost', 'price_coverage_restored', 'price_coverage_lost', 'price_coverage_restored',
  ]);
  assert.equal(notes.length, 4);
  settings.notify_price_coverage = false;
  settings.coverage_hours = 12;
  device.rates = rows(base, 12);
  device.afterPriceRefresh(true);
  assert.equal(fired.length, 4, 'new setting seeds silently');
  await assert.rejects(flow.prices_cover_until({ device, by: time(base, -1) }));
  device.getDataFreshness = () => ({ sources: { prices: { state: 'stale' } } });
  await assert.rejects(flow.prices_cover_until(args), /stale/);
  assert.equal(notes.length, 4);
});
