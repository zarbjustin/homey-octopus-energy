'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { compareLoad, compareSurplus } = require('../.homeybuild/lib/planning/loadAdvice');
const { tariffStatus } = require('../.homeybuild/lib/pricing/tariffStatus');
const { BackgroundRecovery } = require('../.homeybuild/lib/BackgroundRecovery');
const optimiser = require('../widgets/optimiser/api');

const original = Module._load;
Module._load = function load(request, parent, main) {
  if (request === 'homey') return { Device: class Device {} };
  return original.call(this, request, parent, main);
};
const { OctopusMeterDevice } = require('../.homeybuild/lib/OctopusMeterDevice');

Module._load = original;

const now = Date.parse('2026-01-02T00:00Z');
const zone = 'Europe/London';
const at = (n) => new Date(now + n * 1800000).toISOString();
const rate = (i, end, value) => ({
  valid_from: at(i), valid_to: end === null ? null : at(end), value_inc_vat: value, value_exc_vat: value / 1.05,
});
const rates = [rate(0, 1, 30), rate(1, 2, 8), rate(2, 6, 15)];
const sample = {
  now, zone, by: '03:00', duration: 0.5, energy: 2, incVat: true, rates,
};

test('advice prorates partial intervals, except when a complete later start is required', () => {
  const plan = compareLoad({
    ...sample,
    now: now + 900000,
    carbon: [{ from: at(0), to: at(1), intensity: 200 }, { from: at(1), to: at(2), intensity: 50 }],
  });
  assert.equal(plan.immediate.cost, 38);
  assert.equal(plan.best.start, at(1));
  assert.equal(plan.best.cost, 16);
  assert.equal(plan.carbonDifference, 150);
  assert.equal(plan.after.start, at(2));
  assert.equal(compareLoad({ ...sample, now: now + 900000 }).carbonDifference, null);
  assert.equal(compareLoad({ ...sample, incVat: false }).immediate.cost, 57.1429);
});

test('rejects gaps, overlaps, bad prices, invalid inputs and insufficient time', () => {
  for (const patch of [
    { rates: rates.slice(1) }, { rates: rates.slice(0, -1) }, { rates: [...rates, rates[0]] },
    { rates: [rate(0, 6, NaN)] }, { by: '00:29' }, { by: '25:00' }, { duration: 1.25 }, { energy: 0 },
  ]) assert.throws(() => compareLoad({ ...sample, ...patch }));
  assert.equal(compareLoad({ ...sample, by: '00:30' }).later, null);
});

test('a fixed finish cannot roll to tomorrow during a widget refresh', () => {
  const first = compareLoad(sample);
  assert.equal(first.deadline, at(6));
  assert.throws(() => compareLoad({ ...sample, by: first.deadline, now: Date.parse(at(6)) }), /complete run/);
  assert.throws(() => compareLoad({ ...sample, by: '2026-02-30T08:00:00.000Z' }), /exact UTC/);
  assert.equal(compareLoad({ ...sample, by: first.deadline }).best.cost, 16);
});

test('flat rates favour now, negative prices preserve sign and next local deadlines span DST', () => {
  const flat = { ...sample, rates: [rate(0, null, 5)] };
  assert.equal(compareLoad(flat).wait, false);
  const plan = compareLoad({ ...sample, rates: [rate(0, 1, -5), rate(1, null, -10)] });
  assert.equal(plan.saving, 10);
  assert.equal(plan.best.cost, -20);
  const autumn = compareLoad({ ...flat, now: Date.parse('2026-10-25T00:40Z'), by: '01:30' });
  assert.equal(autumn.deadline, '2026-10-25T01:30:00.000Z');
});

test('surplus compares the same kWh, with costs only for explicit storage assumptions', () => {
  const load = compareLoad(sample);
  const result = compareSurplus(load, [rate(0, 1, 15)]);
  assert.equal(result.revenue, 30);
  assert.equal(result.later.cost, 16);
  assert.equal(result.netCost, -14);
  assert.equal(result.storage, null);
  const losses = compareSurplus(load, [rate(0, 1, -5)], 80);
  assert.equal(losses.netCost, 26);
  assert.deepEqual(losses.storage, { efficiency: 80, cost: 3.2, gridKwh: 0.4 });
  assert.throws(() => compareSurplus(load, [rate(0, 0.5, 10)]));
  assert.throws(() => compareSurplus(load, [], 120));
  assert.throws(() => compareSurplus(compareLoad({ ...sample, by: '00:30' }), [rate(0, 1, 8)]));
});

function fixture(isExport) {
  const meter = new OctopusMeterDevice();
  const data = {
    fuel: 'electricity',
    accountNumber: 'private-account',
    serial: 'private-serial',
    isExport,
    mpxn: isExport ? 'out' : 'in',
    tariffCode: 'GO',
  };
  meter.store = () => data;
  meter.getName = () => (isExport ? 'Solar' : 'Home');
  meter.getData = () => ({ id: data.mpxn });
  meter.rateSource = 'rest';
  meter.homey = { clock: { getTimezone: () => zone } };
  meter.isTwoRegisterTariff = () => false;
  meter.vatInc = () => true;
  meter.getDataFreshness = () => ({ sources: { prices: { state: 'current' } } });
  meter.rates = isExport ? [rate(0, 1, 15)] : rates;
  return meter;
}

