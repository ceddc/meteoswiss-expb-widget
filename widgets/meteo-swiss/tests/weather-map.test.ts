import { WeatherMap } from '../src/runtime/weather-map';
import { initialSnapshot, type ForecastSnapshot } from '../src/shared/forecast-store';
import { WIND_SPEED_COLORS, windSpeedColors, windSpeedBand } from '../src/shared/wind-style';
import * as reactiveUtils from 'esri/core/reactiveUtils';

function mockResource(properties = {}) {
  Object.assign(this, properties);
  this.x = this.longitude ?? this.x; this.y = this.latitude ?? this.y;
  this.width = this.xmax - this.xmin; this.height = this.ymax - this.ymin;
  this.isWGS84 = true; this.destroy = jest.fn(); this.addMany = jest.fn(); this.removeAll = jest.fn(); this.add = jest.fn();
  this.load = jest.fn().mockResolvedValue(this);
  this.applyEdits = jest.fn().mockImplementation(async ({ addFeatures = [], updateFeatures = [], deleteFeatures = [] }) => ({
    addFeatureResults: addFeatures.map(feature => ({ objectId: feature.attributes.ObjectID })),
    updateFeatureResults: updateFeatures.map(feature => ({ objectId: feature.attributes.ObjectID })),
    deleteFeatureResults: deleteFeatures.map(feature => ({ objectId: feature.objectId }))
  }));
}
jest.mock('esri/Graphic', () => ({ __esModule: true, default: mockResource, watch: jest.fn().mockReturnValue({ remove: jest.fn() }) }));
// ExB 1.17 maps every esri/* import to the SAME esri-package-mock module.
// One shared constructor mock covers these SDK resources; real rendering is browser-tested.

let renderer: WeatherMap, view: any, originalMatchMedia: typeof window.matchMedia;
const first: ForecastSnapshot = { ...initialSnapshot(), status: 'ready',
  manifest: { run: '2026-10-16T09:00:00Z', grid: { west: 6, east: 8, south: 45, north: 47, width: 2, height: 2 } } as any,
  frame: { run: '2026-10-16T09:00:00Z', validTime: '2026-10-16T09:00:00Z', u: [3,3,3,3], v: [4,4,4,4], temperature: [1,1,1,1], precipitation: [0,0,0,0], snow: [0,0,0,0] } as any };
beforeEach(async () => {
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ clearRect: jest.fn(),
    createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }), putImageData: jest.fn(),
    beginPath: jest.fn(), moveTo: jest.fn(), lineTo: jest.fn(), stroke: jest.fn(), fill: jest.fn(), closePath: jest.fn(),
    save: jest.fn(), restore: jest.fn(), translate: jest.fn(), rotate: jest.fn() })) as any);
  jest.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
  originalMatchMedia = window.matchMedia; window.matchMedia = jest.fn().mockReturnValue({ matches: false });
  const container = document.createElement('div'); document.body.append(container);
  view = { map: { addMany: jest.fn(), add: jest.fn(), remove: jest.fn() }, spatialReference: { isWGS84: true }, container,
    on: jest.fn().mockReturnValue({ remove: jest.fn() }), openPopup: jest.fn().mockResolvedValue(undefined), destroyed: false };
  (reactiveUtils.watch as jest.Mock).mockClear();
  renderer = new WeatherMap(view, { clipToSwitzerland: false, isActive: () => true, onPoint: jest.fn(), onStation: jest.fn(), onPopupDismiss: jest.fn(), popupContainer: document.createElement('div'), onError: jest.fn() });
  renderer.update(first);
  await Promise.resolve();
});
afterEach(() => { renderer?.dispose(); document.body.replaceChildren(); window.matchMedia = originalMatchMedia; jest.restoreAllMocks(); });

