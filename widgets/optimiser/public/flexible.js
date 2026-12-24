'use strict';

// Runs entirely inside the widget. The two scenarios use the identical
// selected load and grid prices, independently, without valuing lost exports.
function flexible(slots, count, energy, options = {}) {
  if (!Number.isInteger(count) || count < 1 || count > 24 || !Number.isFinite(energy) || energy <= 0
    || !Array.isArray(slots) || slots.length < count || slots.length > 50) return null;
  const start = Date.parse(slots[0].start);
  if (!Number.isFinite(start) || start % 1800000 || slots.some((s, i) => (
    Date.parse(s.start) !== start + i * 1800000 || !Number.isFinite(s.price)
  ))) return null;
  const perSlot = energy / count;
  const order = slots.map((_, i) => i);
  const schedule = (indices) => ({
    indices, cost: indices.reduce((sum, i) => sum + slots[i].price * perSlot, 0),
  });
  let continuous = schedule(order.slice(0, count));
  for (let i = 1; i + count <= slots.length; i++) {
    const candidate = schedule(order.slice(i, i + count));
    if (candidate.cost < continuous.cost) continuous = candidate;
  }
  const split = options.interruptible === true ? schedule(order.slice()
    .sort((a, b) => slots[a].price - slots[b].price || a - b)
    .slice(0, count).sort((a, b) => a - b)) : null;
  const { indices } = split || continuous;
  const valid = (v) => Number.isFinite(v) && v >= 0;
  const profile = (p) => Array.isArray(p) && p.length === slots.length && order.every((i) => valid(p[i]));
  let solar = null;
  if (profile(options.solar) && profile(options.demand)) {
    const cost = indices.reduce((sum, i) => {
      const surplus = Math.max(0, options.solar[i] - options.demand[i]);
      return sum + Math.max(0, perSlot - surplus) * slots[i].price;
    }, 0);
    solar = { cost };
  }
  const { stored, reserve, efficiency } = options;
  let battery = null;
  if (valid(stored) && valid(reserve) && Number.isFinite(efficiency) && efficiency > 0 && efficiency <= 100) {
    let available = (Math.max(0, stored - reserve) * efficiency) / 100;
    let cost = 0;
    for (const i of indices.slice().sort((a, b) => slots[b].price - slots[a].price)) {
      const used = slots[i].price > 0 ? Math.min(perSlot, available) : 0;
      available -= used;
      cost += (perSlot - used) * slots[i].price;
    }
    battery = { cost };
  }
  return {
    continuous, split, solar, battery,
  };
}

if (typeof module !== 'undefined') module.exports = { flexible };
