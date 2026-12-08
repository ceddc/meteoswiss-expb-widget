import fetchMock from 'jest-fetch-mock';
import { ForecastStore } from '../src/shared/forecast-store';
import { displayMode, normalizeDataUrl } from '../src/shared/config-validation';
import type { Manifest, Frame } from '../src/shared/weather';
import { forecastIndices } from '../src/shared/forecast-window';
import * as weather from '../src/shared/weather';
import type { PointTile } from '../src/shared/point-tiles';

const run = '2026-10-16T09:00:00Z';
const manifest: Manifest = { schemaVersion: 1, source: 'MeteoSwiss', model: 'ICON-CH1', run, generatedAt: run, member: 'control',
  grid: { west: 6, east: 8, south: 45, north: 47, width: 2, height: 2 },
  frames: [0, 1].map(hour => ({ hour, validTime: `2026-10-16T${String(hour + 9).padStart(2, '0')}:00:00Z`, path: `run/${String(hour).padStart(3, '0')}.json` })) };
const frame = (hour: number): Frame => ({ run, hour, validTime: manifest.frames[hour].validTime, u: [3, 0, null, 0], v: [4, 0, null, 0],
  temperature: [10, 0, null, 1], precipitation: [null, 0, 1, 2], snow: [0, null, 1, 2] });
let store: ForecastStore;
beforeEach(() => { fetchMock.resetMocks(); jest.spyOn(Date, 'now').mockReturnValue(Date.parse(run)); store = new ForecastStore('https://example.test/data/', 'wind', jest.fn()); });
afterEach(() => { store.dispose(); jest.restoreAllMocks(); jest.useRealTimers(); });
async function load() { fetchMock.mockResponseOnce(JSON.stringify(manifest)).mockResponseOnce(JSON.stringify(frame(0))); await store.loadModel(); }

