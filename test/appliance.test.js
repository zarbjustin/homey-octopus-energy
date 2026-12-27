'use strict';

const Module = require('node:module');
const test = require('node:test');
const assert = require('node:assert/strict');
const { programme, planProgramme } = require('../.homeybuild/lib/planning/appliance');
const { recordSample } = require('../.homeybuild/lib/reporting/applianceCost');

const load = Module._load;
Module._load = function mock(name, ...args) {
  if (name === 'homey') return { Driver: class {}, Device: class {}, App: class {} };
  return load.call(this, name, ...args);
};
const Device = require('../.homeybuild/drivers/electricity/device');
const Driver = require('../.homeybuild/drivers/electricity/driver');

Module._load = load;

const start = Date.parse('2026-12-12T00:00:00Z');
const slot = 1800000;
const time = (i) => start + i * slot;
const iso = (i) => new Date(time(i)).toISOString();
const input = {
  name: 'Dishwasher', duration: 1, energy: 2, maximum: 25, by: '04:00',
};
function prices(values = [40, 20, 15, 5, 5, 11, 11, 15]) {
  return values.map((v, i) => ({
    valid_from: iso(i), valid_to: iso(i + 1), value_inc_vat: v, value_exc_vat: v / 1.05,
  }));
}
const sample = (action, reading, i) => ({
  name: input.name, action, reading, at: iso(i),
});

function fixture(t) {
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const store = new Map();
  const attempts = [];
  const feed = { stale: false, confirmed: true, events: [] };
  const device = () => Object.assign(Object.create(Device.prototype), {
    homey: { clock: { getTimezone: () => 'Europe/London' } },
    getStoreValue: (k) => structuredClone(store.get(k)),
    setStoreValue: async (k, value) => store.set(k, structuredClone(value)),
    store: () => ({ tariffCode: 'E-1R-GO-FIX-26-A', accountNumber: 'one', productCode: 'GO-FIX-26' }),
    rates: prices(),
    vatInc: () => true,
    agreementCovers: () => true,
    requireAdvisoryPrices() {},
    getPriceCoverage: () => ({ state: 'complete' }),
    getRewardsView: () => ({ saving: feed }),
    trigger: (id, tags) => attempts.push({ id, tags }),
  });
  return {
    device, d: device(), attempts, feed,
  };
}

test('earliest acceptable and cheapest contiguous programmes respect the cap, deadlines, events and negative prices', () => {
  const p = programme(input, start, 'Europe/London');
  const plan = (avoid = [], rates = prices()) => planProgramme(p, start, rates, true, avoid);
  assert.deepEqual(plan().first, { start: time(1), end: time(3), cost: 35 });
  assert.deepEqual(plan().best, { start: time(3), end: time(5), cost: 10 });
  const conflict = [{ start: time(3), end: time(4.5) }];
  assert.equal(plan(conflict).best.start, time(5));
  assert.equal(plan(conflict).first.end, time(3));
  assert.equal(plan([], prices([40, 20, 15, -5, -4, 11, 11, 15])).best.cost, -9);
  assert.equal(planProgramme({ ...p, maximum: 5 }, start, prices(), true, []).best.cost, 10);
  assert.equal(planProgramme({ ...p, maximum: 4 }, start, prices(), true, []).best, null);
  assert.equal(plan(null).best, null);
  assert.equal(plan([], prices().slice(0, 7)).best, null);
  assert.equal(plan([], prices().concat(prices()[1])).best, null);
});

test('reject infeasible, ambiguous, unbounded or unsafe programme inputs', () => {
  for (const bad of [{ name: '<script>' }, { duration: 1.25 }, { energy: 0 }, { maximum: Infinity }, { by: '00:30' }, { by: iso(52) }]) {
    assert.throws(() => programme({ ...input, ...bad }, start, 'Europe/London'));
  }
});

