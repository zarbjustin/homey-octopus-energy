import type { HalfHour } from './dailyReplay';

type Point = { from: string; to: string; intensity: number };
const SLOT = 1800000;

// Match observed forecasts to later consumption without a history request.
// A region change or restart starts a new series.
export class CarbonHistory {
  private region?: number | null;

  private readonly estimates = new Map<number, number>();

  observe(region: number | null, points: Point[], now: number) {
    if (region !== this.region) this.estimates.clear();
    this.region = region;
    const oldest = now - 7 * 86400000;
    for (const time of this.estimates.keys()) if (time < oldest) this.estimates.delete(time);
    const seen = new Set<number>();
    for (const point of points) {
      const from = Date.parse(point.from);
      if (from < now || from > now + 2 * 86400000 || !Number.isFinite(from) || from % SLOT !== 0) continue;
      if (seen.has(from) || Date.parse(point.to) !== from + SLOT || !Number.isFinite(point.intensity) || point.intensity < 0) {
        this.estimates.delete(from);
      } else {
        this.estimates.set(from, point.intensity);
      }
      seen.add(from);
    }
  }

  weighted(region: number | null, rows: HalfHour[]) {
    if (this.region !== region) return null;
    let kWh = 0;
    let grams = 0;
    for (const r of rows) {
      const intensity = this.estimates.get(r.start);
      if (intensity === undefined || r.kWh === null || !Number.isFinite(r.kWh) || r.kWh < 0) return null;
      grams += intensity * r.kWh;
      kWh += r.kWh;
    }
    return kWh > 0 ? grams / kWh : null;
  }
}
