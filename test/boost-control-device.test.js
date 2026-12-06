'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const locale = require('../locales/en.json');

const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (request === 'homey') return { Device: class Device {}, Driver: class Driver {} };
  return originalLoad.call(this, request, parent, isMain);
};
const { OctopusMeterDevice } = require('../.homeybuild/lib/OctopusMeterDevice');
const Driver = require('../.homeybuild/drivers/electricity/driver');
const { KrakenClient } = require('../.homeybuild/lib/KrakenClient');
const { resetBudget } = require('../.homeybuild/lib/KrakenBudget');

Module._load = originalLoad;
test.beforeEach(() => resetBudget());

const EV = { id: 'synthetic-ev', __typename: 'SmartFlexVehicle', name: 'Family car' };
const CHARGER = { id: 'synthetic-charger', __typename: 'SmartFlexChargePoint', name: 'Driveway' };
const BATTERY = { id: 'synthetic-battery', __typename: 'SmartFlexBattery', name: 'Storage' };
const tr = (key) => key.split('.').reduce((o, k) => o[k], locale);

// Exercise the registered Flow listeners, target discovery and real Kraken transport.
// The simulator applies a write BEFORE generating the reply so a dropped response
// models the unsafe case in which repeating the command could act twice.
async function simulator(t, devices = [EV]) {
  const sim = {
    devices,
    writes: [],
    reads: 0,
    states: new Map(),
    account: 'synthetic-account',
    settings: new Map([['enable_boost_control', true]]),
    reply: (result) => Response.json({ data: { updateBoostCharge: result } }),
  };
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const { query, variables } = JSON.parse(init.body);
    if (query.includes('obtainKrakenToken')) return Response.json({ data: { obtainKrakenToken: { token: 'synthetic-token' } } });
    if (query.includes('query Devices')) {
      sim.reads += 1;
      sim.onDiscovery?.();
      return Response.json({ data: { devices: sim.devices } });
    }
    assert.match(query, /mutation UpdateBoostCharge/);
    sim.writes.push(variables);
    const state = variables.action === 'BOOST' ? 'BOOSTING' : 'SMART_CONTROL_CAPABLE';
    sim.states.set(variables.deviceId, state);
    return sim.reply({ id: variables.deviceId, status: { currentState: state } });
  });

  const cardListeners = new Map();
  const pickers = new Map();
  const card = (id) => ({
    registerRunListener(fn) {
      cardListeners.set(id, fn); return this;
    },
    registerArgumentAutocompleteListener(arg, fn) {
      pickers.set(id, fn); return this;
    },
  });
  const device = Object.create(OctopusMeterDevice.prototype);
  device.kraken = new KrakenClient('synthetic-key', sim.account);
  device.store = () => ({ accountNumber: sim.account, apiKey: 'synthetic-key' });
  const homey = {
    __: tr,
    app: { getCachedDevices: (_key, account) => device.kraken.getDevices(account) },
    settings: { get: (k) => sim.settings.get(k), set: (k, v) => sim.settings.set(k, v) },
    flow: { getDeviceTriggerCard: card, getConditionCard: card, getActionCard: card },
  };
  device.homey = homey;
  const driver = Object.create(Driver.prototype);
  driver.homey = homey;
  driver.log = () => {};
  await driver.onInit();
  sim.run = (id, target) => cardListeners.get(id)({ device, target });
  sim.choices = (id, query = '') => pickers.get(id)(query, { device });
  return sim;
}

test('consent off blocks both actions and discovery before any device request', async (t) => {
  const sim = await simulator(t);
  sim.settings.delete('enable_boost_control');
  await assert.rejects(sim.choices('bump_charge_target'), /turned off/i);
  await assert.rejects(sim.run('bump_charge'), /turned off/i);
  await assert.rejects(sim.run('cancel_boost'), /turned off/i);
  assert.equal(sim.reads, 0);
  assert.deepEqual(sim.writes, []);
});

test('single eligible target keeps existing Boost and Cancel Flows working', async (t) => {
  const sim = await simulator(t, [BATTERY, EV]);
  await sim.run('bump_charge');
  await sim.run('cancel_boost');
  assert.deepEqual(sim.writes, [{ deviceId: EV.id, action: 'BOOST' }, { deviceId: EV.id, action: 'CANCEL' }]);
  sim.devices = [BATTERY];
  await assert.rejects(sim.run('bump_charge'), /No Intelligent Octopus Go device/);
  assert.equal(sim.writes.length, 2);
});

test('single-target cards refuse multiple linked devices', async (t) => {
  const sim = await simulator(t, [BATTERY, EV, CHARGER]);
  for (const action of ['bump_charge', 'cancel_boost']) {
    await assert.rejects(sim.run(action), /Several EVs/);
  }
  assert.deepEqual(sim.writes, []);
});

