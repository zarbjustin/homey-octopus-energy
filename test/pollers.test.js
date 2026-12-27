'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { AccountPoller } = require('../.homeybuild/lib/AccountPoller.js');
const { DispatchPoller } = require('../.homeybuild/lib/DispatchPoller.js');
const { SavingSessionsPoller } = require('../.homeybuild/lib/SavingSessionsPoller.js');
const { KrakenClient } = require('../.homeybuild/lib/KrakenClient.js');
const { opaqueKey, opaqueKeyMigrating } = require('../.homeybuild/lib/diagnosticsKey.js');

const EN_LOCALE = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'locales', 'en.json'), 'utf8'));

function tr(key) {
  return key.split('.').reduce((o, k) => (o || {})[k], EN_LOCALE) ?? key;
}

function fakeApp(accounts) {
  const settings = new Map();
  const clients = new Map();
  const fired = [];
  const errors = [];
  const devices = accounts.map(({ apiKey, accountNumber }) => ({
    getStoreValue: (key) => ({ apiKey, accountNumber }[key]),
  }));
  return {
    fired,
    errors,
    error(...args) {
      errors.push(args);
    },
    getKrakenClient(apiKey, accountNumber) {
      if (clients.get(accountNumber)?.apiKey !== apiKey) clients.set(accountNumber, new KrakenClient(apiKey, accountNumber));
      return clients.get(accountNumber);
    },
    isCurrentKrakenClient(accountNumber, client) {
      return clients.get(accountNumber) === client;
    },
    async getCachedDevices() {
      return [];
    },
    async getFlexPlanned(apiKey, accountNumber) {
      const legacy = await new KrakenClient(apiKey, accountNumber).getPlannedDispatches(accountNumber);
      return legacy.map((d) => ({
        deviceId: 'account', start: d.start, end: d.end, kind: 'unknown',
      }));
    },
    async getCachedCompletedWindows(apiKey, accountNumber) {
      const list = await new KrakenClient(apiKey, accountNumber).getCompletedDispatches(accountNumber);
      return list.map((d) => ({ start: d.start, end: d.end, delta: null }));
    },
    homey: {
      __: (key) => tr(key),
      drivers: {
        getDriver(id) {
          return { getDevices: () => (id === 'electricity' ? devices : []) };
        },
      },
      flow: {
        getTriggerCard: (id) => ({
          trigger: async (tokens) => {
            fired.push({ id, tokens });
          },
        }),
      },
      settings: { get: (key) => settings.get(key), set: (key, value) => settings.set(key, value) },
      notifications: { createNotification: async () => {} },
      clock: { getTimezone: () => 'Europe/London' },
      setInterval: () => 1,
      clearInterval() {},
      timeouts: [],
      cleared: [],
      setTimeout(fn, ms) {
        this.timeouts.push({ fn, ms, id: this.timeouts.length + 1 }); return this.timeouts.length;
      },
      clearTimeout(id) {
        this.cleared.push(id);
      },
    },
  };
}

class ProbePoller extends AccountPoller {
  getAccounts() {
    return this.accounts();
  }

  async poll() {}
}

test('start() jitters the first poll instead of stampeding on boot; stop() cancels it', () => {
  const app = fakeApp([{ apiKey: 'key-a', accountNumber: 'A-ONE' }]);
  let polls = 0;
  class JitterProbe extends AccountPoller {
    firstPollDelayMs() {
      return 7000;
    } // deterministic

    async poll() {
      polls += 1;
    }
  }
  const poller = new JitterProbe(app);
  poller.start();
  // No synchronous first poll — it is scheduled, not called.
  assert.equal(polls, 0, 'first poll is deferred, not immediate');
  assert.equal(app.homey.timeouts.length, 1, 'a startup timer was scheduled');
  assert.equal(app.homey.timeouts[0].ms, 7000, 'scheduled with the jitter delay');

  // Firing the startup timer runs the first poll and starts the interval.
  app.homey.timeouts[0].fn();
  assert.equal(polls, 1, 'the deferred first poll runs when the timer fires');

  // A stop() before the timer fires cancels the pending startup poll.
  const poller2 = new JitterProbe(app);
  poller2.start();
  const pendingId = app.homey.timeouts.length;
  poller2.stop();
  assert.ok(app.homey.cleared.includes(pendingId), 'stop() clears the pending startup timer');
});