test('loads a consistent run, selects the closest hour and reuses cached frames', async () => {
  await load(); expect(store.snapshot.status).toBe('ready'); expect(store.snapshot.frame?.hour).toBe(0);
  expect(fetchMock.mock.calls[0][0]).toBe('https://example.test/data/ch1.json');
  await store.selectFrame(0); expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('each layer retains its opacity and live admin edits do not reload data', async () => {
  store.dispose(); store=new ForecastStore('https://example.test/data/','wind',jest.fn(),{layerOpacity:{wind:80,precipitation:20}});
  await load(); const originalFrame=store.snapshot.frame,calls=fetchMock.mock.calls.length;
  expect(store.snapshot.opacity).toBe(80);
  store.setOpacity(65); store.setMetric('precipitation'); expect(store.snapshot.opacity).toBe(20);
  store.setOpacity(0); store.setMetric('wind'); expect(store.snapshot.opacity).toBe(65);
  store.setLayerOpacity({wind:100,precipitation:0,snow:90}); expect(store.snapshot.opacity).toBe(100);
  store.setMetric('snow'); expect(store.snapshot.opacity).toBe(90);
  store.setOpacity(NaN); expect(store.snapshot.opacity).toBe(90);
  expect(store.snapshot.frame).toBe(originalFrame); expect(fetchMock.mock.calls).toHaveLength(calls);
  store.setLayerOpacity({wind:-5,precipitation:500,temperature:NaN,snow:Infinity});
  expect(store.snapshot.layerOpacity).toEqual({wind:0,precipitation:100,temperature:45,snow:45});
});

test('palette updates preserve loaded frames and independent point samples without requests', async () => {
  await load(); await store.selectPoint(6.5,46.5);
  const originalFrame=store.snapshot.frame,originalPoint=store.snapshot.point,calls=fetchMock.mock.calls.length;
  store.setColorRamps({wind:'viridis'});
  expect(store.snapshot.colorRamps?.wind).toBe('viridis'); expect(store.snapshot.frame).toBe(originalFrame); expect(store.snapshot.point).toBe(originalPoint);
  await store.selectFrame(0); expect(fetchMock.mock.calls).toHaveLength(calls);
});

test('station-only startup skips map grids while independent point forecasts remain available', async () => {
  store.dispose(); store=new ForecastStore('https://example.test/data/','wind',jest.fn(),{displayMode:'stations'});
  const stations=jest.spyOn(weather,'loadStations').mockResolvedValue([]);
  await store.loadModel(); await store.refresh();
  expect(fetchMock).not.toHaveBeenCalled(); expect(stations).toHaveBeenCalledTimes(1); expect(store.snapshot.status).toBe('ready');
  store.setStations(false); expect(store.snapshot.showStations).toBe(true);
  fetchMock.mockResponse(async request=>JSON.stringify(request.url.endsWith('ch2.json')?tiledManifest:pointTile()));
  await store.selectPoint(6.5,46.5); await store.loadPointForecast();
  expect(fetchMock).toHaveBeenCalledTimes(2); expect(store.snapshot.pointForecast?.hours).toHaveLength(49); expect(store.snapshot.manifest).toBeUndefined();
});

test('forecast-only skips manual and periodic station requests and enforces the admin choice', async () => {
  store.dispose(); jest.useFakeTimers({ now: Date.parse(run) }); store=new ForecastStore('https://example.test/data/','wind',jest.fn(),{displayMode:'forecast'});
  const stations=jest.spyOn(weather,'loadStations');
  await load(); await store.refreshStations(); store.setStations(true);
  fetchMock.mockResponseOnce(JSON.stringify(manifest));
  const current = store.snapshot.frame;
  await jest.advanceTimersByTimeAsync(600001);
  expect(store.snapshot.showStations).toBe(false); expect(stations).not.toHaveBeenCalled();
  expect(fetchMock).toHaveBeenCalledTimes(3); expect(store.snapshot.frame).toBe(current);
  expect(displayMode()).toBe('both'); expect(displayMode('unknown')).toBe('both');
});
test('an open map clears the expired raster at the end of the final hour and recovers on the next catalogue check', async () => {
  store.dispose();
  const end = Date.parse(manifest.frames[1].validTime) + 3_600_000;
  jest.useFakeTimers({ now: end - 500 });
  store = new ForecastStore('https://example.test/', 'wind', jest.fn(), { displayMode: 'forecast' });
  fetchMock.mockResponseOnce(JSON.stringify(manifest)).mockResponseOnce(JSON.stringify(frame(1)));
  await store.loadModel();
  expect(store.snapshot.frame?.hour).toBe(1);
  fetchMock.mockResponseOnce(JSON.stringify(manifest));
  await jest.advanceTimersByTimeAsync(500);
  expect(store.snapshot.status).toBe('expired');
  expect(store.snapshot.frame).toBeUndefined(); expect(store.snapshot.manifest).toBeUndefined();
  expect(fetchMock).toHaveBeenCalledTimes(3);
  fetchMock.mockResponseOnce(JSON.stringify(longManifest)).mockResponseOnce(JSON.stringify(longFrame(2)));
  await jest.advanceTimersByTimeAsync(600000);
  expect(store.snapshot.status).toBe('ready'); expect(store.snapshot.frame?.hour).toBe(2);
});
test('an expired map catalogue loads no grids and leaves the independent point forecast available', async () => {
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse(run) + 4 * 3_600_000);
  fetchMock.mockResponseOnce(JSON.stringify(manifest));
  await store.loadModel();
  expect(store.snapshot.status).toBe('expired'); expect(fetchMock).toHaveBeenCalledTimes(1);
  await store.selectPoint(7,46); popupFiles(); await store.loadPointForecast();
  expect(store.snapshot.pointForecast?.status).toBe('ready');
});
test('unavailable hour clears the preceding frame and pauses playback', async () => {
  await load(); fetchMock.mockResponseOnce('', { status: 404 }); await store.selectFrame(1);
  expect(store.snapshot.status).toBe('frame-error'); expect(store.snapshot.frame).toBeUndefined(); expect(store.snapshot.playing).toBe(false);
});
test('a superseded request cannot replace the selected model, even if abort is ignored', async () => {
  let finish: (value: any) => void;
  const stale = new Promise(resolve => { finish = resolve; });
  const spy = jest.spyOn(global, 'fetch').mockImplementationOnce(() => stale as any);
  const first = store.loadModel('ch1');
  fetchMock.mockResponseOnce(JSON.stringify(manifest)).mockResponseOnce(JSON.stringify(frame(0)));
  await store.loadModel('ch2');
  finish!({ ok: true, json: async () => manifest }); await first;
  expect(store.snapshot.model).toBe('ch2'); expect(store.snapshot.status).toBe('ready');
  spy.mockRestore();
});
test('dispose aborts in-flight loading and suppresses state notifications', async () => {
  let signal: AbortSignal;
  jest.spyOn(global, 'fetch').mockImplementationOnce((_url, options) => { signal = options.signal as AbortSignal; return new Promise(() => {}); });
  void store.loadModel(); store.dispose(); expect(signal!.aborted).toBe(true);
});
test('pause cancels playback timers', async () => {
  await load(); jest.useFakeTimers(); store.play(); expect(store.snapshot.playing).toBe(true); store.pause();
  jest.advanceTimersByTime(5000); expect(fetchMock).toHaveBeenCalledTimes(2); expect(store.snapshot.playing).toBe(false);
});
test('settings accept HTTPS and loopback HTTP while rejecting unsafe or ambiguous URLs', () => {
  expect(normalizeDataUrl(' https://example.test/data ')).toBe('https://example.test/data/');
  expect(normalizeDataUrl('http://127.0.0.1:3101/data/')).toBe('http://127.0.0.1:3101/data/');
  expect(normalizeDataUrl('')).toBe('');
  for (const url of ['javascript:alert(1)', '/data/', 'http://example.test/data/', 'https://user:pass@example.test/', 'https://example.test/?token=x']) expect(normalizeDataUrl(url)).toBeNull();
});

const station = { id: 'NEU', name: 'Neuchâtel', lon: 6.5, lat: 46.5, altitude: 485, time: run, wind: 12, direction: 180, gust: 20, temperature: 15, precipitation: .4 };
const longManifest: Manifest = { ...manifest, model: 'ICON-CH2', frames: Array.from({ length: 73 }, (_, hour) =>
  ({ hour, validTime: new Date(Date.parse(run) + hour * 3_600_000).toISOString(), path: `long/${String(hour).padStart(3, '0')}.json` })) };
const longFrame = (hour: number): Frame => ({ ...frame(0), hour, validTime: longManifest.frames[hour].validTime, temperature: [10 + hour, 0, null, 1] });
async function chooseStation() { await load(); await store.selectStation(station); }
function popupFiles(badHour?: number) {
  fetchMock.mockResponse(async request => {
    if (request.url.endsWith('ch2.json')) return JSON.stringify(longManifest);
    const hour = Number(request.url.match(/(\d+)\.json$/)![1]);
    return JSON.stringify(hour === badHour ? { ...longFrame(hour), run: 'wrong-run' } : longFrame(hour));
  });
}

test('opening a station preserves map model, selected hour, playback and full horizon', async () => {
  await load(); fetchMock.mockResponseOnce(JSON.stringify(frame(1))); await store.selectFrame(1);
  const before = store.snapshot.frame; jest.useFakeTimers({ now: Date.parse(run) }); store.play();
  await store.selectStation(station);
  expect(store.snapshot.station).toBe(station); expect(store.snapshot.inspecting).toBe(false);
  expect(store.snapshot.model).toBe('ch1'); expect(store.snapshot.frame).toBe(before);
  expect(store.snapshot.frameIndex).toBe(1); expect(store.snapshot.playing).toBe(true);
  expect(forecastIndices(store.snapshot.manifest)).toHaveLength(2);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

test('dismissing details retains the fixed location and reopening loads its forecast again', async () => {
  await chooseStation(); popupFiles(); await store.loadPointForecast();
  const ready = store.snapshot.pointForecast;
  store.dismissPopup();
  expect(store.snapshot.popupOpen).toBe(false); expect(store.snapshot.station).toBe(station);
  expect(store.snapshot.pointForecast).toBe(ready);
  await store.selectStation(station);
  expect(store.snapshot.popupOpen).toBe(true); expect(store.snapshot.pointForecast?.status).toBe('ready');
  store.clearPoint(); expect(store.snapshot.station).toBeUndefined(); expect(store.snapshot.popupOpen).toBe(false);
});

test('an observation refresh retains the location without changing map or popup forecasts', async () => {
  await chooseStation(); popupFiles(); await store.loadPointForecast();
  const popup = store.snapshot.pointForecast, map = store.snapshot.frame;
  jest.spyOn(weather, 'loadStations').mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...station, temperature: 16 }]);
  await store.refreshStations(); expect(store.snapshot.station).toBe(station);
  await store.refreshStations(); expect(store.snapshot.station?.temperature).toBe(16);
  expect(store.snapshot.pointForecast).toBe(popup); expect(store.snapshot.frame).toBe(map);
});

