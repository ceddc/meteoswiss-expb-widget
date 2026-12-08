import { directionFrom, indexAt, speed, type Frame, type Manifest, type Metric } from './weather';

/** Scalar readings only. Never retain a whole forecast grid for each chart hour. */
export interface PointForecastHour {
  frameIndex: number;
  validTime: string;
  wind: number | null;
  direction: number | null;
  temperature: number | null;
  precipitation: number | null;
  precipitation24h?: number | null;
  snow: number | null;
  unavailable: boolean;
}
export interface PointForecast {
  status: 'loading' | 'ready' | 'partial' | 'error' | 'outside';
  manifest?: Manifest;
  hours: PointForecastHour[];
}
export function samplePoint(manifest: Manifest, frameIndex: number, frame?: Frame, lon?: number, lat?: number): PointForecastHour {
  const index = lon === undefined || lat === undefined ? null : indexAt(manifest.grid, lon, lat);
  return sampleValues(manifest, frameIndex, frame && index !== null ? {
    u: frame.u[index], v: frame.v[index], temperature: frame.temperature[index], precipitation: frame.precipitation[index], snow: frame.snow[index]
  } : undefined, !frame);
}
export interface PointValues { u: number | null; v: number | null; temperature: number | null; precipitation: number | null; snow: number | null }
export function sampleValues(manifest: Manifest, frameIndex: number, values?: PointValues, unavailable = !values): PointForecastHour {
  const u = values?.u ?? null, v = values?.v ?? null;
  return { frameIndex, validTime: manifest.frames[frameIndex].validTime,
    wind: speed(u, v), direction: u !== null && v !== null && Math.hypot(u, v) > .1 ? directionFrom(u, v) : null,
    temperature: values?.temperature ?? null, precipitation: values?.precipitation ?? null, snow: values?.snow ?? null, unavailable };
}

/** Sum same-run hourly intervals ending at each displayed forecast time. */
export function withPrecipitationTotals(hours: PointForecastHour[]): PointForecastHour[] {
  return hours.map((hour, index) => {
    const window = index >= 23 ? hours.slice(index - 23, index + 1) : [];
    const end = Date.parse(hour.validTime);
    const complete = window.length === 24 && window.every((item, i) =>
      item.precipitation !== null && Date.parse(item.validTime) === end - (23 - i) * 3_600_000);
    const precipitation24h = complete ? window.reduce((sum, item) => sum + Math.round(item.precipitation! * 100), 0) / 100 : null;
    return { ...hour, precipitation24h };
  });
}

/** Real timestamp spacing; null fields and absent hourly entries break the line. */
export function chartGeometry(hours: PointForecastHour[], metric: Metric) {
  const values = hours.flatMap(hour => hour[metric] === null ? [] : [hour[metric]!]);
  let low = values.length ? Math.min(...values) : 0, high = values.length ? Math.max(...values) : 1;
  if (metric !== 'temperature') low = 0;
  if (low === high) { if (metric === 'temperature') low -= 1; high += 1; }
  const start = Date.parse(hours[0]?.validTime ?? ''), end = Date.parse(hours.at(-1)?.validTime ?? '');
  const xAtTime = (time: number) => 8 + (end > start ? (time - start) / (end - start) : .5) * 284;
  const x = (hour: PointForecastHour) => xAtTime(Date.parse(hour.validTime));
  const y = (value: number) => 44 - (value - low) / (high - low) * 36;
  const paths: string[] = [];
  let path = '', previous = 0;
  for (const hour of hours) {
    const time = Date.parse(hour.validTime), value = hour[metric];
    if (value === null || time - previous > 5_400_000) { if (path) paths.push(path); path = ''; }
    if (value !== null) path += `${path ? ' L' : 'M'}${x(hour).toFixed(2)},${y(value).toFixed(2)}`;
    previous = time;
  }
  if (path) paths.push(path);
  return { low, high, x, xAtTime, y, paths };
}
