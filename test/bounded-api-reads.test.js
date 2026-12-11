'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { OctopusClient } = require('../.homeybuild/lib/OctopusClient');
const { KrakenClient } = require('../.homeybuild/lib/KrakenClient');
const { CarbonClient } = require('../.homeybuild/lib/carbon');
const { readJson } = require('../.homeybuild/lib/http');
const { BackgroundRecovery } = require('../.homeybuild/lib/BackgroundRecovery');

const rest = (fetchImpl, accountNumber) => new OctopusClient({ apiKey: 'synthetic', fetchImpl, accountNumber });
const page = (results, next = null, count = results.length) => Response.json({
  count, results, next, previous: null,
});

test('actual bytes determine the JSON limit across UTF-8 chunk boundaries', async () => {
  const bytes = Buffer.from('"£"');
  const chunks = () => new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.subarray(0, 2));
      controller.enqueue(bytes.subarray(2));
      controller.close();
    },
  });
  assert.deepEqual(await readJson(new Response(chunks()), 4), { bytes: 4, value: '£' });
  for (const headers of [{}, { 'Content-Length': '1' }]) {
    await assert.rejects(readJson(new Response(chunks(), { headers }), 3), /byte limit/);
  }
});

test('an excessive declared length or an oversized streamed chunk cancels the unread body', async () => {
  for (const headers of [{}, { 'content-length': '80000' }]) {
    let cancelled = false;
    let pulls = 0;
    const body = new ReadableStream({
      pull(controller) {
        pulls += 1;
        controller.enqueue(new Uint8Array(5));
      },
      cancel() {
        cancelled = true;
      },
    }, { highWaterMark: 0 });
    await assert.rejects(readJson(new Response(body, { headers }), 4), /byte limit/);
    assert.equal(cancelled, true);
    assert.equal(pulls, headers['content-length'] ? 0 : 1);
  }
});

test('all three provider clients reject oversized chunked JSON on their first request', async (t) => {
  for (const [bytes, operation] of [
    [4 * 1024 * 1024, () => rest(fetch).getAccount('A-SYNTHETIC')],
    [2 * 1024 * 1024, () => new KrakenClient('synthetic').post({}, 'query {}', {})],
    [512 * 1024, () => new CarbonClient().getForecast()],
  ]) {
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      calls += 1;
      return new Response(new Uint8Array(bytes + 1));
    });
    await assert.rejects(operation(), /byte limit/);
    assert.equal(calls, 1);
    t.mock.restoreAll();
  }
});

test('a valid consumption backfill accepts a full 25,000-row page plus the following page in order', async () => {
  const start = Date.UTC(2024, 0, 1);
  const record = (n) => ({
    consumption: n / 1000,
    interval_start: new Date(start + n * 1800000).toISOString(),
    interval_end: new Date(start + (n + 1) * 1800000).toISOString(),
  });
  let calls = 0;
  const client = rest(async (url) => {
    calls += 1;
    if (calls === 1) assert.equal(new URL(url).searchParams.get('page_size'), '25000');
    return calls === 1 ? page(Array.from({ length: 25000 }, (_, i) => record(i)), '/more', 25001) : page([record(25000)], null, 25001);
  });
  const rows = await client.consumption('electricity', 'synthetic', 'synthetic', { page_size: 30000 });
  assert.equal(rows.length, 25001);
  assert.deepEqual(rows[0], record(0));
  assert.deepEqual(rows.at(-1), record(25000));
  assert.equal(calls, 2);
  assert.equal(client.getCache.size, 1, 'the full backfill page is not kept in the TTL cache');
});

test('per-page row limits also cover latest rates, which can advertise a much larger history', async () => {
  const client = rest(async () => page(Array(201).fill({}), '/unused', 50000));
  await assert.rejects(client.latestStandardUnitRates('electricity', 'p', 't'), /row safety limit/);
  await assert.rejects(client.latestRegisterUnitRates('night', 'p', 't'), /row safety limit/);
});

test('paginated reads count actual cumulative rows and bytes independently of advertised totals', async () => {
  for (const [rows, expectedCalls] of [[Array(1500).fill(1), 7], [['x'.repeat(3 * 1024 * 1024)], 3]]) {
    let calls = 0;
    const client = rest(async () => {
      calls += 1;
      return page(rows, `/next/${calls}`, 10000);
    });
    await assert.rejects(client.listProducts(), /safety limit|byte limit/);
    assert.equal(calls, expectedCalls);
  }
});

test('REST 429 is handed to scheduled recovery and also gates sibling meters across a key change', async (t) => {
  const now = Date.parse('2026-12-10T12:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const recovery = new BackgroundRecovery();
  const account = 'A-COOLDOWN';
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return calls === 1 ? new Response(null, { status: 429, headers: { 'retry-after': '600' } }) : Response.json({});
  };
  await assert.rejects(rest(fetchImpl, account).get('/first'), (err) => {
    recovery.failure('prices', err);
    return err.status === 429;
  });
  assert.equal(recovery.allowed('prices'), false);
  const rotated = new OctopusClient({ apiKey: 'replacement', accountNumber: account, fetchImpl });
  await assert.rejects(rotated.get('/second'), { status: 429 });
  assert.equal(calls, 1);
  await rest(fetchImpl, 'A-OTHER').get('/third');
  t.mock.timers.tick(600_000);
  assert.equal(recovery.allowed('prices'), true);
  await rotated.get('/second');
  assert.equal(calls, 3);
});

test('Carbon 429 preserves Retry-After across forecast and current reads', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1;
    return calls === 1 ? new Response(null, { status: 429, headers: { 'retry-after': '90' } }) : Response.json({ data: [] });
  });
  const client = new CarbonClient();
  await assert.rejects(client.getCurrent(), /429/);
  t.mock.timers.tick(89999);
  await assert.rejects(client.getForecast(), /429/);
  assert.equal(calls, 1);
  t.mock.timers.tick(1);
  assert.deepEqual(await client.getForecast(), []);
  assert.equal(calls, 2);
});

test('malformed JSON and page envelopes leave the next valid response available immediately', async () => {
  for (const response of [new Response('bad json'), Response.json(null), page([], false), page([], null, -1)]) {
    let calls = 0;
    const client = rest(async () => {
      calls += 1;
      return calls === 1 ? response : page([{ code: 'SYNTHETIC' }]);
    });
    await assert.rejects(client.listProducts(), /invalid JSON|invalid paginated response/);
    assert.equal(client.getCache.size, 0);
    assert.deepEqual(await client.listProducts(), [{ code: 'SYNTHETIC' }]);
    assert.equal(calls, 2);
  }
});