test('map playback uses its entire model catalogue even while a popup is selected', async () => {
  fetchMock.mockResponseOnce(JSON.stringify(longManifest)).mockResponseOnce(JSON.stringify(longFrame(0))); await store.loadModel('ch2');
  await store.selectStation(station);
  fetchMock.mockResponseOnce(JSON.stringify(longFrame(72))); await store.selectFrame(72);
  jest.useFakeTimers({ now: Date.parse(run) }); store.play(); await jest.advanceTimersByTimeAsync(500); store.pause();
  expect(store.snapshot.frame?.hour).toBe(0); expect(forecastIndices(store.snapshot.manifest)).toHaveLength(73);
  store.clearPoint(); expect(store.snapshot.station).toBeUndefined(); expect(store.snapshot.frame?.hour).toBe(0);
});

test('plain points use a future window and expired popup data do not put the map in error', async () => {
  await load(); const before = store.snapshot.frame;
  await store.selectPoint(7, 46); popupFiles(); await store.loadPointForecast();
  expect(store.snapshot.model).toBe('ch1'); expect(store.snapshot.pointForecast?.manifest?.model).toBe('ICON-CH2');
  expect(store.snapshot.pointForecast?.hours).toHaveLength(49);
  store.clearPoint(); jest.spyOn(Date, 'now').mockReturnValue(Date.parse(run) + 200 * 3_600_000);
  await store.selectStation(station); await store.loadPointForecast();
  expect(store.snapshot.pointForecast?.status).toBe('error');
  expect(store.snapshot.status).toBe('ready'); expect(store.snapshot.frame).toBe(before);
});

