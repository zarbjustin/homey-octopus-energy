'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (request === 'homey') return { App: class App {}, Device: class Device {} };
  return originalLoad.call(this, request, parent, isMain);
};
const App = require('../.homeybuild/app');
const { KrakenClient, KrakenApiError } = require('../.homeybuild/lib/KrakenClient');
const { deviceEligibility, dispatchFailure, DispatchSchemaError } = require('../.homeybuild/lib/dispatch/eligibility');
const { BudgetError } = require('../.homeybuild/lib/KrakenBudget');

Module._load = originalLoad;

const ev = (category = 'EV', controlState = 'IDLE') => ({
  deviceId: 'synthetic',
  typename: 'Synthetic',
  category,
  controlState,
  participating: false,
});

test('eligibility evidence distinguishes EV/charge point, unsupported category and unknown status', () => {
  for (const category of ['EV', 'CHARGE_POINT']) assert.equal(deviceEligibility([ev(category, null)]).state, 'eligible');
  assert.equal(deviceEligibility([ev('BATTERY')]).state, 'ineligible');
  assert.equal(deviceEligibility([ev('HEAT_PUMP')]).reason, 'unsupported-category');
  for (const category of ['unknown', 'other', 'BATTERY']) {
    assert.equal(deviceEligibility([ev(category, null)]).state, 'unknown');
  }
  assert.equal(deviceEligibility([]).state, 'unknown');
});

test('failures use typed status, never unsupported English-message heuristics', () => {
  for (const message of ['Unable to find device for given account.', 'Account is not enrolled', 'Unsupported field']) {
    const result = dispatchFailure(new Error(message));
    assert.equal(result.state, 'degraded');
    assert.equal(result.reason, 'provider-error');
    assert.doesNotMatch(JSON.stringify(result), /given account|not enrolled|Unsupported field/);
  }
  for (const [status, reason] of [[401, 'authentication'], [403, 'authentication'], [429, 'throttled'],
    [0, 'transient'], [503, 'transient']]) assert.equal(dispatchFailure(new KrakenApiError(status, 'hidden')).reason, reason);
  assert.equal(dispatchFailure(new BudgetError()).reason, 'throttled');
  assert.equal(dispatchFailure(new DispatchSchemaError()).reason, 'schema');
});

test('negative eligibility cache skips requests for 30 minutes and normal discovery recovers', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T12:00Z') });
  let discovery = 0;
  let plans = 0;
  let devices = [ev('BATTERY')];
  t.mock.method(KrakenClient.prototype, 'getDevices', async () => {
    discovery += 1; return devices;
  });
  t.mock.method(KrakenClient.prototype, 'getFlexPlannedDispatches', async () => {
    plans += 1; return [];
  });
  const app = new App();
  for (let i = 0; i < 100; i += 1) {
    assert.deepEqual(await app.getFlexPlanned('key', 'account'), []);
    assert.equal(app.getDispatchEligibility('account').state, 'ineligible');
  }
  assert.equal(discovery, 1);
  assert.equal(plans, 0);
  devices = [ev()];
  t.mock.timers.tick(30 * 60_000);
  await app.getFlexPlanned('key', 'account');
  assert.equal(discovery, 2);
  assert.equal(plans, 1);
  assert.equal(app.getDispatchEligibility('account').state, 'eligible');
});

test('empty first legacy feed is unknown; verified legacy empty is authoritative', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T12:00Z') });
  t.mock.method(KrakenClient.prototype, 'getDevices', async () => []);
  let feed = [];
  let calls = 0;
  t.mock.method(KrakenClient.prototype, 'getPlannedDispatches', async () => {
    calls += 1; return feed;
  });
  const app = new App();
  await app.getFlexPlanned('key', 'account');
  assert.equal(app.getDispatchEligibility('account').state, 'unknown');
  await app.getFlexPlanned('key', 'account');
  assert.equal(calls, 1);
  feed = [{ start: '2026-10-04T23:00Z', end: '2026-10-05T05:00Z' }];
  t.mock.timers.tick(30 * 60_000);
  await app.getFlexPlanned('key', 'account');
  assert.equal(app.getDispatchEligibility('account').reason, 'legacy-supported');
  feed = [];
  t.mock.timers.tick(60_000);
  await app.getFlexPlanned('key', 'account');
  assert.equal(app.getDispatchEligibility('account').state, 'eligible');
});