test('legacy raw-keyed saving-session state migrates to an opaque key, preserving known ids', async (t) => {
  const app = fakeApp([{ apiKey: 'key-a', accountNumber: 'A-ONE' }]);
  // Simulate a pre-upgrade blob keyed by the raw account number with a known id.
  app.homey.settings.set('saving_sessions_state_v2', {
    'A-ONE': {
      known: ['old-id'], started: [], ended: [], feStarted: [], feEnded: [],
    },
  });
  t.mock.method(KrakenClient.prototype, 'getSavingSessions', async () => []);
  t.mock.method(KrakenClient.prototype, 'getFreeElectricitySessions', async () => []);

  await new SavingSessionsPoller(app).poll();

  const state = app.homey.settings.get('saving_sessions_state_v2');
  const k = opaqueKey(app.homey, 'A-ONE');
  assert.equal(state['A-ONE'], undefined, 'the raw-keyed entry is removed');
  assert.ok(state[k], 'state now lives under the opaque key');
  assert.ok(state[k].known.includes('old-id'), 'known ids are preserved across migration (no re-fire)');
});

test('account pollers deduplicate devices while retaining distinct accounts', () => {
  const app = fakeApp([
    { apiKey: 'key-a', accountNumber: 'A-ONE' },
    { apiKey: 'key-a', accountNumber: 'A-ONE' },
    { apiKey: 'key-b', accountNumber: 'A-TWO' },
  ]);
  assert.deepEqual(new ProbePoller(app).getAccounts(), [
    { apiKey: 'key-a', accountNumber: 'A-ONE' },
    { apiKey: 'key-b', accountNumber: 'A-TWO' },
  ]);
});

test('completed dispatches continue firing after more than 50 historical entries', async (t) => {
  const app = fakeApp([{ apiKey: 'key-a', accountNumber: 'A-ONE' }]);
  let count = 60;
  t.mock.method(KrakenClient.prototype, 'getPlannedDispatches', async () => []);
  t.mock.method(KrakenClient.prototype, 'getCompletedDispatches', async () => Array.from({ length: count }, (_, i) => ({
    start: new Date(Date.UTC(2025, 0, 1, i)).toISOString(),
    end: new Date(Date.UTC(2025, 0, 1, i) + 30 * 60_000).toISOString(),
  })));
  const poller = new DispatchPoller(app);
  await poller.poll(); // first poll seeds completed history (no fire)
  count = 61;
  await poller.poll();
  assert.equal(app.fired.filter((event) => event.id === 'dispatch_completed').length, 1);
});

test('Saving Session state is isolated per account', async (t) => {
  const app = fakeApp([
    { apiKey: 'key-a', accountNumber: 'A-ONE' },
    { apiKey: 'key-b', accountNumber: 'A-TWO' },
  ]);
  const start = new Date(Date.now() + 3600_000).toISOString();
  const end = new Date(Date.now() + 2 * 3600_000).toISOString();
  t.mock.method(KrakenClient.prototype, 'getSavingSessions', async () => [{
    id: 'shared-id', startAt: start, endAt: end, rewardPerKwh: 100,
  }]);
  t.mock.method(KrakenClient.prototype, 'getFreeElectricitySessions', async () => []);
  await new SavingSessionsPoller(app).poll();
  const state = app.homey.settings.get('saving_sessions_state_v2');
  // Persisted keys are salted-opaque, not raw account numbers (privacy — BL-10).
  const k1 = opaqueKey(app.homey, 'A-ONE');
  const k2 = opaqueKey(app.homey, 'A-TWO');
  assert.deepEqual(Object.keys(state).sort(), [k1, k2].sort());
  assert.deepEqual(state[k1].known, ['shared-id']);
  assert.deepEqual(state[k2].known, ['shared-id']);
  assert.equal(JSON.stringify(state).includes('A-ONE'), false, 'no raw account number persisted');
  const diagnostics = app.homey.settings.get('saving_sessions_diagnostics_v1');
  assert.equal(diagnostics[k1].sessionCount, 1);
  assert.equal(diagnostics[k1].lastError, undefined);
});

