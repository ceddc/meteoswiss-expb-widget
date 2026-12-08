import { color } from '../src/shared/weather';
import { WIND_SPEED_COLORS, windSpeedBand, windTravelPixels, windArrowLength, visibleWindArea } from '../src/shared/wind-style';

test('particle paints use the km/h legend ramp, including real extremes beyond the scale', () => {
  for (const kmh of [0, 10, 25, 45, 70, 100]) {
    expect(WIND_SPEED_COLORS[windSpeedBand(kmh / 3.6)]).toBe(`rgb(${color('wind', kmh).join(',')})`);
  }
  expect(windSpeedBand(1000)).toBe(20);
  expect(WIND_SPEED_COLORS[windSpeedBand(2)]).not.toBe(WIND_SPEED_COLORS[windSpeedBand(20)]);
});

test('stronger wind travels faster and has longer static arrows, with bounded visual extremes', () => {
  expect(windTravelPixels(15) / windTravelPixels(5)).toBeCloseTo(3);
  expect(windArrowLength(15)).toBeGreaterThan(windArrowLength(5));
  expect(windTravelPixels(1000)).toBeLessThanOrEqual(6);
  expect(windArrowLength(1000)).toBeLessThanOrEqual(28);
});

test('rotation preserves the visible particle area and only the part inside the viewport contributes', () => {
  const size = 200;
  const corners = [{ x: -40, y: -30 }, { x: 40, y: -30 }, { x: 40, y: 30 }, { x: -40, y: 30 }];
  for (const degrees of [0, 35, 45, 90, 135]) {
    const angle = degrees * Math.PI / 180;
    const rotated = corners.map(({ x, y }) => ({
      x: 100 + x * Math.cos(angle) - y * Math.sin(angle),
      y: 100 + x * Math.sin(angle) + y * Math.cos(angle)
    }));
    expect(visibleWindArea(rotated, size, size)).toBeCloseTo(4800);
  }
  expect(visibleWindArea(corners, size, size)).toBe(1200);
  expect(visibleWindArea(corners.map(p => ({ x: p.x - size, y: p.y })), size, size)).toBe(0);
  const diamond = [{x: 0, y: -20}, {x: 20, y: 0}, {x: 0, y: 20}, {x: -20, y: 0}];
  expect(visibleWindArea(diamond, size, size)).toBe(200);
});