test('hour loading and completion retain trails and reuse the existing raster layer', async () => {
  const clear = jest.spyOn(renderer as any, 'clearWind'), layer = (renderer as any).raster;
  const loading = { ...first, frameIndex: 1, frame: undefined, status: 'loading-frame' as const };
  renderer.update(loading);
  expect(clear).not.toHaveBeenCalled(); expect((renderer as any).raster).toBe(layer);
  renderer.update({ ...loading, status: 'ready', frame: { ...first.frame!, u: [-3,-3,-3,-3] } });
  await Promise.resolve();
  expect(clear).not.toHaveBeenCalled(); expect((renderer as any).raster).toBe(layer);
  expect(layer.destroy).not.toHaveBeenCalled(); expect(view.map.add).toHaveBeenCalledTimes(1);
  expect((renderer as any).rasterSource.elements).toHaveLength(1);
});
test('errors and model changes clear stale wind, and dispose removes both canvases', () => {
  const clear = jest.spyOn(renderer as any, 'clearWind');
  renderer.update({ ...first, status: 'frame-error', frame: undefined });
  expect(clear).toHaveBeenCalled(); expect((renderer as any).windField.ready).toBe(false);
  renderer.update(first); clear.mockClear();
  renderer.update({ ...first, model: 'ch2' }); expect(clear).toHaveBeenCalled();
  expect(view.container.querySelectorAll('canvas')).toHaveLength(2);
  renderer.dispose(); expect(view.container.querySelectorAll('canvas')).toHaveLength(0);
});

test('wind particles and arrows are immediately hidden and never sampled on other layers', () => {
  const field = jest.spyOn((renderer as any).windField, 'sampleAt');
  view.width = 200; view.height = 150; view.stationary = true;
  for (const windMode of ['particles', 'arrows', 'both'] as const) for (const metric of ['precipitation', 'temperature', 'snow'] as const) {
    renderer.update({ ...first, metric, windMode });
    for (const canvas of view.container.querySelectorAll('canvas')) expect(canvas.style.display).toBe('none');
    (renderer as any).animate(2000); expect(field).not.toHaveBeenCalled();
  }
  renderer.update(first);
  for (const canvas of view.container.querySelectorAll('canvas')) expect(canvas.style.display).toBe('');
});

test('changing layer while an hour loads removes the previous layer colour raster', () => {
  const layer = (renderer as any).raster;
  renderer.update({ ...first, frame: undefined, status: 'loading-frame', metric: 'temperature' });
  expect((renderer as any).raster).toBeUndefined(); expect(layer.destroy).toHaveBeenCalledTimes(1);
  expect((renderer as any).windField.ready).toBe(true);
});

test('a selected free point has a persistent popup-enabled graphic across hours and popup dismissal', () => {
  const marker = (renderer as any).marker, point = { lon: 6.9, lat: 47 };
  renderer.update({ ...first, point, popupOpen: true });
  expect(marker.add).toHaveBeenLastCalledWith(expect.objectContaining({ geometry: expect.objectContaining({ longitude: 6.9, latitude: 47 }) }));
  const feature = marker.add.mock.calls.at(-1)[0];
  expect(feature.popupTemplate.content({ graphic: feature })).toBe((renderer as any).options.popupContainer);
  marker.removeAll.mockClear(); renderer.update({ ...first, point, frameIndex: 1, popupOpen: false });
  expect(marker.removeAll).not.toHaveBeenCalled();
  expect(view.openPopup).toHaveBeenCalledTimes(1);
  feature.layer=marker;
  (reactiveUtils.watch as jest.Mock).mock.calls[0][1]([true,feature]);
  expect((renderer as any).options.onPoint).toHaveBeenLastCalledWith(6.9, 47, feature);
});

test('ordinary map clicks leave native popups alone; new free-point selection requires its button', async () => {
  const click = view.on.mock.calls[0][1], options = (renderer as any).options;
  view.hitTest = jest.fn().mockResolvedValue({ results: [] });
  renderer.update({ ...first, showStations: true });
  const event = { mapPoint: { longitude: 7, latitude: 46, spatialReference: { isWGS84: true } } };
  click(event); await Promise.resolve();
  expect(view.hitTest).not.toHaveBeenCalled(); expect(options.onPoint).not.toHaveBeenCalled(); expect(options.onStation).not.toHaveBeenCalled();
  renderer.update({ ...first, showStations: true, inspecting: true });
  click(event); await Promise.resolve();
  expect(options.onPoint).toHaveBeenCalledWith(7, 46);
  renderer.update({ ...first, showStations: true });
  click(event); await Promise.resolve(); expect(options.onPoint).toHaveBeenCalledTimes(1);
});