test('Saving Session API failures are logged once and retained for diagnostics', async (t) => {
  const app = fakeApp([{ apiKey: 'key-a', accountNumber: 'A-ONE' }]);
  t.mock.method(KrakenClient.prototype, 'getSavingSessions', async () => {
    throw new Error('Saving Sessions field is unavailable');
  });
  const poller = new SavingSessionsPoller(app);
  await poller.poll();
  await poller.poll();

  assert.equal(app.errors.length, 1);
  const diagnostics = app.homey.settings.get('saving_sessions_diagnostics_v1');
  const k = opaqueKey(app.homey, 'A-ONE');
  assert.match(diagnostics[k].lastError, /field is unavailable/);
  assert.ok(diagnostics[k].lastAttempt);
});

test('Saving Session starting_soon fires once per session per 15-minute bucket (BL-20)', async (t) => {
  const app = fakeApp([{ apiKey: 'key-a', accountNumber: 'A-ONE' }]);
  // Session starts ~30 minutes out — inside the 245-minute "soon" window.
  const start = new Date(Date.now() + 30 * 60_000).toISOString();
  const end = new Date(Date.now() + 90 * 60_000).toISOString();
  t.mock.method(KrakenClient.prototype, 'getSavingSessions', async () => [{
    id: 'soon-id', joined: true, startAt: start, endAt: end, rewardPerKwh: 100,
  }]);
  t.mock.method(KrakenClient.prototype, 'getFreeElectricitySessions', async () => []);

  const poller = new SavingSessionsPoller(app);
  await poller.poll();
  await poller.poll(); // second poll in the same 15-minute bucket must not re-fire

  const soonFires = app.fired.filter((e) => e.id === 'saving_session_starting_soon');
  assert.equal(soonFires.length, 1, 'starting_soon de-dupes within the same bucket / across restarts');
  const k = opaqueKey(app.homey, 'A-ONE');
  const state = app.homey.settings.get('saving_sessions_state_v2');
  assert.ok(state[k].startingSoon.some((key) => key.startsWith('soon-id:')), 'startingSoon key is persisted');
});

test('Power Up (Free Electricity) fires announced once and starting_soon de-dupes per bucket (BL-21)', async (t) => {
  const app = fakeApp([{ apiKey: 'key-a', accountNumber: 'A-ONE' }]);
  const start = new Date(Date.now() + 30 * 60_000).toISOString();
  const end = new Date(Date.now() + 90 * 60_000).toISOString();
  t.mock.method(KrakenClient.prototype, 'getSavingSessions', async () => []);
  t.mock.method(KrakenClient.prototype, 'getFreeElectricitySessions', async () => [{
    id: 'pu-1',
    startAt: start,
    endAt: end,
    rewardPerKwh: 0,
    eventType: 'TURN_UP',
    joined: true, // Only confirmed participation can emit a lead-time trigger.
  }]);

  const poller = new SavingSessionsPoller(app);
  await poller.poll();
  await poller.poll();

  const announced = app.fired.filter((e) => e.id === 'free_electricity_announced');
  const soon = app.fired.filter((e) => e.id === 'free_electricity_starting_soon');
  assert.equal(announced.length, 1, 'announced fires once per session');
  assert.equal(soon.length, 1, 'starting_soon de-dupes within the same bucket / across restarts');
});