test('programme and Flow share one decision, react to corrections and joined Power Downs only', async (t) => {
  const { d, attempts, feed } = fixture(t);
  const saved = await d.saveProgramme(input);
  assert.equal(saved.start, iso(3));
  assert.equal(saved.first, iso(1));
  assert.equal(d.getProgrammes()[0].minutes, 90);
  assert.equal(d.programmeCanRun(input.name, false), true);
  assert.equal(d.programmeCanRun(input.name, true), false);
  feed.events.push({ joined: false, start: time(3), end: time(5) });
  await d.observeProgrammes();
  assert.equal(attempts.length, 0);
  feed.events[0].joined = true;
  await d.observeProgrammes();
  assert.equal(attempts[0].tags.start, iso(5));
  assert.match(attempts[0].tags.reason, /Power Down/);
  assert.equal(d.getProgramme(input.name).reason, attempts[0].tags.reason);
  d.rates[5].value_inc_vat = 2;
  await Promise.all([d.observeProgrammes(), d.observeProgrammes()]);
  assert.deepEqual(attempts.map((a) => a.id), ['programme_changed', 'programme_changed', 'programme_cheaper']);
  assert.equal(attempts[2].tags.cost, '13.00p');
  feed.stale = true;
  assert.equal(d.getProgramme(input.name).available, false);
  assert.throws(() => d.programmeCanRun(input.name, false), /Power Down/);
  feed.stale = false;
  d.getPriceCoverage = () => ({ state: 'gap', reason: 'Missing price' });
  assert.throws(() => d.programmeCanRun(input.name, true), /Missing price/);
});

test('single start is durable across concurrent checks, restart and expiry before the deadline', async (t) => {
  const { d, device, attempts } = fixture(t);
  await d.saveProgramme(input);
  t.mock.timers.tick(3 * slot + 1000);
  assert.equal(d.programmeCanRun(input.name, true), true);
  await Promise.all([d.observeProgrammes(), d.observeProgrammes()]);
  const next = device();
  await next.observeProgrammes();
  t.mock.timers.tick(2 * slot);
  await next.observeProgrammes();
  await next.observeProgrammes();
  assert.equal(next.getProgramme(input.name).available, false);
  assert.equal(next.programmeCanRun(input.name, true), false);
  assert.equal(attempts.filter((a) => a.id === 'programme_started').length, 1);
  await next.removeAppliance(input.name, 'plan');
  assert.equal(next.getProgrammes().length, 0);
});

test('a missed start is never replayed and failed storage emits nothing', async (t) => {
  const { d, device, attempts } = fixture(t);
  await d.saveProgramme(input);
  t.mock.timers.tick(3 * slot);
  d.setStoreValue = async () => {
    throw Error('full');
  };
  await assert.rejects(d.observeProgrammes(), /full/);
  t.mock.timers.tick(2 * slot);
  const next = device();
  await next.observeProgrammes();
  assert.equal(next.getProgramme(input.name).available, false);
  assert.equal(attempts.filter((a) => a.id === 'programme_started').length, 0);
});

test('multi-rate cycle allocates partial intervals by elapsed time and rejects malformed samples', () => {
  const record = (old, s, rates = prices(), tariff = 'GO', inc = true) => recordSample(old, s, time(3), rates, tariff, inc);
  const first = record(undefined, sample('start', 10, 0.5));
  const last = record(first, sample('finish', 13, 2));
  assert.equal(last.pence, 80);
  assert.equal(last.energy, 3);
  assert.throws(() => record(last, sample('update', 14, 3)), /Start/);
  assert.throws(() => record(first, sample('update', 11, 2), prices().slice(1)), /Missing/);
  assert.throws(() => record(first, sample('update', 11, 2), prices(), 'AGILE'), /Tariff/);
  assert.throws(() => record(first, sample('update', 11, 2), prices(), 'GO', false), /VAT/);
  assert.throws(() => record(first, sample('update', 9, 2)), /reset/);
  for (const s of [sample('update', 14, 0.5), sample('finish', 11, 0), sample('update', NaN, 1),
    sample('update', 10, 4), { ...sample('update', 11, 1), at: '2026-12-12T00:30' }]) assert.throws(() => record(first, s));
  assert.equal(record(first, sample('start', 1, 2)).energy, 0);
});

test('concurrent updates are serialised and failed inputs preserve the last valid counter', async (t) => {
  const { d, device } = fixture(t);
  t.mock.timers.tick(4 * slot);
  await Promise.all([d.recordAppliance(sample('start', 9, 0)), d.recordAppliance(sample('update', 10, 1)), d.recordAppliance(sample('update', 12, 2))]);
  assert.equal(d.getApplianceCosts()[0].pence, 80);
  await assert.rejects(d.recordAppliance(sample('update', 13, 2)), /Duplicate/);
  d.agreementCovers = () => false;
  await assert.rejects(d.recordAppliance(sample('update', 13, 3)), /tariff/);
  const next = device();
  const last = await next.recordAppliance({ ...sample('finish', 14, 4), at: 'now' });
  assert.equal(last.pence, 100);
  assert.equal(last.usage, 5);
  assert.equal(last.complete, true);
  await next.removeAppliance(input.name, 'cycle');
  assert.deepEqual(next.getApplianceCosts(), []);
});