test('widget uses explicit, matching meter registers only and excludes private identifiers', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const input = fixture(false);
  const output = fixture(true);
  const homey = { drivers: { getDriver: (id) => ({ getDevices: () => [id === 'export' ? output : input] }) } };
  const query = {
    id: 'in', export_id: 'out', compare: '1', duration: '0.5', energy: '2', by: '03:00',
  };
  const result = await optimiser.getData({ query, homey });
  assert.equal(result.surplus.netCost, -14);
  assert.equal(result.exportName, 'Solar');
  const reversed = { ...query, id: 'out', export_id: 'in' };
  assert.deepEqual(await optimiser.getData({ query: reversed, homey }), result);
  const duplicate = { ...query, export_id: 'in' };
  assert.match((await optimiser.getData({ query: duplicate, homey })).error, /one import/);
  assert.doesNotMatch(JSON.stringify(result), /private-/);
  assert.match((await optimiser.getData({ query: { ...query, id: '' }, homey })).surplusError, /explicit/);
  for (const [key, value] of [['serial', 'different'], ['accountNumber', 'other'], ['isExport', false], ['fuel', 'gas']]) {
    const previous = output.store()[key];
    output.store()[key] = value;
    assert.match((await optimiser.getData({ query, homey })).surplusError, /same physical/);
    output.store()[key] = previous;
  }
  output.getDataFreshness = () => ({ sources: { prices: { state: 'stale' } } });
  assert.match((await optimiser.getData({ query, homey })).surplusError, /Fresh/);
  input.rateSource = 'iog-fallback';
  assert.match((await optimiser.getData({ query, homey })).error, /Fresh/);
});

test('tariff summary shows coverage to the first gap, recovery reason and only household prices', () => {
  const recovery = new BackgroundRecovery();
  const status = (rows) => tariffStatus({
    rates: rows,
    now,
    zone,
    incVat: true,
    source: 'iog-fallback',
    state: 'current',
    tariff: 'Example',
    checked: now,
    dualRegister: false,
    recovery: recovery.state('prices'),
  }).join(' ');
  assert.match(status(rates), /household estimate.*30 p\/kWh.*Next.*00:30.*8 p\/kWh.*Covered until.*03:00/);
  assert.match(status([rates[0], rates[2]]), /No price change.*Covered until.*00:30/);
  recovery.failure('prices', { status: 403 }, now);
  assert.match(status([]), /Access denied.*00:05.*Waiting/);
  recovery.failure('prices', { status: 429, retryAfterMs: 900000 }, now);
  assert.match(status([]), /Rate limited.*00:15/);
  recovery.success('prices');
  assert.doesNotMatch(status(rates), /Rate limited|denied/);
});

test('source alerts start silently, send once per transition and respect opt-out', async () => {
  const device = fixture(false);
  let state = 'current';
  const sent = [];
  device.getDataFreshness = () => ({ sources: { meter_data: { state } } });
  device.notifyEnabled = () => true;
  device.notify = async (text) => sent.push(text);
  for (const item of ['current', 'stale', 'stale', 'unknown', 'current', 'current']) {
    state = item;
    await device.notifySourceChanges();
  }
  device.notifyEnabled = () => false;
  state = 'stale';
  await device.notifySourceChanges();
  assert.deepEqual(sent, ['Home · Usage stale', 'Home · Usage recovered']);
});

test('Settings and Summary read the same cached Go tariff without exposing private meter fields', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const input = fixture(false);
  input.store().productCode = 'GO-EXAMPLE';
  input.lastTariffCheck = now;
  const homey = { drivers: { getDriver: (kind) => ({ getDevices: () => (kind === 'electricity' ? [input] : []) }) } };
  const result = await require('../api').getTariffStatus({ homey });
  assert.deepEqual(result, [{ name: 'Home', lines: input.getTariffStatus() }]);
  assert.match(result[0].lines[0], /^Octopus Go/);
  assert.doesNotMatch(JSON.stringify(result), /private-/);
  input.store().productCode = 'INTELLI-EXAMPLE';
  assert.match(input.getTariffStatus()[0], /Intelligent Octopus Go · household/);
  assert.equal(require('../app.json').api.getTariffStatus.public, false);
});

test('flexible schedules use complete elapsed settlement periods before a fixed deadline', () => {
  const plan = compareLoad({ ...sample, now: now + 1, by: '02:59' });
  assert.equal(plan.count, 1);
  assert.deepEqual(plan.slots.map((s) => s.start), [at(1), at(2), at(3), at(4)]);
  const autumn = compareLoad({
    ...sample, now: Date.parse('2026-10-24T23:00Z'), by: '03:00', rates: [rate(0, null, 10)],
  });
  assert.equal(autumn.slots.length, 8);
  assert.equal(new Set(autumn.slots.map((s) => s.start)).size, 8);
});
