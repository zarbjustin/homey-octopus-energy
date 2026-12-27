import { Rate, valueOf } from '../rates';
import { inspectCoverage } from '../pricing/coverage';
import { finishTime } from './loadAdvice';

const SLOT = 1800000;
const HOUR = SLOT * 2;
export const MAX_ITEMS = 8;
export type Window = { start: number; end: number };
export type ProgrammeInput = { name: string; duration: number; energy: number; by: string; maximum: number };
export type Programme = Omit<ProgrammeInput, 'by'> & { deadline: number };
export type Option = Window & { cost: number };
export type Decision = { unknown?: boolean; reason: string; best: Option | null; first: Option | null };
export type Saved = Programme & { previous: Decision; started?: number; lastChange?: string };

export function label(name: string): string {
  if (typeof name !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N} ._()-]{0,39}$/u.test(name.trim())) {
    throw new Error('Give the appliance a short name (1–40 letters, numbers, spaces or . _ ( ) -).');
  }
  return name.trim();
}

export function programme(input: ProgrammeInput, now: number, zone: string): Programme {
  const { duration, energy, maximum } = input;
  const deadline = finishTime(input.by, zone, now);
  if (!Number.isInteger(duration * 2) || typeof duration !== 'number' || duration < 0.5 || duration > 12
    || !Number.isFinite(energy) || energy <= 0 || energy > 500
    || !Number.isFinite(maximum) || Math.abs(maximum) > 10000
    || !Number.isFinite(deadline) || deadline - now > 25 * HOUR || deadline < Math.ceil(now / SLOT) * SLOT + duration * HOUR) {
    throw new Error('Choose a feasible deadline within 25 hours, a half-hour duration, kWh and a price cap.');
  }
  return {
    name: label(input.name), duration, energy, maximum, deadline,
  };
}

export function blocked(reason: string): Decision {
  return { reason, best: null, first: null };
}

export function unavailable(reason: string): Decision {
  return { ...blocked(reason), unknown: true };
}

export function planProgramme(p: Programme, now: number, rates: Rate[], inc: boolean, avoid: Window[] | null,
  prior?: Option | null): Decision {
  if (now >= p.deadline) return blocked('Deadline passed');
  if (!avoid) return unavailable('Waiting for current Power Down data');
  const duration = p.duration * HOUR;
  if (!Number.isInteger(p.duration * 2) || duration < SLOT || duration > 12 * HOUR
    || !Number.isFinite(p.energy) || p.energy <= 0 || p.energy > 500 || !Number.isFinite(p.maximum)
    || !Number.isFinite(p.deadline) || p.deadline - now > 25 * HOUR) return unavailable('Invalid saved programme');
  // Only retain a previously chosen run. A new plan cannot start partway through a slot.
  const underway = prior && prior.start <= now && now < prior.end && prior.end - prior.start === duration;
  const from = underway ? prior.start : Math.ceil(now / SLOT) * SLOT;
  if (from + duration > p.deadline) return blocked('No complete window left');
  const coverage = inspectCoverage(rates, Math.min(from, now), p.deadline, inc);
  if (coverage.state !== 'complete') return unavailable(coverage.reason);
  const choices: Option[] = [];
  let excluded = false;
  for (let start = from; start + duration <= p.deadline; start += SLOT) {
    if (start < now && start !== prior?.start) continue;
    const end = start + duration;
    if (avoid.some((e) => e.start < end && e.end > start)) {
      excluded = true;
      continue;
    }
    const prices = rates.filter((r) => Date.parse(r.valid_from) < end
      && (r.valid_to === null || Date.parse(r.valid_to) > start));
    if (prices.some((r) => valueOf(r, inc) > p.maximum)) continue;
    const cost = prices.reduce((sum, r) => {
      const elapsed = Math.min(end, r.valid_to === null ? end : Date.parse(r.valid_to)) - Math.max(start, Date.parse(r.valid_from));
      return sum + valueOf(r, inc) * elapsed;
    }, 0) * (p.energy / duration);
    if (!Number.isFinite(cost)) return unavailable('Invalid cost');
    choices.push({ start, end, cost: Number(cost.toFixed(6)) });
  }
  if (!choices.length) return blocked(excluded ? 'No window within the cap outside Power Downs' : 'Above price cap');
  const first = choices[0];
  const best = underway && first.start === prior?.start ? first : choices.reduce((a, b) => (b.cost < a.cost ? b : a));
  let reason = best.start <= now ? 'In the selected window' : 'Scheduled estimate';
  if (prior && prior.start !== best.start) {
    reason = avoid.some((event) => event.start < prior.end && event.end > prior.start)
      ? 'Moved to avoid a joined Power Down' : 'Moved after a price change';
  } else if (prior && prior.cost !== best.cost) reason = 'Updated price for this window';
  return { best, first, reason };
}

export function transition(saved: Saved, decision: Decision, now: number) {
  const before = saved.previous.best;
  const { best } = decision;
  const changed = before?.start !== best?.start || before?.cost !== best?.cost;
  const cheaper = !!(before && best && best.cost < before.cost);
  const elapsed = before && now >= before.start ? before.start : undefined;
  const start = !!(best && before && before.start === best.start && saved.started !== best.start
    && now >= best.start && now < best.start + SLOT && now < best.end);
  return {
    changed,
    cheaper,
    start,
    saved: {
      ...saved,
      previous: decision,
      started: saved.started ?? elapsed,
      lastChange: changed ? decision.reason : saved.lastChange,
    },
  };
}

export function planTokens(p: Programme, d: Decision, now: number) {
  const iso = (t?: number) => (t === undefined ? '' : new Date(t).toISOString());
  return {
    programme: p.name,
    reason: d.reason,
    available: !!d.best,
    active: !!d.best && d.best.start <= now && d.best.end > now,
    start: iso(d.best?.start),
    end: iso(d.best?.end),
    first: iso(d.first?.start),
    deadline: iso(p.deadline),
    cost: d.best ? `${d.best.cost.toFixed(2)}p` : 'Unavailable',
    minutes: d.best ? Math.max(0, Math.ceil((d.best.start - now) / 60000)) : -1,
  };
}
