import { closestForecastIndex, forecastIndices, forecastWindowEnd, forecastWindowStart } from '../src/shared/forecast-window';
import type { Manifest } from '../src/shared/weather';

const start = Date.parse('2026-10-17T07:00:00Z');
const catalogue = (hours: number[]) => ({ frames: hours.map(hour => ({ validTime: new Date(start + hour * 3_600_000).toISOString() })) } as Manifest);

test('the selected location has 49 real hourly steps from this hour to 48 hours later', () => {
  const manifest = catalogue(Array.from({ length: 97 }, (_, i) => i - 24));
  const window = forecastWindowStart(Date.parse('2026-10-17T07:37:00Z'));
  expect(window).toBe(start); expect(forecastWindowEnd(window)).toBe(Date.parse('2026-10-19T07:00:00Z'));
  const indices = forecastIndices(manifest, window);
  expect(indices).toHaveLength(49); expect(indices[0]).toBe(24); expect(indices.at(-1)).toBe(72);
  expect(closestForecastIndex(manifest, indices, start + 25 * 3_600_000)).toBe(49);
});

test('gaps, partial horizons and expired catalogues never manufacture hours', () => {
  expect(forecastIndices(catalogue([-1, 0, 2, 7, 49]), start)).toEqual([1, 2, 3]);
  expect(forecastIndices(catalogue([-3, -2, -1]), start)).toEqual([]);
  expect(closestForecastIndex(catalogue([-1]), [], start)).toBeUndefined();
  expect(forecastIndices(catalogue([-1, 0, 49]))).toEqual([0, 1, 2]);
});