test('popup charts load all 49 hours using their own catalogue without retaining full grids', async () => {
  await chooseStation(); popupFiles(); const before = store.snapshot.frame;
  await store.loadPointForecast();
  expect(store.snapshot.pointForecast?.status).toBe('ready'); expect(store.snapshot.pointForecast?.hours).toHaveLength(49);
  expect(store.snapshot.pointForecast?.hours[48]).toMatchObject({ temperature: 58, wind: 18, snow: 0 });
  expect(store.snapshot.pointForecast?.manifest?.model).toBe('ICON-CH2');
  expect(store.snapshot.frame).toBe(before); expect(store.snapshot.model).toBe('ch1'); expect(store.snapshot.frameIndex).toBe(0);
  expect((store as any).frames.size).toBe(1); expect(store.snapshot.station?.temperature).toBe(15);
});

test('map model/hour changes and map errors never clear or replace the popup series', async () => {
  await chooseStation(); popupFiles(); await store.loadPointForecast();
  const popup = store.snapshot.pointForecast;
  fetchMock.mockResponseOnce(JSON.stringify(longManifest)).mockResponseOnce(JSON.stringify(longFrame(0)));
  await store.loadModel('ch2'); fetchMock.mockResponseOnce(JSON.stringify(longFrame(60))); await store.selectFrame(60);
  expect(store.snapshot.pointForecast).toBe(popup); expect(store.snapshot.frameIndex).toBe(60);
  fetchMock.mockResponseOnce('', { status: 404 }); await store.loadModel('ch1');
  expect(store.snapshot.status).toBe('model-error'); expect(store.snapshot.pointForecast).toBe(popup);
});

test('a failed popup catalogue leaves the map model, hour and ready state alone', async () => {
  await chooseStation(); const before = store.snapshot.frame;
  fetchMock.mockResponseOnce('', { status: 404 }); await store.loadPointForecast();
  expect(store.snapshot.pointForecast?.status).toBe('error'); expect(store.snapshot.frame).toBe(before);
  expect(store.snapshot.status).toBe('ready'); expect(store.snapshot.model).toBe('ch1');
});

