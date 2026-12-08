import type { Manifest } from './weather';

export const FORECAST_HOUR_MS = 3_600_000;
export const POINT_FORECAST_HOURS = 48;
export function forecastWindowStart(now: number): number { return Math.floor(now / FORECAST_HOUR_MS) * FORECAST_HOUR_MS; }
export function forecastWindowEnd(start: number): number { return start + POINT_FORECAST_HOURS * FORECAST_HOUR_MS; }

/** Only hours actually present in this model, optionally limited to the selected location's next two days. */
export function forecastIndices(manifest?: Manifest, start?: number): number[] {
  if (!manifest) return [];
  return manifest.frames.flatMap((frame, index) => {
    const time = Date.parse(frame.validTime);
    return start === undefined || time >= start && time <= forecastWindowEnd(start) ? [index] : [];
  });
}

export function closestForecastIndex(manifest: Manifest, indices: number[], time: number): number | undefined {
  return indices.reduce<number | undefined>((best, index) => best === undefined ||
    Math.abs(Date.parse(manifest.frames[index].validTime) - time) < Math.abs(Date.parse(manifest.frames[best].validTime) - time) ? index : best, undefined);
}
