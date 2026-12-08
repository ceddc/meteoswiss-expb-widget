import { color, metrics, type Metric } from '../src/shared/weather';
import { colorRamp, normalizeColorRamps, RAMP_OPTIONS } from '../src/shared/color-ramps';

test('missing, unknown and incompatible saved palettes keep legacy visuals without shared mutation', () => {
  const config = normalizeColorRamps({ wind: 'rdbu', precipitation: 'unknown', temperature: 'puor' });
  expect(config).toEqual({ wind: 'meteo', precipitation: 'meteo', temperature: 'swiss', snow: 'meteo' });
  expect(normalizeColorRamps()).toEqual({ wind: 'meteo', precipitation: 'meteo', temperature: 'meteo', snow: 'meteo' });
  for (const metric of Object.keys(metrics) as Metric[]) {
    expect(colorRamp(metric,'__proto__')).toBe(colorRamp(metric));
    for (const [value,hex] of metrics[metric].stops) expect(color(metric,value)).toEqual([1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)));
  }
  const original = color('wind',50); color('wind',50,'cividis');
  expect(color('wind',50)).toEqual(original); expect(color('wind',50,'viridis')).not.toEqual(original);
});

test('retired selections resolve to the Swiss scale for their original layer', () => {
  const migrated: Array<[Metric, string[]]> = [
    ['temperature', ['rdbu', 'puor']], ['precipitation', ['blues', 'ylgnbu']], ['snow', ['pubu', 'blues']]
  ];
  for (const [metric, oldIds] of migrated) {
    for (const id of oldIds) {
      expect(normalizeColorRamps({ [metric]: id })[metric]).toBe('swiss');
      expect(colorRamp(metric, id)).toBe(colorRamp(metric, 'swiss'));
      expect(RAMP_OPTIONS[metric]).not.toContain(id);
    }
  }
});

test('Swiss map and legend share the physical thresholds and scale the rain windows', () => {
  const wind = colorRamp('wind', 'swiss');
  expect(wind.stops[1]).toEqual([3.6, '#eff4d1']);
  expect(wind.stops.at(-1)).toEqual([100.8, '#b5c9ff']);
  expect(color('wind', 3.6, 'swiss')).toEqual([239, 244, 209]);
  for (const [hours, multiplier] of [[1, 1], [6, 2], [24, 4]] as const) {
    const rain = colorRamp('precipitation', 'swiss', hours);
    expect(rain.stops).toContainEqual([15 * multiplier, '#0570b0']);
    expect(color('precipitation', 15 * multiplier, 'swiss', hours)).toEqual([5, 112, 176]);
    expect(rain.stops.at(-1)![0]).toBe(35 * multiplier);
  }
  const freezing = colorRamp('temperature', 'swiss').stops.find(([value]) => value === 0)!;
  expect(colorRamp('temperature', 'swiss').gradient).toContain(freezing[1] + ' ' + (20 / 55 * 100) + '%');
  expect(color('snow', 800, 'swiss')).toEqual(color('snow', 400, 'swiss'));
});

test('every offered ramp is finite, ordered and reusable without per-render preparation', () => {
  for(const metric of Object.keys(RAMP_OPTIONS) as Metric[]) for(const id of RAMP_OPTIONS[metric]) {
    const ramp=colorRamp(metric,id); expect(colorRamp(metric,id)).toBe(ramp);
    for(let i=0;i<ramp.stops.length;i++) {
      expect(color(metric,ramp.stops[i][0],id).every(value=>Number.isInteger(value)&&value>=0&&value<=255)).toBe(true);
      if(i)expect(ramp.stops[i][0]).toBeGreaterThan(ramp.stops[i-1][0]);
    }
  }
});