test('failed or inconsistent chart files remain gaps', async () => {
  await chooseStation(); popupFiles(12); await store.loadPointForecast();
  expect(store.snapshot.pointForecast?.status).toBe('partial');
  expect(store.snapshot.pointForecast?.hours[12]).toMatchObject({ unavailable: true, temperature: null, wind: null });
  expect(store.snapshot.pointForecast?.hours[13].temperature).toBe(23);
});

test('closing a location aborts bounded chart requests and late results cannot restore it', async () => {
  await chooseStation();
  const pending: Array<{ signal: AbortSignal; finish(value: any): void }> = [];
  let started: () => void; const threeRequests = new Promise<void>(resolve => { started = resolve; });
  jest.spyOn(global, 'fetch').mockImplementation((url, options) => String(url).endsWith('ch2.json') ?
    Promise.resolve({ ok: true, json: async () => longManifest } as any) : new Promise(resolve => {
      pending.push({ signal: options!.signal as AbortSignal, finish: resolve }); if (pending.length === 3) started!();
    }));
  const loading = store.loadPointForecast(); await threeRequests;
  expect(pending).toHaveLength(3); store.clearPoint();
  expect(pending.every(request => request.signal.aborted)).toBe(true);
  for (const request of pending) request.finish({ ok: true, json: async () => longFrame(1) });
  await loading; expect(pending).toHaveLength(3); expect(store.snapshot.pointForecast).toBeUndefined(); expect(store.snapshot.station).toBeUndefined();
});

const tiledManifest: Manifest = { ...longManifest, pointTiles: { size: 2, path: 'long/points' } };
function pointTile(): PointTile {
  const values = Object.fromEntries((['u','v','temperature','precipitation','snow'] as const).map(field => [field,
    [0,1,2,3].flatMap(cell => longManifest.frames.map(entry => {
      const value = longFrame(entry.hour)[field][cell]; return value === null ? -2147483648 : Math.round(value * 100);
    }))])) as Pick<PointTile, 'u' | 'v' | 'temperature' | 'precipitation' | 'snow'>;
  return { schemaVersion: 1, scale: 100, run, grid: manifest.grid, x: 0, y: 0, width: 2, height: 2, frames: longManifest.frames, ...values };
}
test('compact point tiles load 49 exact hours in two calls and reuse a tile for another cell', async () => {
  await chooseStation(); const before = fetchMock.mock.calls.length;
  fetchMock.mockResponse(async request => JSON.stringify(request.url.endsWith('ch2.json') ? tiledManifest : pointTile()));
  await store.loadPointForecast();
  expect(fetchMock.mock.calls.length - before).toBe(2);
  expect(store.snapshot.pointForecast?.status).toBe('ready');
  expect(store.snapshot.pointForecast?.hours[48]).toMatchObject({ temperature: 58, wind: 18, precipitation: null, snow: 0 });
  const calls = fetchMock.mock.calls.length;
  await store.selectPoint(7.5, 46.5); await store.loadPointForecast();
  expect(fetchMock.mock.calls.length - calls).toBe(1);
  expect(store.snapshot.pointForecast?.hours[48]).toMatchObject({ temperature: 0, wind: 0, snow: null });
});
test('an inconsistent optional tile falls back to the original validated hourly grids', async () => {
  await chooseStation(); const before = fetchMock.mock.calls.length;
  fetchMock.mockResponse(async request => {
    if (request.url.endsWith('ch2.json')) return JSON.stringify(tiledManifest);
    if (request.url.includes('/points/')) return JSON.stringify({ ...pointTile(), run: 'wrong-run' });
    return JSON.stringify(longFrame(Number(request.url.match(/(\d+)\.json$/)![1])));
  });
  await store.loadPointForecast();
  expect(fetchMock.mock.calls.length - before).toBe(51);
  expect(store.snapshot.pointForecast?.status).toBe('ready');
  expect(store.snapshot.pointForecast?.hours[48].temperature).toBe(58);
});
test('dismissing a popup aborts its compact tile and never starts a fallback after cancellation', async () => {
  await chooseStation(); let finish: (value: any) => void, signal: AbortSignal;
  let started: () => void; const requested = new Promise<void>(resolve => { started = resolve; });
  const fetch = jest.spyOn(global, 'fetch').mockImplementation((url, options) => String(url).endsWith('ch2.json') ?
    Promise.resolve({ ok: true, json: async () => tiledManifest } as any) : new Promise(resolve => {
      signal = options!.signal as AbortSignal; finish = resolve; started!();
    }));
  const loading = store.loadPointForecast(); await requested;
  const calls = fetch.mock.calls.length; store.dismissPopup(); expect(signal!.aborted).toBe(true);
  finish!({ ok: true, json: async () => pointTile() }); await loading;
  expect(fetch.mock.calls).toHaveLength(calls); expect(store.snapshot.pointForecast).toBeUndefined();
});