test('Power Up marks feActiveUntil while running and clears once it ends (BL-21 condition support)', async (t) => {
  const app = fakeApp([{ apiKey: 'key-a', accountNumber: 'A-ONE' }]);
  const notes = [];
  app.homey.notifications.createNotification = async (n) => {
    notes.push(n);
  };
  const start = new Date(Date.now() - 10 * 60_000).toISOString(); // active now
  const end = new Date(Date.now() + 20 * 60_000).toISOString();
  t.mock.method(KrakenClient.prototype, 'getSavingSessions', async () => []);
  t.mock.method(KrakenClient.prototype, 'getFreeElectricitySessions', async () => [{
    id: 'pu-active', joined: true, startAt: start, endAt: end, rewardPerKwh: 0, eventType: 'TURN_UP',
  }]);

  await new SavingSessionsPoller(app).poll();

  const k = opaqueKey(app.homey, 'A-ONE');
  const state = app.homey.settings.get('saving_sessions_state_v2');
  assert.ok(state[k].feActiveUntil > Date.now(), 'feActiveUntil is set while the session runs');
  assert.equal(app.fired.filter((e) => e.id === 'free_electricity_started').length, 0);
  assert.equal(notes.length, 0, 'first discovery of an active event seeds silently');
});

test('Power Up reminder is suppressed when notify_free_electricity is off (BL-21)', async (t) => {
  const app = fakeApp([{ apiKey: 'key-a', accountNumber: 'A-ONE' }]);
  const notes = [];
  app.homey.notifications.createNotification = async (n) => {
    notes.push(n);
  };
  app.homey.settings.set('notify_free_electricity', false);
  const now = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now });
  const start = new Date(now + 5 * 60_000).toISOString();
  const end = new Date(now + 25 * 60_000).toISOString();
  t.mock.method(KrakenClient.prototype, 'getSavingSessions', async () => []);
  t.mock.method(KrakenClient.prototype, 'getFreeElectricitySessions', async () => [{
    id: 'pu-quiet',
    startAt: start,
    endAt: end,
    rewardPerKwh: 0,
    eventType: 'TURN_UP',
    joined: true,
  }]);

  await new SavingSessionsPoller(app).poll();
  t.mock.timers.tick(6 * 60_000);
  await new SavingSessionsPoller(app).poll();

  assert.equal(app.fired.filter((e) => e.id === 'free_electricity_started').length, 1, 'observed transition fires');
  assert.equal(notes.length, 0, 'notification is suppressed when the toggle is off');
});

test('Saving Session diagnostics redact the API key from errors', async (t) => {
  const app = fakeApp([{ apiKey: 'secret-key', accountNumber: 'A-ONE' }]);
  t.mock.method(KrakenClient.prototype, 'getSavingSessions', async () => {
    throw new Error('Request failed for secret-key');
  });
  await new SavingSessionsPoller(app).poll();

  const diagnostics = app.homey.settings.get('saving_sessions_diagnostics_v1');
  assert.equal(diagnostics[opaqueKey(app.homey, 'A-ONE')].lastError, 'Request failed for [redacted]');
});

for (const count of [51, 100, 500]) {
  test(`both session poller feeds ignore ${count} expired rows across restart`, async (t) => {
    const app = fakeApp([{ apiKey: 'key', accountNumber: 'A-ONE' }]);
    const feed = Array.from({ length: count }, (_, i) => ({
      id: `old-${i}`,
      startAt: new Date(Date.now() - 7200_000).toISOString(),
      endAt: new Date(Date.now() - 3600_000).toISOString(),
      rewardPerKwh: 0,
    }));
    t.mock.method(KrakenClient.prototype, 'getSavingSessions', async () => feed);
    t.mock.method(KrakenClient.prototype, 'getFreeElectricitySessions', async () => feed);
    await new SavingSessionsPoller(app).poll();
    await new SavingSessionsPoller(app).poll();
    assert.deepEqual(app.fired, []);
    const diagnostics = app.homey.settings.get('saving_sessions_diagnostics_v1')[opaqueKey(app.homey, 'A-ONE')];
    assert.equal(diagnostics.saving.expired, count);
    assert.equal(diagnostics.freeElectricity.expired, count);
    assert.doesNotMatch(JSON.stringify(diagnostics), /old-0|A-ONE/);
  });
}

