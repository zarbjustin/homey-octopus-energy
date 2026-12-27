'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { KrakenClient } = require('../.homeybuild/lib/KrakenClient');
const { normaliseOctoplus } = require('../.homeybuild/lib/octoplus');
const { SavingSessionsPoller } = require('../.homeybuild/lib/SavingSessionsPoller');

const start = Date.parse('2026-12-13T12:00:00Z');
const iso = (at) => new Date(at).toISOString();
function offer(type, id = 'synthetic-event') {
  return {
    id, eventType: type, startAt: iso(start), endAt: iso(start + 3600000), targetRegion: [], tokenCost: 2,
  };
}
function book(event) {
  const { id, ...rest } = event;
  return { ...rest, eventId: id };
}
function fixture(t, accounts = ['one']) {
  t.mock.timers.enable({ apis: ['Date'], now: start - 15 * 60000 });
  const settings = new Map();
  const clients = new Map();
  const attempts = [];
  const rows = {};
  const requests = [];
  for (const a of accounts) {
    rows[a] = { events: [], account: { joinedEvents: [], tokenBalance: 3, signedUpMeterPoint: { regionId: 1 } } };
    const client = new KrakenClient('synthetic');
    client.query = async (q) => {
      requests.push(a);
      assert.match(q, /tokenCost/);
      if (!rows[a]) throw Error('provider unavailable');
      return { savingSessions: rows[a] };
    };
    clients.set(a, client);
  }
  const app = {
    error() {},
    getKrakenClient: (_, a) => clients.get(a),
    isCurrentKrakenClient: (a, client) => clients.get(a) === client,
    homey: {
      settings: { get: (k) => settings.get(k), set: (k, v) => settings.set(k, v) },
      clock: { getTimezone: () => 'Europe/London' },
      flow: { getTriggerCard: (id) => ({ trigger: async () => attempts.push(id) }) },
      notifications: { createNotification: async () => {} },
      __: (k) => k,
    },
  };
  function create() {
    const poller = new SavingSessionsPoller(app);
    poller.accounts = () => accounts.map((accountNumber) => ({ accountNumber, apiKey: 'synthetic' }));
    return poller;
  }
  return {
    app, rows, attempts, create, poller: create(), requests: () => requests.length,
  };
}

for (const [type, prefix, key] of [
  ['TURN_DOWN', 'saving_session', 'saving'],
  ['TURN_UP', 'free_electricity', 'free'],
  ['WEEKEND_HAPPY_HOUR', 'happy_hour', 'happy'],
  ['FUTURE_EVENT', null, null],
]) {
  for (const joined of [true, false]) {
    test(`Octoplus ${type} joined=${joined} uses only the correct event family, including restart`, async (t) => {
      const {
        rows, attempts, poller, create, requests,
      } = fixture(t);
      const event = offer(type);
      rows.one.events = [event];
      if (joined) rows.one.account.joinedEvents = [book(event)];
      await poller.poll();
      assert.equal(requests(), 1);
      assert.deepEqual(attempts, prefix ? [`${prefix}_announced`, ...(joined ? [`${prefix}_starting_soon`] : [])] : []);
      t.mock.timers.tick(16 * 60000);
      await poller.poll();
      assert.equal(requests(), 2);
      assert.deepEqual(attempts.filter((id) => id.endsWith('_started')), joined && prefix ? [`${prefix}_started`] : []);
      for (const k of ['free', 'happy', 'saving']) assert.equal(poller.active(k, 'one'), joined && key === k);
      const restarted = create();
      assert.throws(() => restarted.active('free'));
      const before = attempts.length;
      await restarted.poll();
      assert.equal(attempts.length, before);
      t.mock.timers.tick(60 * 60000);
      await restarted.poll();
      assert.deepEqual(attempts.filter((id) => id.endsWith('_ended')), joined && prefix ? [`${prefix}_ended`] : []);
    });
  }
}

test('a withdrawn Power Up cannot remain active from ledger history or trigger a delayed start', async (t) => {
  const { rows, attempts, poller } = fixture(t);
  const e = offer('TURN_UP');
  rows.one.events = [e];
  rows.one.account.joinedEvents = [book(e)];
  await poller.poll();
  rows.one.events = [];
  t.mock.timers.tick(16 * 60000);
  await poller.poll();
  assert.equal(poller.active('free'), false);
  assert.deepEqual(poller.getCalendar('one').free.events, []);
  assert.ok(!attempts.includes('free_electricity_started'));
});

test('booked-only Happy Hour is distinct from Power Up, even during an overlap', async (t) => {
  const { rows, attempts, poller } = fixture(t);
  const hh = offer('WEEKEND_HAPPY_HOUR', 'synthetic-hh');
  rows.one.events = [offer('TURN_UP')];
  rows.one.account.joinedEvents = [book(hh)];
  await poller.poll();
  t.mock.timers.tick(16 * 60000);
  await poller.poll();
  assert.equal(poller.active('happy'), true);
  assert.equal(poller.active('free'), false);
  assert.equal(poller.getCalendar('one').tokens, 3);
  assert.ok(attempts.includes('happy_hour_started'));
  assert.ok(!attempts.includes('saving_session_announced'));
});