test('auth and long Retry-After pauses do not block another account and reset on rotated credentials', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-04T12:00Z') });
  t.mock.method(KrakenClient.prototype, 'getDevices', async () => [ev()]);
  let calls = 0;
  let broken = true;
  t.mock.method(KrakenClient.prototype, 'getFlexPlannedDispatches', async function fetchPlan() {
    calls += 1;
    if (broken && this.apiKey === 'bad') throw new KrakenApiError(401, 'Auth');
    return [];
  });
  const app = new App();
  await assert.rejects(app.getFlexPlanned('bad', 'first'));
  t.mock.timers.tick(3600_000);
  await assert.rejects(app.getFlexPlanned('bad', 'first'), /paused/);
  assert.equal(calls, 1);
  await app.getFlexPlanned('good', 'second');
  assert.equal(app.getDispatchEligibility('second').state, 'eligible');
  assert.equal(app.getDispatchEligibility('first').reason, 'authentication');
  broken = false;
  await app.getFlexPlanned('rotated', 'first');
  assert.equal(app.getDispatchEligibility('first').state, 'eligible');
});

test('schema drift and malformed/partial lists throw rather than silently returning empty', async (t) => {
  const cases = [
    ['getDevices', { devices: null }], ['getDevices', { devices: [{ deviceType: 'EV' }] }],
    ['getFlexPlannedDispatches', { flexPlannedDispatches: null }],
    ['getFlexPlannedDispatches', { flexPlannedDispatches: [{ start: 'bad', end: 'bad' }] }],
    ['getCompletedDispatchWindows', {}], ['getPlannedDispatches', { plannedDispatches: null }],
  ];
  for (const [method, data] of cases) {
    const client = new KrakenClient('key', 'account');
    t.mock.method(client, 'query', async () => data);
    await assert.rejects(client[method]('synthetic'), DispatchSchemaError);
  }
});

test('unrelated partial GraphQL errors with intact device data remain fatal', async (t) => {
  const client = new KrakenClient('key', 'account');
  t.mock.method(client, 'getToken', async () => 'synthetic');
  t.mock.method(client, 'post', async () => ({ data: { devices: [] }, errors: [{ message: 'Account is not enrolled' }] }));
  await assert.rejects(client.getDevices('account'), /not enrolled/);
});

test('credential rotation fences an old in-flight plan from overwriting new eligibility/cache', async (t) => {
  t.mock.method(KrakenClient.prototype, 'getDevices', async () => [ev()]);
  let release;
  let started;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const entered = new Promise((resolve) => {
    started = resolve;
  });
  t.mock.method(KrakenClient.prototype, 'getFlexPlannedDispatches', async function fetchPlan() {
    if (this.apiKey === 'old') {
      started();
      await gate;
      return [{
        deviceId: 'synthetic', start: '2026-10-04T23:00Z', end: '2026-10-05T05:00Z', kind: 'SMART',
      }];
    }
    return [];
  });
  const app = new App();
  const old = app.getFlexPlanned('old', 'account');
  await entered;
  await app.getFlexPlanned('new', 'account');
  release();
  await assert.rejects(old, /credential change/);
  assert.deepEqual(app.flexPlannedCache.get('account').value, []);
  assert.equal(app.getDispatchEligibility('account').state, 'eligible');
});

