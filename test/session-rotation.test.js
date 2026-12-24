'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SavingSessionsPoller } = require('../.homeybuild/lib/SavingSessionsPoller.js');

for (const feed of ['getSavingSessions', 'getFreeElectricitySessions']) {
  for (const outcome of ['resolve', 'reject']) {
    test(`session rotation during ${feed} (${outcome}) discards both feeds and preserves siblings`, async () => {
      const settings = new Map();
      const triggers = [];
      const writes = [];
      const entered = Promise.withResolvers();
      const held = Promise.withResolvers();
      const event = {
        id: 'private-event',
        startAt: new Date(Date.now() + 3600000).toISOString(),
        endAt: new Date(Date.now() + 7200000).toISOString(),
        rewardPerKwh: 5,
        joined: true,
      };
      const healthy = { getSavingSessions: async () => [event], getFreeElectricitySessions: async () => [event] };
      let secondReads = 0;
      let current = {
        ...healthy,
        getFreeElectricitySessions: async () => {
          secondReads += 1; return [];
        },
        [feed]: () => {
          entered.resolve(); return held.promise;
        },
      };
      const account = { apiKey: 'key-one', accountNumber: 'synthetic' };
      const sibling = { apiKey: 'key-two', accountNumber: 'sibling' };
      const client = (number) => (number === account.accountNumber ? current : healthy);
      const app = {
        homey: {
          settings: {
            get: (k) => settings.get(k),
            set(k, v) {
              settings.set(k, v); writes.push(k);
            },
          },
          clock: { getTimezone: () => 'UTC' },
          flow: { getTriggerCard: (id) => ({ trigger: async () => triggers.push(id) }) },
        },
        getKrakenClient: (_, number) => client(number),
        isCurrentKrakenClient: (number, value) => value === client(number),
        error: assert.fail,
      };
      const poll = () => {
        const poller = new SavingSessionsPoller(app);
        poller.accounts = () => [account, sibling];
        return poller.poll();
      };
      const delayed = poll();
      await entered.promise;
      current = healthy;
      if (outcome === 'resolve') held.resolve([event]);
      else held.reject(new Error('private failure'));
      await delayed;
      const ledger = () => Object.values(settings.get('saving_sessions_state_v2'));
      const diagnostics = () => Object.values(settings.get('saving_sessions_diagnostics_v1'));
      assert.equal(secondReads, 0);
      assert.equal(writes.filter((k) => k === 'saving_sessions_state_v2').length, 1);
      assert.equal(ledger().length, 1);
      assert.equal(diagnostics().length, 1);
      assert.equal(triggers.length, 4);
      await poll();
      assert.equal(ledger().length, 2);
      assert.equal(triggers.length, 8);
      assert.ok(diagnostics().some((d) => d.history[0].summary.includes('attempted announced')));
      for (let i = 0; i < 8; i += 1) await poll();
      assert.equal(triggers.length, 8);
      assert.ok(diagnostics().every((d) => d.history.length === 2 && d.history[0].summary.includes('already seen')
        && d.history[1].summary.includes('attempted announced')));
      assert.doesNotMatch(JSON.stringify(diagnostics()), /private|key-one|synthetic|sibling/);
    });
  }
}

test('calendar follows latest successful feed only, keeps source age and isolates accounts and restarts', async () => {
  const settings = new Map();
  const triggers = [];
  const now = Date.now();
  const event = {
    id: 'private',
    startAt: new Date(now + 7200000).toISOString(),
    endAt: new Date(now + 10800000).toISOString(),
    joined: false,
    rewardPerKwh: 10,
  };
  let offers = [event];
  const client = {
    getSavingSessions: async (a) => (a === 'one' ? offers : []),
    getFreeElectricitySessions: async () => [event],
  };
  const app = {
    homey: {
      settings: { get: (k) => settings.get(k), set: (k, v) => settings.set(k, v) },
      clock: { getTimezone: () => 'UTC' },
      flow: { getTriggerCard: (id) => ({ trigger: async () => triggers.push(id) }) },
    },
    getKrakenClient: () => client,
    isCurrentKrakenClient: () => true,
    error: assert.fail,
  };
  const create = () => {
    const poller = new SavingSessionsPoller(app);
    poller.accounts = () => ['one', 'two'].map((accountNumber) => ({ accountNumber, apiKey: 'synthetic' }));
    return poller;
  };
  let poller = create();
  await poller.poll();
  const first = poller.getCalendar('one');
  assert.equal(first.saving.events[0].joined, false);
  assert.equal(first.free.events[0].start, first.saving.events[0].start);
  assert.doesNotMatch(JSON.stringify(first), /private|synthetic/);
  assert.deepEqual(poller.getCalendar('two').saving.events, []);
  assert.equal(poller.getCalendar('one', now + 3600000).saving.stale, true);
  assert.deepEqual(poller.getCalendar('one', now + 10800000).saving.events, []);
  offers = [{ ...event, startAt: new Date(now + 8000000).toISOString(), joined: true }];
  await poller.poll();
  assert.deepEqual(poller.getCalendar('one').saving.events, [{ start: now + 8000000, end: now + 10800000, joined: true }]);
  const attempts = triggers.length;
  poller = create();
  assert.equal(poller.getCalendar('one').saving, null);
  await poller.poll();
  assert.equal(triggers.length, attempts);
  offers = [];
  client.getFreeElectricitySessions = async () => {
    throw new Error('unavailable');
  };
  await poller.poll();
  assert.deepEqual(poller.getCalendar('one').saving.events, []);
  assert.equal(poller.getCalendar('one').free.stale, true);
  poller.invalidate('one');
  assert.equal(poller.getCalendar('one').free, null);
});
