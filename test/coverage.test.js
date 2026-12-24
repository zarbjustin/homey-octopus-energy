'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { inspectCoverage, coverageTransition } = require('../.homeybuild/lib/pricing/coverage');

const T = (iso) => new Date(iso).getTime();
const R = (from, to, inc, exc) => ({
  valid_from: from, valid_to: to, value_inc_vat: inc, value_exc_vat: exc,
});

describe('inspectCoverage', () => {
  const now = T('2025-01-01T00:00:00Z');
  const end = T('2025-01-02T00:00:00Z');

  it('complete with single rate covering horizon', () => {
    const r = inspectCoverage([R('2024-12-01T00:00:00Z', '2025-02-01T00:00:00Z', 1.2, 1.0)], now, end, true);
    assert.equal(r.state, 'complete');
    assert.equal(r.gapAt, null);
  });

  it('complete with contiguous unsorted variable durations', () => {
    const rates = [
      R('2025-01-01T12:00:00Z', '2025-01-02T00:00:00Z', 1.5, 1.25),
      R('2025-01-01T00:00:00Z', '2025-01-01T12:00:00Z', 1.2, 1.0),
    ];
    const r = inspectCoverage(rates, now, end, true);
    assert.equal(r.state, 'complete');
    assert.equal(r.gapAt, null);
  });

  it('gap at first missing instant', () => {
    const rates = [
      R('2025-01-01T00:00:00Z', '2025-01-01T06:00:00Z', 1.2, 1.0),
      R('2025-01-01T18:00:00Z', '2025-01-02T00:00:00Z', 1.5, 1.25),
    ];
    const r = inspectCoverage(rates, now, end, true);
    assert.equal(r.state, 'gap');
    assert.equal(r.gapAt, T('2025-01-01T06:00:00Z'));
  });

  it('gap at now when no rate covers start', () => {
    const rates = [R('2025-01-01T12:00:00Z', '2025-01-02T00:00:00Z', 1.5, 1.25)];
    const r = inspectCoverage(rates, now, end, true);
    assert.equal(r.state, 'gap');
    assert.equal(r.gapAt, now);
  });

  it('open-ended null valid_to covers through end', () => {
    const r = inspectCoverage([R('2025-01-01T00:00:00Z', null, 1.2, 1.0)], now, end, true);
    assert.equal(r.state, 'complete');
  });

  it('no projection after finite end', () => {
    const r = inspectCoverage([R('2025-01-01T00:00:00Z', '2025-01-01T12:00:00Z', 1.2, 1.0)], now, end, true);
    assert.equal(r.state, 'gap');
    assert.equal(r.gapAt, T('2025-01-01T12:00:00Z'));
  });

  it('negative and zero valid prices accepted', () => {
    const r = inspectCoverage([R('2025-01-01T00:00:00Z', '2025-01-02T00:00:00Z', -0.5, -0.42)], now, end, true);
    assert.equal(r.state, 'complete');
    const r2 = inspectCoverage([R('2025-01-01T00:00:00Z', '2025-01-02T00:00:00Z', 0, 0)], now, end, true);
    assert.equal(r2.state, 'complete');
  });

  it('overlap in horizon yields unknown', () => {
    const rates = [
      R('2025-01-01T00:00:00Z', '2025-01-01T18:00:00Z', 1.2, 1.0),
      R('2025-01-01T12:00:00Z', '2025-01-02T00:00:00Z', 1.5, 1.25),
    ];
    const r = inspectCoverage(rates, now, end, true);
    assert.equal(r.state, 'unknown');
  });

  it('nonfinite selected price yields unknown', () => {
    const r = inspectCoverage([R('2025-01-01T00:00:00Z', '2025-01-02T00:00:00Z', NaN, 1.0)], now, end, true);
    assert.equal(r.state, 'unknown');
  });

  it('invalid horizon yields unknown', () => {
    const r = inspectCoverage([R('2025-01-01T00:00:00Z', null, 1.2, 1.0)], NaN, end, true);
    assert.equal(r.state, 'unknown');
    const r2 = inspectCoverage([R('2025-01-01T00:00:00Z', null, 1.2, 1.0)], now, now, true);
    assert.equal(r2.state, 'unknown');
  });

  it('empty rates is gap at now', () => {
    const r = inspectCoverage([], now, end, true);
    assert.equal(r.state, 'gap');
    assert.equal(r.gapAt, now);
  });
});

describe('coverageTransition', () => {
  it('initial observation silent', () => {
    assert.deepEqual(coverageTransition(null, true), { last: true, event: null });
    assert.deepEqual(coverageTransition(null, false), { last: false, event: null });
  });

  it('lost event on covered to missing', () => {
    assert.deepEqual(coverageTransition(true, false), { last: false, event: 'lost' });
  });

  it('restored event on missing to covered', () => {
    assert.deepEqual(coverageTransition(false, true), { last: true, event: 'restored' });
  });

  it('no repeated alerts on same state', () => {
    assert.deepEqual(coverageTransition(true, true), { last: true, event: null });
    assert.deepEqual(coverageTransition(false, false), { last: false, event: null });
  });

  it('unknown preserves previous and suppresses event', () => {
    assert.deepEqual(coverageTransition(true, null), { last: true, event: null });
    assert.deepEqual(coverageTransition(false, null), { last: false, event: null });
    assert.deepEqual(coverageTransition(null, null), { last: null, event: null });
  });
});
