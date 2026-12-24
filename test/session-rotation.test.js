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