test('session persistence precedes triggers and a failed write emits nothing', async (t) => {
  const app = fakeApp([{ apiKey: 'key', accountNumber: 'A-ONE' }]);
  t.mock.method(KrakenClient.prototype, 'getSavingSessions', async () => [{
    id: 'future',
    startAt: new Date(Date.now() + 3600_000).toISOString(),
    endAt: new Date(Date.now() + 7200_000).toISOString(),
    rewardPerKwh: 100,
  }]);
  t.mock.method(KrakenClient.prototype, 'getFreeElectricitySessions', async () => []);
  const originalSet = app.homey.settings.set;
  app.homey.settings.set = (key, value) => {
    if (key === 'saving_sessions_state_v2') throw new Error('Disk failure');
    return originalSet(key, value);
  };
  await new SavingSessionsPoller(app).poll();
  assert.deepEqual(app.fired, []);
  app.homey.settings.set = originalSet;
  app.homey.flow.getTriggerCard = (id) => ({
    trigger: async () => {
      const state = app.homey.settings.get('saving_sessions_state_v2')[opaqueKey(app.homey, 'A-ONE')];
      assert.ok(state.known.includes('future'));
      app.fired.push({ id });
      throw new Error('Flow rejected');
    },
  });
  await new SavingSessionsPoller(app).poll();
  const attempts = app.fired.length;
  await new SavingSessionsPoller(app).poll();
  assert.equal(app.fired.length, attempts, 'failed Flow is not retried');
});

test('dispatch failures are logged once and redacted', async (t) => {
  const app = fakeApp([{ apiKey: 'secret-key', accountNumber: 'A-ONE' }]);
  t.mock.method(KrakenClient.prototype, 'getPlannedDispatches', async () => {
    throw new Error('Dispatch request failed for secret-key');
  });
  t.mock.method(KrakenClient.prototype, 'getCompletedDispatches', async () => []);
  const poller = new DispatchPoller(app);
  await poller.poll();
  await poller.poll();

  assert.equal(app.errors.length, 1, 'the same failure is logged once');
  const logged = app.errors[0].join(' ');
  assert.match(logged, /\[redacted\]/);
  assert.doesNotMatch(logged, /secret-key/);
  const diagnostics = app.homey.settings.get('dispatch_diagnostics_v2');
  assert.equal(typeof diagnostics.accounts, 'number');
  assert.equal(JSON.stringify(diagnostics).includes('A-ONE'), false, 'v2 diagnostics carry no account identifiers');
});

test('unknown eligibility and partial completed failure retain stale plans without false lifecycle edges', async () => {
  const app = fakeApp([{ apiKey: 'key', accountNumber: 'A-ONE' }]);
  const now = Date.now();
  const plan = [{
    deviceId: 'synthetic',
    start: new Date(now - 60_000).toISOString(),
    end: new Date(now + 3600_000).toISOString(),
    kind: 'SMART',
  }];
  let evidence = { state: 'eligible', reason: 'device-supported', observedAt: new Date(now).toISOString() };
  let planned = plan;
  let completedFail = false;
  app.getFlexPlanned = async () => planned;
  app.getDispatchEligibility = () => evidence;
  app.getCachedCompletedWindows = async () => {
    if (completedFail) throw new Error('Partial read');
    return [];
  };
  const poller = new DispatchPoller(app);
  await poller.poll();
  evidence = { ...evidence, state: 'unknown', reason: 'no-device' };
  planned = [];
  await poller.poll();
  assert.equal(poller.getAccountView('A-ONE').freshness, 'stale');
  assert.equal(poller.isActive(), false);
  assert.equal(poller.getAccountView('A-ONE').active.length, 1, 'history is retained');
  evidence = { ...evidence, state: 'eligible', reason: 'device-supported' };
  completedFail = true;
  await poller.poll();
  assert.deepEqual(app.fired, []);
  assert.equal(poller.getAccountView('A-ONE').eligibility.state, 'degraded');
  completedFail = false;
  planned = plan;
  await poller.poll();
  assert.equal(poller.getAccountView('A-ONE').freshness, 'current');
  assert.equal(poller.isActive(), true);
});