test('cancelling inspection while a station hit test waits cannot select a station', async () => {
  const click = view.on.mock.calls[0][1], options = (renderer as any).options;
  let finish: (result: any) => void;
  view.hitTest = jest.fn().mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const station = { id: 'NEU' } as any;
  renderer.update({ ...first, showStations: true, inspecting: true, stations: [station] });
  click({ mapPoint: { longitude: 7, latitude: 46, spatialReference: { isWGS84: true } } });
  renderer.update({ ...first, showStations: true, inspecting: false, stations: [station] });
  finish!({ results: [{ type: 'graphic', graphic: { attributes: { stationId: 'NEU' } } }] });
  await Promise.resolve(); expect(options.onStation).not.toHaveBeenCalled(); expect(options.onPoint).not.toHaveBeenCalled();
});

test('popup-enabled station features use the native template on every click, including during playback', async () => {
  const layer=(renderer as any).observed, options = (renderer as any).options;
  const station = { id: 'KLO', name: 'Zurich', lon: 8.5, lat: 47.4, time: first.manifest!.run, wind: 12, temperature: 15 } as any;
  const feature = { attributes: { stationId: 'KLO', ObjectID: 1 } };
  renderer.update({ ...first, stations: [station], showStations: true, inspecting: false });
  expect(layer.popupEnabled).toBe(true);
  expect(layer.popupTemplate.content({graphic:feature})).toBe(options.popupContainer);
  (feature as any).layer=layer;
  const popupChanged=(reactiveUtils.watch as jest.Mock).mock.calls[0][1];
  popupChanged([true,feature]);
  renderer.update({ ...first, stations: [station], showStations: true, inspecting: false, frameIndex: 1, playing: true });
  popupChanged([false,feature]); popupChanged([true,feature]); popupChanged([true,feature]);
  expect(options.onStation).toHaveBeenCalledTimes(3);
  expect(options.onStation).toHaveBeenCalledWith(station, feature); expect(options.onPoint).not.toHaveBeenCalled();
  expect(view.openPopup).not.toHaveBeenCalled();
  options.canSelectStation = () => false; options.onStation.mockClear(); popupChanged([true,feature]);
  expect(options.onStation).not.toHaveBeenCalled();
});

test('station layer has real feature fields and refreshes its attributes with client-side edits', async () => {
  const layer = (renderer as any).observed;
  const station = { id: 'KLO', name: 'Zurich', lon: 8.5, lat: 47.4, time: first.manifest!.run, wind: 12, temperature: 15, precipitation: .4, direction: 180, gust: 20, altitude: 426 };
  renderer.update({ ...first, stations: [station], showStations: true });
  for (let i = 0; i < 6; i++) await Promise.resolve();
  expect(layer.objectIdField).toBe('ObjectID'); expect(layer.geometryType).toBe('point');
  expect(layer.fields.map(field => field.name)).toContain('measuredAt');
  expect(layer.applyEdits).toHaveBeenCalledWith(expect.objectContaining({ addFeatures: [expect.objectContaining({ attributes: expect.objectContaining({ ObjectID: 1, stationId: 'KLO', temperature: 15, precipitation: .4 }) })] }));
  renderer.update({ ...first, stations: [{ ...station, temperature: 16 }], showStations: true });
  for (let i = 0; i < 6; i++) await Promise.resolve();
  expect(layer.applyEdits.mock.calls.at(-1)[0].updateFeatures[0].attributes.temperature).toBe(16);
  expect(layer.applyEdits.mock.calls.at(-1)[0].addFeatures).toHaveLength(0);
});

function prepareAnimation(speed: number, zoom: number) {
  view.width = 200; view.height = 150; view.stationary = true;
  for (const canvas of view.container.querySelectorAll('canvas')) { canvas.width = view.width; canvas.height = view.height; }
  view.toMap = ({ x, y }) => ({ longitude: 6 + x / (100 * zoom), latitude: 47 - y / (100 * zoom), spatialReference: { isWGS84: true } });
  view.toScreen = point => ({ x: (point.longitude - 6) * 100 * zoom, y: (47 - point.latitude) * 100 * zoom });
  (renderer as any).windField.sampleAt = jest.fn().mockReturnValue({ u: speed, v: 0 });
  const particle = { x: .5, y: .5, age: 10, speed: 0, band: 0, path: [{ x: 98, y: 75 }, { x: 100, y: 75 }] };
  (renderer as any).particles = [particle]; (renderer as any).lastAnimation = 967;
  return particle;
}

