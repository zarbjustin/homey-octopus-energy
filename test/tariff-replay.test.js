'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { replayTariffs } = require('../.homeybuild/lib/reporting/tariffReplay');
const { ukDay } = require('../.homeybuild/lib/reporting/dailyReplay');

const now = new Date('2026-03-30T11:00Z');
const switchAt = ukDay(now, -1).start;
const iso = (t) => new Date(t).toISOString();
function fixture() {
  const calls = [];
  const options = {
    now,
    days: 2,
    ending: 1,
    account: 'synthetic',
    mpan: 'private',
    serial: 'meter',
    tariff: 'E-1R-GO-26-B',
    incVat: true,
    isNight: (at) => Date.parse(at) < ukDay(now, -2).start + 3600000,
    check() {},
  };
  const agreements = [
    { tariff_code: 'E-2R-OLD-B', valid_from: null, valid_to: iso(switchAt) },
    { tariff_code: options.tariff, valid_from: iso(switchAt), valid_to: null },
  ];
  const point = { mpan: 'private', meters: [{ serial_number: 'meter' }], agreements };
  const rates = (value) => [{
    valid_from: iso(0), valid_to: null, value_inc_vat: value, value_exc_vat: value / 1.05,
  }];
  const records = Array.from({ length: 94 }, (_, i) => {
    const t = ukDay(now, -2).start + i * 1800000;
    return { interval_start: iso(t), interval_end: iso(t + 1800000), consumption: 1 };
  });
  const client = {
    getAccount: async () => ({ number: 'synthetic', properties: [{ electricity_meter_points: [point] }] }),
    consumption: async (fuel, mpan, meter, window) => {
      calls.push('usage');
      assert.equal(window.period_to, iso(ukDay(now, 0).start));
      return records;
    },
    listProducts: async () => ['INTELLI-GO-26', 'GO-26', 'SILVER-25', 'COSY-26', 'AGILE-FLEX-25', 'GO-27']
      .map((code) => ({ code, direction: code === 'GO-27' ? 'EXPORT' : 'IMPORT', available_to: null })),
    tariffCodeForProduct: async (code, fuel, region) => {
      assert.equal(region, 'B');
      calls.push(code);
      return `E-1R-${code}-B`;
    },
    standardUnitRates: async (_, code) => {
      calls.push(`rates-${code}`);
      if (code === 'AGILE-FLEX-25') return [{ ...rates(-50)[0], valid_to: iso(switchAt) }];
      return rates({ 'GO-26': 10, 'COSY-26': 7, 'SILVER-25': 1 }[code]);
    },
    standingCharges: async (_, code) => (code === 'SILVER-25' ? [] : rates(50)),
    registerUnitRates: async (register) => rates(register === 'day' ? 20 : 2),
  };
  return {
    client, options, calls, records, agreements,
  };
}

test('tariff replay uses the account agreement per day and compares the same usage across the spring switch', async () => {
  const { options, client, calls } = fixture();
  const result = await replayTariffs(client, options);
  const [base, go, agile, tracker, cosy] = result.results;
  assert.equal(base.total, 46 * 20 + 4 + 46 * 10 + 100);
  assert.equal(go.total, 1040);
  assert.equal(agile.total, null);
  assert.equal(result.matched[0].measured, 48);
  assert.equal(result.matched[0].savingOnGo, -60 * 48);
  assert.equal(result.matched[1].slots, 46);
  assert.equal(result.matched[1].savingOnGo, null);
  assert.equal(agile.priceCoverage, 51.06);
  assert.equal(tracker.total, null);
  assert.equal(cosy.total, 758);
  assert.equal(result.best, 'Cosy');
  assert.equal(result.saving, (base.total - cosy.total) / 100);
  assert.deepEqual(calls.filter((v) => v === 'rates-GO-26'), ['rates-GO-26']);
  assert.equal(calls.filter((v) => v === 'usage').length, 1);
  assert.doesNotMatch(JSON.stringify(result), /synthetic|private|meter|INTELLI|GO-27/);
});
test('missing usage excludes all offers. An ambiguous agreement suppresses the winner even with complete offers', async () => {
  const {
    options, client, records, agreements,
  } = fixture();
  const missing = records.pop();
  const gap = await replayTariffs(client, options);
  assert.ok(gap.results.every((r) => r.total === null && r.usageCoverage === 98.93));
  assert.equal(gap.best, '');
  records.push(missing);
  agreements[0].valid_to = iso(switchAt + 1800000);
  const overlap = await replayTariffs(client, options);
  assert.equal(overlap.best, '');
  assert.equal(overlap.saving, null);
  assert.equal(overlap.results[1].total, 1040);
});
test('replay aborts on a throttle or replaced client and rejects invalid bounds before reads', async () => {
  const { options, client, calls } = fixture();
  await assert.rejects(replayTariffs(client, { ...options, days: 32 }), /1–31/);
  client.registerUnitRates = async () => {
    throw Object.assign(new Error('deferred'), { status: 429 });
  };
  await assert.rejects(replayTariffs(client, options), /deferred/);
  assert.deepEqual(calls, ['usage']);
  client.getAccount = async () => {
    options.check = null;
    throw new Error('old response');
  };
  const check = () => {
    if (!options.check) throw new Error('superseded');
  };
  await assert.rejects(replayTariffs(client, { ...options, check }), /superseded/);
  assert.deepEqual(calls, ['usage']);
});
