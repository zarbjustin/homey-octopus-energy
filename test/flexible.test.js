'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { flexible } = require('../widgets/optimiser/public/flexible');

const slots = [0, 1, 2, 3].map((i) => ({ start: new Date(Date.UTC(2026, 0, 1, 0, i * 30)).toISOString(), price: [10, 30, 5, 20][i] }));

test('default opts: continuous cheapest pair', () => {
  const r = flexible(slots, 2, 2);
  assert.deepEqual(r.continuous, { cost: 25, indices: [2, 3] });
  assert.equal(r.split, null);
  assert.equal(r.solar, null);
  assert.equal(r.battery, null);
});
test('interruptible: split cheaper than continuous', () => {
  const r = flexible(slots, 2, 2, { interruptible: true });
  assert.deepEqual(r.continuous, { cost: 25, indices: [2, 3] });
  assert.deepEqual(r.split, { cost: 15, indices: [0, 2] });
});
test('solar cloudy: partial offset reduces cost', () => {
  const r = flexible(slots, 2, 2, { solar: [0, 0, 2, 0], demand: [1, 1, 1, 1] });
  assert.equal(r.solar.cost, 20);
});
test('solar sunny: full offset zeroes cost', () => {
  const r = flexible(slots, 2, 2, { solar: [0, 0, 2, 2], demand: [1, 1, 1, 1] });
  assert.equal(r.solar.cost, 0);
});
test('solar with interruptible uses split schedule', () => {
  const r = flexible(slots, 2, 2, { interruptible: true, solar: [2, 0, 1, 0], demand: [1, 1, 1, 1] });
  assert.equal(r.solar.cost, 5);
});
test('missing solar profile disables solar', () => {
  const r = flexible(slots, 2, 2, { demand: [1, 1, 1, 1] });
  assert.equal(r.solar, null);
});
test('invalid solar profile disables solar', () => {
  const r = flexible(slots, 2, 2, { solar: [1, 2], demand: [1, 1, 1, 1] });
  assert.equal(r.solar, null);
});
test('battery: discharge on highest-price slot', () => {
  const r = flexible(slots, 2, 2, { stored: 5, reserve: 0, efficiency: 100 });
  assert.deepEqual(r.battery, { cost: 0 });
});
test('battery: reserve limits usable kWh', () => {
  const r = flexible(slots, 2, 2, { stored: 5, reserve: 4, efficiency: 100 });
  assert.equal(r.battery.cost, 5);
});
test('battery: efficiency reduces usable kWh', () => {
  const r = flexible(slots, 2, 2, { stored: 1, reserve: 0, efficiency: 50 });
  assert.equal(r.battery.cost, 15);
});
test('battery: missing params disables battery', () => {
  const r = flexible(slots, 2, 2, { stored: 5, reserve: 0 });
  assert.equal(r.battery, null);
});
test('negative prices are credits', () => {
  const s = [0, 1, 2].map((i) => ({ start: new Date(Date.UTC(2026, 0, 1, 0, i * 30)).toISOString(), price: [-5, 10, 3][i] }));
  const r = flexible(s, 2, 2);
  assert.deepEqual(r.continuous, { cost: 5, indices: [0, 1] });
});
test('tied prices: earliest indices win', () => {
  const s = [0, 1, 2].map((i) => ({ start: new Date(Date.UTC(2026, 0, 1, 0, i * 30)).toISOString(), price: [5, 5, 5][i] }));
  const r = flexible(s, 2, 2);
  assert.deepEqual(r.continuous, { cost: 10, indices: [0, 1] });
});

test('gaps and missing costs disable scheduling. Invalid and absent assumptions only disable their own scenarios', () => {
  assert.equal(flexible([slots[0], slots[2]], 1, 1), null);
  assert.equal(flexible([{ ...slots[0], price: null }], 1, 1), null);
  assert.equal(flexible(slots, 5, 1), null);
  const result = flexible(slots, 2, 2, {
    solar: [1, -1, 1, 1], demand: [0, 0, 0, 0], stored: 1, reserve: 2, efficiency: 90, interruptible: 'false',
  });
  assert.equal(result.split, null);
  assert.equal(result.solar, null);
  assert.equal(result.battery.cost, result.continuous.cost);
});
test('storage never displaces paid-to-import energy and no scenario stacks savings', () => {
  const negative = [{ ...slots[0], price: -10 }, slots[1]];
  const result = flexible(negative, 2, 2, {
    stored: 2, reserve: 0, efficiency: 100, solar: [1, 0], demand: [0, 0],
  });
  assert.equal(result.continuous.cost, 20);
  assert.equal(result.battery.cost, -10);
  assert.equal(result.solar.cost, 30);
});

test('widget disables shifted forecasts independently and keeps profile data outside the request', () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const html = fs.readFileSync('widgets/optimiser/public/index.html', 'utf8');
  const context = vm.createContext({ document: { getElementById: () => ({}) } });
  vm.runInContext(fs.readFileSync('widgets/optimiser/public/flexible.js', 'utf8'), context);
  vm.runInContext(html.split('<script type="text/javascript">')[1].split('</script>')[0], context);
  const fields = {
    solar: { value: '1,1,1,1' },
    demand: { value: '0,0,0,0' },
    stored: { value: '2' },
    reserve: { value: '0' },
    discharge: { value: '90' },
    interruptible: { checked: false },
  };
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
  const calculate = () => context.scenarios({ slots, count: 2, energy: 2 }, clock, fields).join(' ');
  assert.match(calculate(), /With forecast surplus · 0.00p/);
  context.solarStart = 'past';
  assert.match(calculate(), /Solar unavailable.*With storage alone/);
  context.storedStart = 'past';
  assert.match(calculate(), /Storage unavailable/);
  assert.doesNotMatch(context.compare.toString().split('var path')[0], /solar|stored|interruptible|reserve|discharge|demand/);
});