test('particle movement distinguishes wind speed even when the host map zoom changes', () => {
  const distances: number[] = [];
  for (const zoom of [1, 10]) {
    const slow = prepareAnimation(5, zoom); (renderer as any).animate(1000);
    const fast = prepareAnimation(15, zoom); (renderer as any).animate(1000);
    distances.push((slow.x - .5) * view.width);
    expect((fast.x - .5) / (slow.x - .5)).toBeCloseTo(3);
    expect(slow.y).toBeCloseTo(.5); expect(fast.y).toBeCloseTo(.5);
  }
  expect(distances[0]).toBeCloseTo(distances[1]);
});

test('trails, heads and reduced-motion arrows use the same speed paint', () => {
  prepareAnimation(15, 1);
  const context = (renderer as any).context, heads = (renderer as any).headContext, paints: string[] = [], fills: string[] = [];
  context.stroke.mockImplementation(() => { paints.push(context.strokeStyle); });
  heads.fill.mockImplementation(() => { fills.push(heads.fillStyle); });
  const expected = WIND_SPEED_COLORS[windSpeedBand(15)];
  (renderer as any).animate(1000);
  expect(paints).toContain(expected); expect(fills).toContain(expected);
  paints.length = 0; fills.length = 0;
  renderer.update({ ...first, windMode: 'arrows' }); (renderer as any).animate(1033);
  expect(paints).toContain(expected); expect(fills).toHaveLength(0);
  paints.length = 0;
  renderer.update(first); (renderer as any).reducedMotion.matches = true; (renderer as any).animate(1066);
  expect(paints).toContain(expected); expect(fills).toHaveLength(0);
});

test('a changed wind ramp recolors raster, trails, heads and arrows without replacing the frame', () => {
  const raster=jest.spyOn(renderer as any,'renderRaster');
  const state={...first,colorRamps:{wind:'cividis' as const}};
  renderer.update(state); expect(raster).toHaveBeenCalledWith(state);
  prepareAnimation(15,1);
  const context=(renderer as any).context,heads=(renderer as any).headContext,paints:string[]=[],fills:string[]=[];
  context.stroke.mockImplementation(()=>paints.push(context.strokeStyle)); heads.fill.mockImplementation(()=>fills.push(heads.fillStyle));
  const expected=windSpeedColors('cividis')[windSpeedBand(15)];
  (renderer as any).animate(1000); expect(paints).toContain(expected); expect(fills).toContain(expected);
  paints.length=0; renderer.update({...state,windMode:'arrows'}); (renderer as any).animate(1033); expect(paints).toContain(expected);
});

test('a palette change while an hour loads removes the old incompatible raster color', () => {
  const layer=(renderer as any).raster;
  renderer.update({...first,frame:undefined,status:'loading-frame',colorRamps:{wind:'viridis'}});
  expect(layer.destroy).toHaveBeenCalled(); expect((renderer as any).raster).toBeUndefined();
  expect((renderer as any).windColors).toBe(windSpeedColors('viridis'));
});

test('admin station-only removes the raster and stops wind scheduling; forecast-only hides station features', () => {
  const layer=(renderer as any).raster,cancel=jest.spyOn(window,'cancelAnimationFrame');
  renderer.update({...first,displayMode:'stations'});
  expect(layer.destroy).toHaveBeenCalled(); expect((renderer as any).raster).toBeUndefined(); expect((renderer as any).animation).toBe(0); expect(cancel).toHaveBeenCalled();
  expect(view.container.querySelector('.meteo-wind-canvas').style.display).toBe('none');
  const writes=jest.spyOn(renderer as any,'updateStations');
  renderer.update({...first,displayMode:'forecast',showStations:true,stations:[{id:'test'} as any]});
  expect((renderer as any).observed.visible).toBe(false); expect(writes).not.toHaveBeenCalled(); expect((renderer as any).animation).not.toBe(0);
});
