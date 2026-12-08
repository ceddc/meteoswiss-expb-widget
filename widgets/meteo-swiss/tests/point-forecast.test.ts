import { chartGeometry, samplePoint } from '../src/shared/point-forecast';
import type { Manifest, Frame } from '../src/shared/weather';

const run = '2026-10-17T08:00:00Z';
const manifest = { grid: { west: 6, east: 8, south: 45, north: 47, width: 2, height: 2 },
  frames: [0,1,2,4].map(hour => ({ hour, validTime: new Date(Date.parse(run) + hour * 3_600_000).toISOString() })) } as Manifest;
const frame = { u: [3,0,0,0], v: [4,0,0,0], temperature: [-2,0,0,0], precipitation: [.4,0,0,0], snow: [0,0,0,0] } as Frame;
test('samples exact grid values, vector speed in km/h and meteorological direction', () => {
  const hour = samplePoint(manifest, 0, frame, 6.5, 46.5);
  expect(hour).toMatchObject({ wind: 18, temperature: -2, precipitation: .4, snow: 0, unavailable: false });
  expect(hour.direction).toBeCloseTo(216.8699);
  expect(samplePoint(manifest, 0, undefined).temperature).toBeNull();
  expect(samplePoint(manifest, 0, frame, 9, 46).snow).toBeNull();
  expect(samplePoint(manifest, 0, { ...frame, u: [null,0,0,0] }, 6.5, 46.5).wind).toBeNull();
});
test('charts use actual time spacing and break on missing values and absent catalogue hours', () => {
  const hours = manifest.frames.map((_, i) => samplePoint(manifest, i, frame, 6.5, 46.5));
  const complete = chartGeometry(hours, 'temperature');
  expect(complete.paths).toHaveLength(2);
  expect(complete.x(hours[1]) - complete.x(hours[0])).toBeCloseTo((complete.x(hours[3]) - complete.x(hours[2])) / 2);
  hours[1].temperature = null;
  expect(chartGeometry(hours, 'temperature').paths).toHaveLength(3);
  const zero = chartGeometry(hours, 'snow');
  expect(zero.low).toBe(0); expect(zero.high).toBe(1); expect(zero.y(0)).toBe(44);
});
