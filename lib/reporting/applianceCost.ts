import { Rate, valueOf } from '../rates';
import { inspectCoverage } from '../pricing/coverage';
import { label } from '../planning/appliance';

export interface Cycle {
  name: string; since: number; at: number; reading: number; energy: number; pence: number;
  tariff: string; incVat: boolean; complete: boolean; plannedPence?: number;
}

export type Sample = { name: string; reading: number; at: string; action: string };

export function recordSample(old: Cycle | undefined, sample: Sample, now: number, rates: Rate[], tariff: string, incVat: boolean): Cycle {
  const { action, reading } = sample;
  const name = label(sample.name);
  if (typeof sample.at !== 'string') throw new Error('Check the sample time.');
  const at = sample.at === 'now' ? now : Date.parse(sample.at);
  const date = sample.at?.slice(0, 10);
  const midnight = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(at) || at > now || now - at > 86400000
    || (sample.at !== 'now' && (!/^\d{4}-\d\d-\d\dT[0-2]\d:[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(sample.at)
      || Number(sample.at.slice(11, 13)) > 23 || !Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== date))
    || !Number.isFinite(reading) || reading < 0 || reading > 1e9 || !tariff) throw new Error('Check the kWh reading and sample time.');
  if (old && at <= old.at) throw new Error('Duplicate or out-of-order appliance reading.');
  if (action === 'start') {
    return {
      name, at, since: at, reading, energy: 0, pence: 0, tariff, incVat, complete: false,
    };
  }
  if (!old || old.complete || old.name !== name || !['update', 'finish'].includes(action)) throw new Error('Start a cycle first.');
  if (old.tariff !== tariff || old.incVat !== incVat) throw new Error('Tariff or VAT changed. Start a new cycle.');
  if (reading < old.reading) throw new Error('Counter reset. Start a new cycle.');
  if (at - old.at > 86400000 || inspectCoverage(rates, old.at, at, incVat).state !== 'complete') {
    throw new Error('Missing or conflicting rate history. Check readings before continuing.');
  }
  // Without subinterval measurements only elapsed-time allocation is defensible.
  const delta = reading - old.reading;
  let { pence } = old;
  for (const r of rates) {
    const start = Math.max(old.at, Date.parse(r.valid_from));
    const end = Math.min(at, r.valid_to === null ? at : Date.parse(r.valid_to));
    if (start < end) pence += valueOf(r, incVat) * delta * ((end - start) / (at - old.at));
  }
  if (!Number.isFinite(pence)) throw new Error('Invalid appliance cost.');
  return {
    ...old, at, reading, energy: old.energy + delta, pence, complete: action === 'finish',
  };
}

export function cycleTokens(c: Cycle) {
  return {
    appliance: c.name,
    since: new Date(c.since).toISOString(),
    sampled: new Date(c.at).toISOString(),
    usage: Number(c.energy.toFixed(5)),
    pence: Number(c.pence.toFixed(4)),
    complete: c.complete,
    basis: `Grid-rate estimate · uniform between readings · VAT ${c.incVat ? 'included' : 'excluded'}`,
  };
}