test('the target picker addresses the same device after a reorder', async (t) => {
  const sim = await simulator(t, [BATTERY, EV, CHARGER]);
  const [target] = await sim.choices('bump_charge_target', 'drive');
  assert.equal(target.name, 'Driveway (Charge point)');
  assert.ok(!JSON.stringify(target).includes(CHARGER.id));
  sim.devices = [CHARGER, EV];
  await sim.run('bump_charge_target', target);
  await sim.run('cancel_boost_target', target);
  assert.deepEqual(sim.writes, [{ deviceId: CHARGER.id, action: 'BOOST' }, { deviceId: CHARGER.id, action: 'CANCEL' }]);
});

test('a removed, missing, foreign or unrecognised selection cannot fall back to a single device', async (t) => {
  const sim = await simulator(t, [EV, CHARGER]);
  const [target] = await sim.choices('cancel_boost_target', 'Driveway');
  sim.devices = [EV];
  for (const invalid of [target, undefined, {}, { id: EV.id }]) {
    await assert.rejects(sim.run('cancel_boost_target', invalid), /Select a linked/);
  }
  sim.devices = [CHARGER];
  sim.account = 'another-synthetic-account';
  await assert.rejects(sim.run('bump_charge_target', target), /Select a linked/);
  assert.deepEqual(sim.writes, []);
});

test('indistinguishable devices cannot be selected by their list position', async (t) => {
  const sim = await simulator(t, [EV, { ...EV, id: 'synthetic-second-ev' }]);
  await assert.rejects(sim.choices('cancel_boost_target'), /identical device labels/);
  await assert.rejects(sim.run('cancel_boost'), /Several EVs/);
  assert.deepEqual(sim.writes, []);
});

for (const [card, state] of [['bump_charge', 'BOOSTING'], ['cancel_boost', 'SMART_CONTROL_CAPABLE']]) {
  test(`${card} reports outcome unknown after an applied command loses its response, without replay`, async (t) => {
    const sim = await simulator(t);
    sim.reply = () => {
      throw new TypeError('lost connection');
    };
    await assert.rejects(sim.run(card), /outcome unknown/i);
    assert.equal(sim.states.get(EV.id), state);
    assert.equal(sim.writes.length, 1);
  });
}

for (const [reason, card, reply] of [
  ['server error', 'bump_charge', () => new Response(null, { status: 503 })],
  ['timeout', 'cancel_boost', () => {
    throw new DOMException('timed out', 'AbortError');
  }],
  ['malformed body', 'bump_charge', () => new Response('{')],
  ['authentication error', 'cancel_boost', () => Response.json({ errors: [{ message: 'unauthenticated', extensions: { errorCode: 'KT-CT-1124' } }] })],
  ['missing status', 'bump_charge', () => Response.json({ data: { updateBoostCharge: { id: EV.id, status: null } } })],
  ['wrong device', 'bump_charge', () => Response.json({ data: { updateBoostCharge: { id: CHARGER.id, status: { currentState: 'BOOSTING' } } } })],
  ['opposite state', 'bump_charge', () => Response.json({ data: { updateBoostCharge: { id: EV.id, status: { currentState: 'SMART_CONTROL_CAPABLE' } } } })],
  ['still boosting', 'cancel_boost', () => Response.json({ data: { updateBoostCharge: { id: EV.id, status: { currentState: 'BOOSTING' } } } })],
  ['unavailable status', 'cancel_boost', () => Response.json({ data: { updateBoostCharge: { id: EV.id, status: { currentState: 'LOST_CONNECTION' } } } })],
]) {
  test(`${reason} cannot complete the ${card} Flow as confirmed`, async (t) => {
    const sim = await simulator(t);
    sim.reply = reply;
    await assert.rejects(sim.run(card), /outcome unknown/i);
    assert.equal(sim.writes.length, 1);
  });
}

test('rate-limited mutation preserves shared cooldown and never repeats the write', async (t) => {
  const sim = await simulator(t);
  sim.reply = () => new Response(null, { status: 429, headers: { 'Retry-After': '30' } });
  await assert.rejects(sim.run('bump_charge'), /rate limit/i);
  await assert.rejects(sim.run('cancel_boost'), /budget/i);
  assert.equal(sim.writes.length, 1);
  assert.equal(sim.reads, 1);
});

test('partial mutation data with a resolver error cannot confirm a write', async (t) => {
  const sim = await simulator(t);
  sim.reply = (result) => Response.json({ data: { updateBoostCharge: result }, errors: [{ message: 'Status unavailable' }] });
  await assert.rejects(sim.run('bump_charge'), /outcome unknown/i);
  assert.equal(sim.writes.length, 1);
});

test('revoking consent during discovery prevents the command', async (t) => {
  const sim = await simulator(t);
  sim.onDiscovery = () => sim.settings.set('enable_boost_control', false);
  await assert.rejects(sim.run('bump_charge'), /turned off/);
  assert.deepEqual(sim.writes, []);
});

for (const state of ['SMART_CONTROL_IN_PROGRESS', 'SMART_CONTROL_OFF']) {
  test(`Cancel accepts the selected device returning to ${state}`, async (t) => {
    const sim = await simulator(t);
    sim.reply = (result) => Response.json({ data: { updateBoostCharge: { ...result, status: { currentState: state } } } });
    await sim.run('cancel_boost');
    assert.deepEqual(sim.writes, [{ deviceId: EV.id, action: 'CANCEL' }]);
  });
}
