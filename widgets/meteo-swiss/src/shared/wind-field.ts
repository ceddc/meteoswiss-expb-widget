import { indexAt, type Frame, type Grid } from './weather';

type Vectors = Pick<Frame, 'u' | 'v'>;
export const WIND_TRANSITION_MS = 900;

/** Visual u/v interpolation only; forecast values and timestamps stay discrete. */
export class WindField {
  private from?: Vectors;
  private target?: Frame;
  private key?: string;
  private started = 0;

  get ready(): boolean { return !!this.target; }
  clear(): void { this.from = this.target = undefined; this.key = undefined; }
  private fraction(now: number): number {
    const t = Math.min(1, Math.max(0, (now - this.started) / WIND_TRANSITION_MS));
    return t * t * (3 - 2 * t);
  }
  /** Returns whether existing screen-space trails can be retained. */
  setFrame(frame: Frame, key: string, now: number): boolean {
    if (this.target === frame && this.key === key) return true;
    const continuous = !!this.target && this.key === key && this.target.u.length === frame.u.length;
    let from: Vectors | undefined;
    if (continuous) {
      if (!this.from || this.fraction(now) === 1) from = this.target;
      else {
        const samples = this.target!.u.map((_, index) => this.sample(index, now));
        from = { u: samples.map(value => value?.u ?? null), v: samples.map(value => value?.v ?? null) };
      }
    }
    this.from = from; this.target = frame; this.key = key; this.started = now;
    return continuous;
  }
  sample(index: number, now: number): { u: number; v: number } | null {
    const target = this.target, u = target?.u[index], v = target?.v[index];
    if (u == null || v == null) return null;
    const t = this.from ? this.fraction(now) : 1;
    if (t === 1) return { u, v };
    const fromU = this.from!.u[index], fromV = this.from!.v[index];
    // Do not manufacture vectors across a missing endpoint.
    if (fromU == null || fromV == null) return null;
    return { u: fromU + (u - fromU) * t, v: fromV + (v - fromV) * t };
  }

  /** Bilinear visual sampling between cell centres; never fills missing corners. */
  sampleAt(grid: Grid, lon: number, lat: number, now: number): { u: number; v: number } | null {
    if (indexAt(grid, lon, lat) === null) return null;
    const x = Math.max(0, Math.min(grid.width - 1, (lon - grid.west) / (grid.east - grid.west) * grid.width - .5));
    const y = Math.max(0, Math.min(grid.height - 1, (grid.north - lat) / (grid.north - grid.south) * grid.height - .5));
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(x0 + 1, grid.width - 1), y1 = Math.min(y0 + 1, grid.height - 1);
    const fx = x - x0, fy = y - y0;
    let u = 0, v = 0;
    for (const [index, weight] of [[y0 * grid.width + x0, (1 - fx) * (1 - fy)], [y0 * grid.width + x1, fx * (1 - fy)],
      [y1 * grid.width + x0, (1 - fx) * fy], [y1 * grid.width + x1, fx * fy]]) {
      if (weight === 0) continue;
      const vector = this.sample(index, now);
      if (!vector) return null;
      u += vector.u * weight; v += vector.v * weight;
    }
    return { u, v };
  }
}