test('stored plans and cycles have independent bounds and replacing a name does not evict anyone else', async (t) => {
  const { d } = fixture(t);
  await Promise.all(Array.from({ length: 8 }, (_, i) => d.saveProgramme({ ...input, name: `P${i}` })));
  await d.saveProgramme({ ...input, name: 'P3', maximum: 2 });
  await assert.rejects(d.saveProgramme(input), /Maximum/);
  await d.recordAppliance(sample('start', 2, 0));
  assert.equal(d.getApplianceCosts().length, 1);
  assert.equal(d.getProgrammes().length, 8);
});

test('registered listeners select the right account, return honest missing Go data and support saved advice', async (t) => {
  const { d } = fixture(t);
  const cards = {};
  const card = (id) => ({
    registerArgumentAutocompleteListener() {},
    registerRunListener: (fn) => {
      cards[id] = fn;
    },
  });
  const driver = Object.create(Driver.prototype);
  driver.homey = { flow: { getConditionCard: card, getActionCard: card, getDeviceTriggerCard: card } };
  driver.registerFlowCards();
  d.homey.app = { isOctoplusActive: (kind, account) => kind === 'happy' && account === 'one' };
  assert.equal(await cards.octoplus_active({ device: d, kind: 'happy' }), true);
  const report = await cards.go_cost_report({ device: d });
  assert.equal(report.ready, false);
  assert.equal(report.night_cost, 'Unavailable');
  await cards.save_programme({ ...input, device: d });
  const args = { name: input.name, device: d };
  assert.equal((await cards.get_programme(args)).start, iso(3));
  assert.equal(await cards.programme_available(args), true);
  assert.equal(await cards.programme_active(args), false);
  d.getLoadAdvice = () => ({ immediate: { cost: 27 } });
  assert.equal(await cards.programme_now_below({ ...args, pence: 27 }), false);
  assert.equal(await cards.programme_now_below({ ...args, pence: 28 }), true);
  await cards.remove_appliance({ ...args, kind: 'plan' });
  await assert.rejects(cards.get_programme(args), /Save/);
  d.store = () => ({ productCode: 'INTELLI-VAR' });
  await assert.rejects(cards.go_cost_report({ device: d }), /standard Go/);
});

test('power-down arrival during an observed programme suppresses the rest of the cycle and any later start', async (t) => {
  const { d, attempts, feed } = fixture(t);
  await d.saveProgramme(input);
  t.mock.timers.tick(3 * slot + 500);
  await d.observeProgrammes();
  feed.events.push({ start: time(4), end: time(5), joined: true });
  await d.observeProgrammes();
  assert.equal(d.programmeCanRun(input.name, true), false);
  feed.events = [];
  t.mock.timers.tick(2 * slot);
  await d.observeProgrammes();
  assert.equal(d.programmeCanRun(input.name, false), false);
  assert.equal(attempts.filter((a) => a.id === 'programme_started').length, 1);
});

test('a partial current slot is never chosen for a newly saved cycle and uncertain prices cannot be inverted', async (t) => {
  const { d } = fixture(t);
  t.mock.timers.tick(3 * slot + 1000);
  const saved = await d.saveProgramme(input);
  assert.equal(saved.first, iso(4));
  assert.equal(saved.active, false);
  d.getPriceCoverage = () => ({ state: 'unknown', reason: 'Missing prices' });
  assert.throws(() => d.runningCostBelow(input.name, 40), /Missing prices/);
  assert.throws(() => d.programmeCanRun(input.name, true), /Missing prices/);
});

test('Summary compares a completed cycle with its original selected window, even after plan replacement', async (t) => {
  const { d } = fixture(t);
  await d.saveProgramme(input);
  await d.recordAppliance(sample('start', 2, 0));
  assert.equal(d.getApplianceCosts()[0].plannedPence, null);
  t.mock.timers.tick(3 * slot);
  await d.recordAppliance(sample('start', 5, 3));
  assert.equal(d.getApplianceCosts()[0].plannedPence, 10);
  assert.equal(d.getApplianceCosts()[0].difference, null);
  await d.saveProgramme({ ...input, energy: 8 });
  t.mock.timers.tick(2 * slot);
  await d.recordAppliance(sample('finish', 8, 5));
  const [final] = d.getApplianceCosts();
  assert.equal(final.pence, 15);
  assert.equal(final.plannedPence, 10);
  assert.equal(final.difference, 5);
  assert.equal(final.tariff, undefined);
});