test('completed-read auth failures pause retries without affecting another account', async (t) => {
  let calls = 0;
  t.mock.method(KrakenClient.prototype, 'getCompletedDispatchWindows', async function fetchCompleted() {
    calls += 1;
    if (this.apiKey === 'bad') throw new KrakenApiError(403, 'Auth');
    return [];
  });
  const app = new App();
  await assert.rejects(app.getCachedCompletedWindows('bad', 'first'));
  for (let i = 0; i < 10; i += 1) {
    await assert.rejects(app.getCachedCompletedWindows('bad', 'first'),
      (err) => err.status === 403);
  }
  assert.equal(calls, 1);
  await app.getCachedCompletedWindows('good', 'second');
  await app.getCachedCompletedWindows('rotated', 'first');
  assert.equal(calls, 3);
});

for (const path of ['device plan', 'legacy plan', 'completed windows']) {
  for (const [first, oldOutcome] of [['old', 'success'], ['old', 'failure'], ['new', 'success'], ['new', 'failure']]) {
    test(`key rotation during ${path}, ${first} finishes first, old read returns ${oldOutcome}`, async (t) => {
      const { DispatchPoller } = require('../.homeybuild/lib/DispatchPoller');
      const account = 'synthetic-account';
      const app = new App();
      const events = [];
      const errors = [];
      app.error = (...args) => errors.push(args);
      app.homey = {
        settings: { get: () => false, set: () => {} },
        flow: { getTriggerCard: (id) => ({ trigger: async () => events.push(id) }) },
        clock: { getTimezone: () => 'UTC' },
      };
      const poller = new DispatchPoller(app);
      let key = 'old';
      poller.accounts = () => [{ apiKey: key, accountNumber: account }];
      const started = { old: Promise.withResolvers(), new: Promise.withResolvers() };
      const replies = { old: Promise.withResolvers(), new: Promise.withResolvers() };
      const calls = [];
      const plan = {
        deviceId: 'synthetic',
        start: new Date(Date.now() + 3600000).toISOString(),
        end: new Date(Date.now() + 7200000).toISOString(),
        kind: 'SMART',
      };
      const finished = {
        start: new Date(Date.now() - 3600000).toISOString(), end: new Date(Date.now() - 1800000).toISOString(), delta: 1,
      };
      const completed = path === 'completed windows';
      const legacy = path === 'legacy plan';
      const planMethod = legacy ? 'getPlannedDispatches' : 'getFlexPlannedDispatches';
      t.mock.method(KrakenClient.prototype, 'getDevices', async () => (legacy ? [] : [ev()]));
      if (completed) t.mock.method(KrakenClient.prototype, planMethod, async () => [plan]);
      else t.mock.method(KrakenClient.prototype, 'getCompletedDispatchWindows', async () => []);
      t.mock.method(KrakenClient.prototype, completed ? 'getCompletedDispatchWindows' : planMethod, function read() {
        calls.push(this.apiKey);
        started[this.apiKey].resolve();
        return replies[this.apiKey].promise;
      });

      const oldPoll = poller.poll();
      await started.old.promise;
      key = 'new';
      const newPoll = poller.poll();
      await started.new.promise;
      const newValue = completed ? [finished] : [plan];
      const finishOld = () => {
        if (oldOutcome === 'failure') replies.old.reject(new KrakenApiError(401, 'old credentials'));
        else replies.old.resolve([]);
        return oldPoll;
      };
      if (first === 'old') {
        await finishOld();
        assert.equal(poller.getAccountView(account).observedAt, null);
        const peer = completed ? app.getCachedCompletedWindows(key, account) : app.getFlexPlanned(key, account);
        replies.new.resolve(newValue);
        await Promise.all([newPoll, peer]);
      } else {
        replies.new.resolve(newValue);
        await newPoll;
        const before = poller.getAccountView(account);
        await finishOld();
        assert.deepEqual(poller.getAccountView(account), before);
      }
      const view = poller.getAccountView(account);
      assert.equal(view.eligibility.state, 'eligible');
      assert.equal(view.freshness, 'current');
      assert.equal(view.next.start, plan.start);
      assert.deepEqual(view.recentFinalised, completed ? [finished] : []);
      assert.deepEqual(calls, ['old', 'new']);
      assert.deepEqual(events, []);
      assert.deepEqual(errors, []);
    });
  }
}
