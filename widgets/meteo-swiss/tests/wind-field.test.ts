import { WindField, WIND_TRANSITION_MS } from '../src/shared/wind-field';
import type { Frame } from '../src/shared/weather';

const frame = (u: Array<number | null>, v: Array<number | null>) => ({ u, v } as Frame);
test('interpolates vector components continuously across hours without changing the source frames', () => {
  const field = new WindField(), first = frame([4], [-2]), second = frame([-4], [6]);
  expect(field.setFrame(first, 'run-grid', 0)).toBe(false);
  expect(field.sample(0, 0)).toEqual({ u: 4, v: -2 });
  expect(field.setFrame(second, 'run-grid', 1000)).toBe(true);
  expect(field.sample(0, 1000)).toEqual({ u: 4, v: -2 });
  expect(field.sample(0, 1000 + WIND_TRANSITION_MS / 2)).toEqual({ u: 0, v: 2 });
  expect(field.sample(0, 1000 + WIND_TRANSITION_MS)).toEqual({ u: -4, v: 6 });
  expect(second.u).toEqual([-4]);
});
test('rapid scrubbing starts from the currently displayed vector and resets on another model/run/grid', () => {
  const field = new WindField();
  field.setFrame(frame([0], [4]), 'one', 0);
  field.setFrame(frame([8], [0]), 'one', 1000);
  const current = field.sample(0, 1450);
  expect(field.setFrame(frame([-8], [0]), 'one', 1450)).toBe(true);
  expect(field.sample(0, 1450)).toEqual(current);
  expect(field.setFrame(frame([2], [3]), 'another', 1600)).toBe(false);
  expect(field.sample(0, 1600)).toEqual({ u: 2, v: 3 });
  field.clear(); expect(field.ready).toBe(false); expect(field.sample(0, 2000)).toBeNull();
});
test('does not interpolate across missing endpoints or outside the grid', () => {
  const field = new WindField();
  field.setFrame(frame([null, 4], [1, 2]), 'one', 0);
  field.setFrame(frame([3, null], [1, 2]), 'one', 1000);
  expect(field.sample(0, 1450)).toBeNull(); expect(field.sample(1, 1450)).toBeNull();
  expect(field.sample(0, 1900)).toEqual({ u: 3, v: 1 });
  expect(field.sample(5, 1900)).toBeNull();
});

test('bilinear visual sampling smooths cell boundaries and preserves temporal interpolation', () => {
  const field = new WindField(), grid = { west: 6, east: 8, south: 45, north: 47, width: 2, height: 2 };
  field.setFrame(frame([0, 4, 8, 12], [2, 6, 10, 14]), 'one', 0);
  expect(field.sampleAt(grid, 7, 46, 0)).toEqual({ u: 6, v: 8 });
  expect(field.sampleAt(grid, 6.5, 46.5, 0)).toEqual({ u: 0, v: 2 });
  expect(field.sampleAt(grid, 6, 47, 0)).toEqual({ u: 0, v: 2 });
  expect(field.sampleAt(grid, 7 - .0001, 46, 0)!.u).toBeCloseTo(field.sampleAt(grid, 7 + .0001, 46, 0)!.u, 2);
  field.setFrame(frame([4, 8, 12, 16], [6, 10, 14, 18]), 'one', 1000);
  expect(field.sampleAt(grid, 7, 46, 1450)).toEqual({ u: 8, v: 10 });
  expect(field.sampleAt(grid, 7, 46, Infinity)).toEqual({ u: 10, v: 12 });
});

test('spatial sampling leaves missing cells and locations outside coverage unavailable', () => {
  const field = new WindField(), grid = { west: 6, east: 8, south: 45, north: 47, width: 2, height: 2 };
  field.setFrame(frame([1, null, 3, 4], [1, null, 3, 4]), 'one', 0);
  expect(field.sampleAt(grid, 7, 46, 0)).toBeNull();
  expect(field.sampleAt(grid, 6.5, 46.5, 0)).toEqual({ u: 1, v: 1 });
  for (const [lon, lat] of [[5.9, 46], [8, 46], [7, 45], [7, 47.1]]) expect(field.sampleAt(grid, lon, lat, 0)).toBeNull();
});