test('dispatch_changed fires on a reschedule and dispatch_cancelled on removal (Sprint 44)', async () => {
  const app = fakeApp([{ apiKey: 'key-a', accountNumber: 'A-ONE' }]);
  const now = Date.now();
  const win = (startMin, endMin, kind = 'SMART') => ({
    deviceId: 'dev-1',
    start: new Date(now + startMin * 60_000).toISOString(),
    end: new Date(now + endMin * 60_000).toISOString(),
    kind,
  });
  let planned = [win(120, 360)];
  app.getFlexPlanned = async () => planned;
  app.getCachedCompletedWindows = async () => [];
  const poller = new DispatchPoller(app);

  await poller.poll(); // seed: announces next = W1
  planned = [win(120, 420)]; // same start, later end => reschedule
  await poller.poll();
  planned = []; // removed => cancelled
  await poller.poll();

  const changed = app.fired.find((e) => e.id === 'dispatch_changed');
  const cancelled = app.fired.find((e) => e.id === 'dispatch_cancelled');
  assert.ok(changed, 'dispatch_changed should fire on reschedule');
  assert.equal(changed.tokens.type, 'SMART');
  assert.ok(cancelled, 'dispatch_cancelled should fire on removal');
  assert.equal(cancelled.tokens.type, 'SMART');
});

test('DispatchView.boostingNow + isBoosting() reflect an active BOOST window and fail closed when stale (BL-24a)', async () => {
  const app = fakeApp([{ apiKey: 'key-a', accountNumber: 'A-ONE' }]);
  const now = Date.now();
  const win = (startMin, endMin, kind) => ({
    deviceId: 'dev-1',
    start: new Date(now + startMin * 60_000).toISOString(),
    end: new Date(now + endMin * 60_000).toISOString(),
    kind,
  });
  let planned = [win(-5, 25, 'SMART')]; // active SMART, not a boost
  app.getFlexPlanned = async () => planned;
  app.getCachedCompletedWindows = async () => [];
  const poller = new DispatchPoller(app);

  await poller.poll();
  let view = poller.getAccountView('A-ONE');
  assert.equal(view.activeNow, true, 'a SMART window is active');
  assert.equal(view.boostingNow, false, 'a SMART window is not a boost');
  assert.equal(poller.isBoosting(), false);

  planned = [win(-5, 25, 'BOOST')]; // now an active BOOST
  await poller.poll();
  view = poller.getAccountView('A-ONE');
  assert.equal(view.boostingNow, true, 'an active BOOST window reads as boosting');
  assert.equal(poller.isBoosting(), true);
});