test('account selection, stale snapshot, failed reads and unknown participation fail closed', async (t) => {
  const { rows, poller } = fixture(t, ['one', 'two']);
  const event = offer('TURN_UP');
  rows.one.events = [event];
  rows.two.events = [event];
  rows.one.account.joinedEvents = [book(event)];
  t.mock.timers.tick(16 * 60000);
  await poller.poll();
  assert.throws(() => poller.active('free'), /one Octopus/);
  assert.equal(poller.active('free', 'one'), true);
  assert.equal(poller.active('free', 'two'), false);
  t.mock.timers.tick(12 * 60000);
  rows.one = null;
  delete rows.two.account.joinedEvents;
  await poller.poll();
  assert.throws(() => poller.active('free', 'one'));
  assert.throws(() => poller.active('free', 'two'));
  rows.two.account.joinedEvents = [book(event)];
  t.mock.timers.tick(11 * 60000);
  await poller.poll();
  assert.equal(poller.active('free', 'two'), true);
  t.mock.timers.tick(24 * 60000);
  assert.throws(() => poller.active('free', 'two'));
});

test('conflicting and invalid offers cannot manufacture participation or rewards', () => {
  const e = offer('TURN_UP');
  assert.throws(() => normaliseOctoplus({ events: [e, e] }));
  assert.throws(() => normaliseOctoplus({ events: [e], account: { joinedEvents: [{ ...book(e), eventType: 'TURN_DOWN' }] } }));
  assert.throws(() => normaliseOctoplus({ events: [e], account: { joinedEvents: [{ ...book(e), startAt: iso(start + 1) }] } }));
  assert.throws(() => normaliseOctoplus({ events: [{ ...e, endAt: e.startAt }] }));
  const result = normaliseOctoplus({ events: [e] });
  assert.equal(result.confirmed, false);
  assert.equal(result.sessions[0].rewardPerKwh, null);
  assert.equal(result.tokens, null);
  assert.deepEqual(normaliseOctoplus({ events: [{ ...e, targetRegion: [{ regionId: 'B' }] }] }).sessions, []);
});

test('an amended offer follows its new time and a subsequent withdrawal cancels the scheduled end', async (t) => {
  const {
    rows, attempts, poller, app,
  } = fixture(t);
  app.onOctoplusRefresh = () => {
    throw Error('programme observer not ready');
  };
  const event = offer('TURN_UP');
  rows.one.events = [event];
  rows.one.account.joinedEvents = [book(event)];
  await poller.poll();
  event.startAt = iso(start + 1800000);
  rows.one.account.joinedEvents = [book(event)];
  t.mock.timers.tick(16 * 60000);
  await poller.poll();
  assert.equal(poller.active('free'), false);
  t.mock.timers.tick(30 * 60000);
  await poller.poll();
  assert.equal(poller.active('free'), true);
  assert.equal(attempts.filter((id) => id.endsWith('_started')).length, 1);
  rows.one.events = [];
  t.mock.timers.tick(15 * 60000);
  await poller.poll();
  assert.equal(poller.active('free'), false);
  t.mock.timers.tick(30 * 60000);
  await poller.poll();
  assert.ok(!attempts.some((id) => id.endsWith('_ended')));
});

test('joined history is bounded, identifier-free and never infers credit from an offered reward rate', () => {
  const bookings = Array.from({ length: 12 }, (_, i) => ({
    ...book(offer('TURN_DOWN', `synthetic-${i}`)),
    rewardPerKwhInOctoPoints: 500,
    rewardGivenInOctoPoints: i === 1 ? 0 : null,
    startAt: iso(start - (i + 1) * 3600000),
    endAt: iso(start - i * 3600000),
  }));
  bookings.push(book(offer('TURN_UP', 'future')));
  const { history } = normaliseOctoplus({ events: [], account: { joinedEvents: bookings } }, start);
  assert.equal(history.length, 10);
  assert.deepEqual(history[0], {
    type: 'TURN_DOWN', start: start - 3600000, end: start, points: null,
  });
  assert.equal(history[1].points, 0);
  assert.ok(!JSON.stringify(history).includes('synthetic'));
});

test('legacy active flags cannot emit an end without fresh evidence after upgrade', async (t) => {
  const {
    app, poller, create, rows, attempts,
  } = fixture(t);
  const e = offer('TURN_UP');
  rows.one.events = [e];
  rows.one.account.joinedEvents = [book(e)];
  t.mock.timers.tick(16 * 60000);
  await poller.poll();
  const data = app.homey.settings.get('saving_sessions_state_v2');
  const state = Object.values(data)[0];
  delete state.eligibilityChecked;
  assert.ok(state.feRecords[0].activeObserved);
  t.mock.timers.tick(60 * 60000);
  rows.one.events = [];
  await create().poll();
  assert.ok(!attempts.includes('free_electricity_ended'));
});

test('a missing participation list cannot turn an absent event into a confirmed end', async (t) => {
  const { rows, poller, attempts } = fixture(t);
  const e = offer('TURN_UP');
  rows.one.events = [e];
  rows.one.account.joinedEvents = [book(e)];
  t.mock.timers.tick(16 * 60000);
  await poller.poll();
  assert.equal(poller.active('free'), true);
  rows.one.events = [];
  delete rows.one.account.joinedEvents;
  t.mock.timers.tick(60 * 60000);
  await poller.poll();
  assert.throws(() => poller.active('free'));
  assert.ok(!attempts.includes('free_electricity_ended'));
});