test('accumulation downloads only the selected grid, keeps map time and reuses both caches', async () => {
  const withAccumulations: Manifest = { ...longManifest, precipitationAccumulations: [6, 24] };
  const hour = 36;
  const total = { run, hour, validTime: withAccumulations.frames[hour].validTime, hours: 24, precipitation: [2, 0, null, 5] };
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse(total.validTime));
  fetchMock.mockResponseOnce(JSON.stringify(withAccumulations)).mockResponseOnce(JSON.stringify(longFrame(hour)));
  await store.loadModel();
  fetchMock.mockResponseOnce(JSON.stringify(total));
  await store.setMetric('precipitation', 24);
  expect(fetchMock.mock.calls.map(call => call[0])).toEqual([
    'https://example.test/data/ch1.json', 'https://example.test/data/long/036.json',
    'https://example.test/data/long/precipitation-24h/036.json'
  ]);
  expect(store.snapshot.accumulation).toEqual(total);
  expect(store.snapshot.frameIndex).toBe(hour);
  await store.setMetric('precipitation', 1);
  expect(store.snapshot.frame?.precipitation).toEqual(longFrame(hour).precipitation);
  await store.setMetric('precipitation', 24);
  store.setMetric('temperature');
  expect(store.snapshot.frame?.hour).toBe(hour);
  expect(store.snapshot.accumulation).toBeUndefined();
  store.setMetric('precipitation');
  expect(store.snapshot.accumulation).toEqual(total);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

test('legacy feeds stay hourly and hours before a full window do not request a grid', async () => {
  await load();
  store.setMetric('precipitation');
  await store.setMetric('precipitation', 6);
  expect(store.snapshot.precipitationHours).toBe(1);

  fetchMock.mockResponseOnce(JSON.stringify({ ...longManifest, precipitationAccumulations: [6, 24] })).mockResponseOnce(JSON.stringify(longFrame(0)));
  await store.loadModel();
  const calls = fetchMock.mock.calls.length;
  await store.setMetric('precipitation', 24);
  await store.selectFrame(23);
  expect(store.snapshot).toMatchObject({ frameIndex: 23, status: 'ready', precipitationHours: 24 });
  expect(store.snapshot.accumulation).toBeUndefined();
  expect(store.snapshot.frame).toBeUndefined();
  expect(fetchMock).toHaveBeenCalledTimes(calls);
  fetchMock.mockResponseOnce(JSON.stringify({ ...longFrame(24), hours: 6 }));
  await store.selectFrame(24);
  expect(store.snapshot.status).toBe('frame-error');
  expect(store.snapshot.accumulation).toBeUndefined();
});

test('the compact point tile supplies rolling totals without extra requests or earlier visible hours', async () => {
  const catalogue: Manifest = { ...tiledManifest, precipitationAccumulations: [6, 24] };
  const tile = pointTile();
  tile.precipitation.fill(10);
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse(catalogue.frames[24].validTime));
  fetchMock.mockResponse(async request => JSON.stringify(request.url.endsWith('ch2.json') ? catalogue : tile));
  await store.selectPoint(6.5, 46.5);
  await store.loadPointForecast();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const hours = store.snapshot.pointForecast?.hours;
  expect(hours).toHaveLength(49);
  expect(hours?.[0]).toMatchObject({ frameIndex: 24, precipitation: .1, precipitation24h: 2.4 });
  expect(hours?.[48].precipitation24h).toBe(2.4);
});