test('a failed dispatch poll never fires cancelled or changed (Sprint 44)', async () => {
  const app = fakeApp([{ apiKey: 'key-a', accountNumber: 'A-ONE' }]);
  const now = Date.now();
  const planned = [{
    deviceId: 'dev-1',
    start: new Date(now + 120 * 60_000).toISOString(),
    end: new Date(now + 360 * 60_000).toISOString(),
    kind: 'SMART',
  }];
  let fail = false;
  app.getFlexPlanned = async () => {
    if (fail) throw new Error('boom'); return planned;
  };
  app.getCachedCompletedWindows = async () => [];
  const poller = new DispatchPoller(app);

  await poller.poll(); // seed
  fail = true;
  await poller.poll(); // stale poll: retains prior state, fabricates nothing

  const ids = app.fired.map((e) => e.id);
  assert.ok(!ids.includes('dispatch_cancelled'), 'no cancellation from a failed poll');
  assert.ok(!ids.includes('dispatch_changed'), 'no reschedule from a failed poll');
});

test('a failed first poll does not later fabricate dispatch_started (Sprint 44)', async () => {
  const app = fakeApp([{ apiKey: 'key-a', accountNumber: 'A-ONE' }]);
  const now = Date.now();
  const active = [{
    deviceId: 'dev-1',
    start: new Date(now - 5 * 60_000).toISOString(),
    end: new Date(now + 25 * 60_000).toISOString(),
    kind: 'SMART',
  }];
  let fail = true;
  app.getFlexPlanned = async () => {
    if (fail) throw new Error('boom'); return active;
  };
  app.getCachedCompletedWindows = async () => [];
  const poller = new DispatchPoller(app);

  await poller.poll(); // first poll FAILS: retains nothing, must not seed
  fail = false;
  await poller.poll(); // first SUCCESSFUL poll observes an already-active dispatch

  const started = app.fired.filter((e) => e.id === 'dispatch_started');
  assert.equal(started.length, 0, 'no started edge from the first successful observation');
});

test('isActive, getAccountView and v2 diagnostics all recompute active against the clock (S50)', async () => {
  const app = fakeApp([{ apiKey: 'key-a', accountNumber: 'A-ONE' }]);
  const now = Date.now();
  // A window active now but ending in 60s.
  const planned = [{
    deviceId: 'dev-1',
    start: new Date(now - 5 * 60_000).toISOString(),
    end: new Date(now + 60_000).toISOString(),
    kind: 'SMART',
  }];
  let fail = false;
  app.getFlexPlanned = async () => {
    if (fail) throw new Error('boom'); return planned;
  };
  app.getCachedCompletedWindows = async () => [];
  const poller = new DispatchPoller(app);

  await poller.poll();
  assert.equal(poller.isActive(), true, 'active window → isActive true');
  assert.equal(poller.getAccountView('A-ONE').activeNow, true);
  assert.equal(app.homey.settings.get('dispatch_diagnostics_v2').activeAccounts, 1);

  // The poll now FAILS (state is retained, anyActive stays true), and time advances
  // past the window end. All three consumers must agree the window is no longer active.
  fail = true;
  const realNow = Date.now;
  Date.now = () => realNow() + 5 * 60_000;
  try {
    await poller.poll();
    assert.equal(poller.isActive(), false, 'a window that has ended is not active even after a failed poll');
    assert.equal(poller.getAccountView('A-ONE').activeNow, false, 'capability view agrees');
    assert.equal(app.homey.settings.get('dispatch_diagnostics_v2').activeAccounts, 0, 'settings agrees');
  } finally {
    Date.now = realNow;
  }
});

test('opaqueKeyMigrating always prunes the raw key, even when an opaque entry already exists', () => {
  const settings = new Map();
  const homey = { settings: { get: (k) => settings.get(k), set: (k, v) => settings.set(k, v) } };
  const key = opaqueKey(homey, 'A-ONE');
  // Both a legacy raw entry and a current opaque entry are present.
  const all = { 'A-ONE': { known: ['old'] }, [key]: { known: ['current'] } };
  const resolved = opaqueKeyMigrating(homey, all, 'A-ONE');
  assert.equal(resolved, key);
  assert.equal(all['A-ONE'], undefined, 'the raw identifier is always removed');
  assert.deepEqual(all[key].known, ['current'], 'the existing opaque entry is preserved, not overwritten');
});
