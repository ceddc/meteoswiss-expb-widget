import type { Metric, PrecipitationHours } from './weather';

export type ColorRampId = 'swiss' | 'meteo' | 'viridis' | 'cividis';
export type ColorRampConfig = Partial<Record<Metric, ColorRampId>>;
export type ColorStop = [number, string];

export const LEGACY_STOPS: Record<Metric, ColorStop[]> = {
  wind: [[0,'#387ec4'],[10,'#16989b'],[25,'#c6b842'],[45,'#e58b27'],[70,'#d74732'],[100,'#963881']],
  precipitation: [[0,'#e6f2fa'],[.5,'#a7d9ed'],[2,'#55a7d9'],[5,'#3a6dbb'],[10,'#7b4bad'],[25,'#d34c9c']],
  temperature: [[-20,'#625d9e'],[-5,'#5d9fc7'],[5,'#a6d4c5'],[15,'#eddd9a'],[25,'#e89b62'],[35,'#c95b59']],
  snow: [[0,'#f3f5fa'],[5,'#c7dfed'],[25,'#85b7d2'],[50,'#4e86b5'],[100,'#585c9b'],[200,'#8b438b']]
};

export const RAMP_OPTIONS: Record<Metric, readonly ColorRampId[]> = {
  wind: ['swiss', 'meteo', 'viridis', 'cividis'],
  precipitation: ['swiss', 'meteo', 'viridis'],
  temperature: ['swiss', 'meteo', 'cividis'],
  snow: ['swiss', 'meteo', 'cividis']
};

export const RAMP_LABELS: Record<ColorRampId, string> = {
  swiss: 'meteoRampSwiss', meteo: 'meteoRampLegacy', viridis: 'meteoRampViridis', cividis: 'meteoRampCividis'
};

// Wind and hourly rain use the RGB tables from MeteoSwiss/opendata-nwp-demos.
// Wind speeds are converted from m/s to km/h. See MeteoSwiss-palettes-LICENSE.txt.
// Temperature and snow are widget designs informed by the published map legends.
const swissStops: Record<Metric, ColorStop[]> = {
  wind: [
    [0, '#ffffff'], [3.6, '#eff4d1'], [7.2, '#e8f49e'], [10.8, '#aace63'],
    [14.4, '#e2ed16'], [18, '#ffed00'], [21.6, '#ffed82'], [25.2, '#f4d17f'],
    [28.8, '#eda549'], [36, '#e58c3d'], [39.6, '#db7c3d'], [43.2, '#ef073d'],
    [50.4, '#e856a3'], [61.2, '#9b70a8'], [68.4, '#6370f7'], [79.2, '#7f96ff'],
    [90, '#8eb2ff'], [100.8, '#b5c9ff']
  ],
  precipitation: [
    [0, '#ffffff'], [0.1, '#ffffff'], [1, '#edfac2'], [2, '#cdffcd'],
    [4, '#99f0b2'], [6, '#53bd9f'], [9, '#32a696'], [12, '#3296b4'],
    [15, '#0570b0'], [20, '#05508c'], [25, '#0a1f96'], [30, '#2c0246'],
    [35, '#6a2c5a']
  ],
  temperature: [
    [-20, '#895394'], [-10, '#d9dfef'], [-2, '#659bce'], [0, '#dce5b8'],
    [8, '#519953'], [16, '#b5d450'], [24, '#f4c34f'], [30, '#e67e40'], [35, '#b8463b']
  ],
  snow: [
    [0, '#f4f8f7'], [5, '#d4efdf'], [20, '#a1d9be'], [50, '#62b6aa'], [80, '#388fa8'],
    [120, '#286e9e'], [200, '#355082'], [300, '#693d64'], [400, '#742f4a']
  ]
};

// Published Matplotlib Viridis and Cividis samples.
const scientificColors = {
  viridis: '#440154 #472d7b #3b528b #2c728e #21918c #27ad81 #5cc863 #aadc32 #fde725'.split(' '),
  cividis: '#00224e #1a386f #434e6c #61656f #7d7c78 #9a9376 #bbad6d #ddc858 #fee838'.split(' ')
};
const levels = { precipitation: [0,.2,.5,1,2,5,10,15,25], snow: [0,5,10,25,50,75,100,150,200] };

function stopsFor(metric: Metric, id: ColorRampId): ColorStop[] {
  if (id === 'swiss') return swissStops[metric];
  const classic = LEGACY_STOPS[metric];
  if (id === 'meteo') return classic;
  const min = classic[0][0], max = classic.at(-1)![0];
  return scientificColors[id].map((color, i, colors) => [
    metric === 'precipitation' || metric === 'snow' ? levels[metric][i] : min + i / (colors.length - 1) * (max - min), color
  ]);
}

function prepare(metric: Metric, id: ColorRampId, multiplier = 1) {
  const stops: ColorStop[] = stopsFor(metric, id).map(([value, color]) => [value * multiplier, color]);
  const min = stops[0][0], max = stops.at(-1)![0];
  const rgb: Array<[number, number[]]> = stops.map(([value, color]) => [
    value, [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16))
  ]);
  const gradient = `linear-gradient(90deg,${stops.map(([value, color]) => `${color} ${(value - min) / (max - min) * 100}%`).join(',')})`;
  return { stops, rgb, gradient };
}

// Old configuration values are read as the replacement for their own layer.
const retired: Record<Metric, readonly string[]> = {
  wind: [], precipitation: ['blues', 'ylgnbu'], temperature: ['rdbu', 'puor'], snow: ['pubu', 'blues']
};

function selectedRamp(metric: Metric, id?: string): ColorRampId {
  if (id && retired[metric].includes(id)) return 'swiss';
  return RAMP_OPTIONS[metric].includes(id as ColorRampId) ? id as ColorRampId : 'meteo';
}

function prepareOptions(metric: Metric, multiplier = 1) {
  const options = new Map<string, ReturnType<typeof prepare>>();
  for (const id of RAMP_OPTIONS[metric]) options.set(id, prepare(metric, id, multiplier));
  for (const id of retired[metric]) options.set(id, options.get('swiss')!);
  return options;
}

const ramps = {
  wind: prepareOptions('wind'), precipitation: prepareOptions('precipitation'),
  temperature: prepareOptions('temperature'), snow: prepareOptions('snow')
};
const accumulationRamps = { 6: prepareOptions('precipitation', 2), 24: prepareOptions('precipitation', 4) };

export function colorRamp(metric: Metric, id?: string, precipitationHours: PrecipitationHours = 1) {
  const options = metric === 'precipitation' && precipitationHours !== 1 ? accumulationRamps[precipitationHours] : ramps[metric];
  return options.get(id ?? 'meteo') ?? options.get('meteo')!;
}
export function normalizeColorRamps(value?: Readonly<Partial<Record<Metric, string>>>): Record<Metric, ColorRampId> {
  return {
    wind: selectedRamp('wind', value?.wind), precipitation: selectedRamp('precipitation', value?.precipitation),
    temperature: selectedRamp('temperature', value?.temperature), snow: selectedRamp('snow', value?.snow)
  };
}
