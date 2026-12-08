import { accumulationPath, fetchJson, indexAt, loadStations, validateAccumulation, validateFrame, validateManifest, type AccumulationGrid, type Frame, type Manifest, type Metric, type PrecipitationHours, type Station } from './weather';
import { closestForecastIndex, FORECAST_HOUR_MS, forecastIndices, forecastWindowEnd, forecastWindowStart } from './forecast-window';
import { samplePoint, withPrecipitationTotals, type PointForecast } from './point-forecast';
import { pointTileRequest, samplePointTile, validatePointTile, type PointTile } from './point-tiles';
import { normalizeColorRamps, type ColorRampConfig } from './color-ramps';
import { ALL_METRICS, displayMode, normalizeLayerOpacity, type LayerOpacityConfig, type DisplayMode } from './config-validation';

export type Model = 'ch1' | 'ch2';
export type WindMode = 'particles' | 'arrows' | 'both';
export type StationView = 'observations' | 'forecast';
export type ForecastStatus = 'loading-model' | 'loading-frame' | 'ready' | 'expired' | 'model-error' | 'frame-error';
export interface ForecastSnapshot {
  model: Model;
  metric: Metric;
  displayMode: DisplayMode;
  colorRamps?: ColorRampConfig;
  status: ForecastStatus;
  errorDetail?: string;
  manifest?: Manifest;
  frame?: Frame;
  accumulation?: AccumulationGrid;
  precipitationHours: PrecipitationHours;
  frameIndex: number;
  playing: boolean;
  opacity: number;
  layerOpacity: Record<Metric, number>;
  wind: boolean;
  windMode: WindMode;
  showStations: boolean;
  stations: Station[];
  stationsError: boolean;
  inspecting: boolean;
  point?: { lon: number; lat: number };
  station?: Station;
  stationView: StationView;
  pointForecastStart?: number;
  pointForecast?: PointForecast;
  popupOpen: boolean;
}

export function mapPrecipitationHours({ metric, precipitationHours }: Pick<ForecastSnapshot, 'metric' | 'precipitationHours'>): PrecipitationHours {
  return metric === 'precipitation' ? precipitationHours : 1;
}

export function initialSnapshot(metric: Metric = 'wind', model: Model = 'ch1', colorRamps?: ColorRampConfig, contents?: DisplayMode, opacityConfig?: LayerOpacityConfig): ForecastSnapshot {
  const mode = displayMode(contents);
  const layerOpacity = normalizeLayerOpacity(opacityConfig);
  return { model: model === 'ch2' ? 'ch2' : 'ch1', metric, displayMode: mode, precipitationHours: 1, colorRamps: normalizeColorRamps(colorRamps), status: mode === 'stations' ? 'ready' : 'loading-model', frameIndex: 0, playing: false,
    opacity: layerOpacity[metric], layerOpacity, wind: true, windMode: 'particles', showStations: mode !== 'forecast', stations: [], stationsError: false, inspecting: false, stationView: 'forecast', popupOpen: false };
}

/** Framework-independent forecast state. The native widget owns its UI and map. */
export class ForecastStore {
  private state: ForecastSnapshot;
  private disposed = false;
  private generation = 0;
  private playGeneration = 0;
  private request?: AbortController;
  private pointRequest?: AbortController;
  private lifetime = new AbortController();
  private frames = new Map<string, Frame>();
  private accumulations = new Map<string, AccumulationGrid>();
  private pointTiles = new Map<string, PointTile>();
  private timer?: ReturnType<typeof setTimeout>;
  private refreshTimer: ReturnType<typeof setInterval>;
  private expiryTimer?: ReturnType<typeof setTimeout>;
  private catalogueRequest?: AbortController;
  private base: URL;

  constructor(dataUrl: string, initialMetric: Metric, private readonly onChange: (state: ForecastSnapshot) => void, options: { initialModel?: Model; colorRamps?: ColorRampConfig; displayMode?: DisplayMode; layerOpacity?: LayerOpacityConfig } = {}) {
    this.state = initialSnapshot(initialMetric, options.initialModel, options.colorRamps, options.displayMode, options.layerOpacity);
    this.base = new URL(dataUrl.endsWith('/') ? dataUrl : `${dataUrl}/`);
    this.refreshTimer = setInterval(() => {
      if (this.state.showStations) void this.refreshStations();
      if (!this.catalogueRequest) void this.readCatalogue(this.state.model, true);
      const start = forecastWindowStart(Date.now());
      if (this.state.popupOpen && this.state.pointForecastStart !== start) {
        this.pointRequest?.abort();
        this.update({ pointForecastStart: start, pointForecast: undefined });
      }
    }, 600_000);
  }

  get snapshot(): ForecastSnapshot { return this.state; }
  private update(patch: Partial<ForecastSnapshot>): void {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch };
    this.onChange(this.state);
  }
  private startRequest(): { version: number; signal: AbortSignal } {
    this.request?.abort();
    this.request = new AbortController();
    return { version: ++this.generation, signal: this.request.signal };
  }
  private current(version: number): boolean { return !this.disposed && version === this.generation; }

  async loadModel(model: Model = this.state.model, preferredTime?: string): Promise<void> {
    if (this.disposed || this.state.displayMode === 'stations') return;
    this.clearMapForecast(model);
    await this.readCatalogue(model, false, preferredTime);
  }

  private clearMapForecast(model: Model): void {
    clearTimeout(this.expiryTimer);
    this.pause();
    this.request?.abort();
    ++this.generation;
    this.frames.clear();
    this.accumulations.clear();
    this.update({ model, manifest: undefined, frame: undefined, accumulation: undefined, frameIndex: 0, status: 'loading-model', errorDetail: undefined });
  }

  private async readCatalogue(model: Model, background: boolean, preferredTime?: string): Promise<void> {
    if (this.disposed || this.state.displayMode === 'stations') return;
    this.catalogueRequest?.abort();
    const request = this.catalogueRequest = new AbortController();
    try {
      const manifest = await fetchJson<Manifest>(new URL(`${model}.json`, this.base).href, request.signal);
      validateManifest(manifest);
      if (request.signal.aborted) return;
      const now = Date.now();
      const lastTime = manifest.frames.reduce((last, entry) => Math.max(last, Date.parse(entry.validTime)), 0);
      const expires = forecastWindowStart(lastTime) + FORECAST_HOUR_MS;
      if (expires <= now) {
        if (this.state.manifest) this.clearMapForecast(model);
        this.update({ status: 'expired' });
        return;
      }
      if (background && this.state.manifest) {
        if (JSON.stringify(manifest) === JSON.stringify(this.state.manifest)) return;
        const selectedTime = this.state.manifest.frames[this.state.frameIndex]?.validTime;
        if (selectedTime && Date.parse(selectedTime) >= now) preferredTime = selectedTime;
        this.clearMapForecast(model);
      }
      this.expiryTimer = setTimeout(() => void this.loadModel(model), Math.min(expires - now, 2_147_483_647));
      const selected = this.state.precipitationHours;
      const precipitationHours = selected !== 1 && manifest.precipitationAccumulations?.includes(selected) ? selected : 1;
      this.update({ manifest, precipitationHours });
      const closest = closestForecastIndex(manifest, forecastIndices(manifest), preferredTime ? Date.parse(preferredTime) : Date.now());
      if (closest === undefined) { this.update({ status: 'frame-error', errorDetail: 'No forecast hour available.' }); return; }
      await this.selectFrame(closest);
    } catch (error) {
      if (!request.signal.aborted && !this.state.manifest && this.state.status !== 'expired') {
        this.update({ status: 'model-error', errorDetail: (error as Error).message });
      }
    } finally {
      if (this.catalogueRequest === request) this.catalogueRequest = undefined;
    }
  }

  selectFrame(index: number, stationView: StationView = 'forecast'): Promise<void> {
    return this.loadMapFrame(index, stationView);
  }

  private async loadMapFrame(index: number, stationView: StationView, patch: Partial<Pick<ForecastSnapshot, 'metric' | 'opacity' | 'precipitationHours'>> = {}): Promise<void> {
    const manifest = this.state.manifest;
    if (this.disposed || !manifest || !Number.isInteger(index) || !forecastIndices(manifest).includes(index)) return;
    const entry = manifest.frames[index], key = entry.path;
    const hours = mapPrecipitationHours({ ...this.state, ...patch });
    const { version, signal } = this.startRequest();
    this.update({ ...patch, frameIndex: index, frame: undefined, accumulation: undefined, stationView, status: 'loading-frame', errorDetail: undefined });
    try {
      if (hours !== 1) {
        if (entry.hour < hours) {
          this.update({ status: 'ready' });
          return;
        }
        const path = accumulationPath(key, hours);
        let accumulation = this.accumulations.get(path);
        if (!accumulation) {
          accumulation = await fetchJson<AccumulationGrid>(new URL(path, this.base).href, signal);
          validateAccumulation(accumulation, manifest, entry, hours);
          if (!this.current(version)) return;
          this.accumulations.set(path, accumulation);
          if (this.accumulations.size > 12) this.accumulations.delete(this.accumulations.keys().next().value!);
        }
        this.update({ accumulation, status: 'ready' });
        return;
      }
      let frame = this.frames.get(key);
      if (!frame) {
        frame = await fetchJson<Frame>(new URL(entry.path, this.base).href, signal);
        validateFrame(frame, manifest, entry.hour);
        if (!this.current(version)) return;
        this.frames.set(key, frame);
        if (this.frames.size > 12) this.frames.delete(this.frames.keys().next().value!);
      }
      if (this.current(version)) this.update({ frame, status: 'ready' });
    } catch (error) {
      if (!this.current(version)) return;
      this.pause();
      this.update({ status: 'frame-error', errorDetail: (error as Error).message });
    }
  }

  setMetric(metric: Metric, hours = this.state.precipitationHours): Promise<void> {
    const manifest = this.state.manifest;
    const precipitationHours: PrecipitationHours = hours !== 1 && manifest?.precipitationAccumulations?.includes(hours) ? hours : 1;
    const patch = { metric, opacity: this.state.layerOpacity[metric], precipitationHours };
    if (manifest && mapPrecipitationHours(this.state) !== mapPrecipitationHours({ ...this.state, ...patch })) {
      this.pause();
      return this.loadMapFrame(this.state.frameIndex, this.state.stationView, patch);
    }
    this.update(patch);
    return Promise.resolve();
  }

  setColorRamps(value?: ColorRampConfig): void {
    const colorRamps = normalizeColorRamps(value);
    if ((Object.keys(colorRamps) as Metric[]).some(metric => colorRamps[metric] !== this.state.colorRamps?.[metric])) this.update({ colorRamps });
  }
  setLayerOpacity(value?: LayerOpacityConfig): void {
    const layerOpacity = normalizeLayerOpacity(value);
    if (ALL_METRICS.some(metric => layerOpacity[metric] !== this.state.layerOpacity[metric])) this.update({ layerOpacity, opacity: layerOpacity[this.state.metric] });
  }
  setOpacity(value: number): void {
    if (!Number.isFinite(value)) return;
    const opacity = Math.min(100, Math.max(0, value));
    this.update({ opacity, layerOpacity: { ...this.state.layerOpacity, [this.state.metric]: opacity } });
  }
  setWind(wind: boolean): void { this.update({ wind }); }
  setWindMode(windMode: WindMode): void { this.update({ windMode }); }
  setInspecting(inspecting: boolean): void { this.update({ inspecting }); }
  clearPoint(): void {
    this.pointRequest?.abort();
    this.update({ point: undefined, station: undefined, inspecting: false, pointForecastStart: undefined, pointForecast: undefined, stationView: 'forecast', popupOpen: false });
  }
  dismissPopup(): void {
    this.pointRequest?.abort();
    this.update({ popupOpen: false, pointForecast: this.state.pointForecast?.status === 'loading' ? undefined : this.state.pointForecast });
  }
  selectPoint(lon: number, lat: number): Promise<void> { return this.forecastAt({ point: { lon, lat }, station: undefined }); }
  selectStation(station: Station): Promise<void> { return this.forecastAt({ station, point: undefined }); }
  private async forecastAt(location: Pick<ForecastSnapshot, 'point' | 'station'>): Promise<void> {
    if (this.disposed) return;
    const start = forecastWindowStart(Date.now());
    const sameLocation = location.station ? location.station.id === this.state.station?.id : !!location.point && location.point.lon === this.state.point?.lon && location.point.lat === this.state.point?.lat;
    const retained = sameLocation && this.state.pointForecastStart === start && this.state.pointForecast?.status === 'ready' ? this.state.pointForecast : undefined;
    this.pointRequest?.abort();
    this.update({ ...location, pointForecastStart: start, pointForecast: retained, stationView: 'forecast', inspecting: false, popupOpen: true });
  }
  setStationView(stationView: StationView): void {
    if (!this.state.station) return;
    if (stationView === 'observations') this.pause();
    this.update({ stationView });
    if (stationView !== 'observations' || !this.state.manifest) return;
    const index = closestForecastIndex(this.state.manifest, forecastIndices(this.state.manifest), forecastWindowStart(Date.now()));
    if (index !== undefined && (index !== this.state.frameIndex || !this.state.frame && !this.state.accumulation)) void this.selectFrame(index, 'observations');
  }
  /** Independent of map scrubbing/playback. Prefer one compact all-hour tile;
   * legacy catalogues use at most three full grids in flight. */
  async loadPointForecast(): Promise<void> {
    this.pointRequest?.abort();
    const location = this.state.station ?? this.state.point;
    if (this.disposed || !location || this.state.pointForecastStart === undefined) return;
    const controller = this.pointRequest = new AbortController(), signal = controller.signal;
    const start = forecastWindowStart(Date.now());
    this.update({ pointForecastStart: start, pointForecast: { status: 'loading', hours: [] } });
    let manifest: Manifest;
    try {
      // Popup forecasts have their own two-day catalogue, independent of the
      // layer/model/hour currently being animated on the map.
      manifest = await fetchJson<Manifest>(new URL('ch2.json', this.base).href, signal);
      validateManifest(manifest);
    } catch {
      if (!this.disposed && !signal.aborted && this.pointRequest === controller) this.update({ pointForecast: { status: 'error', hours: [] } });
      return;
    }
    if (this.disposed || signal.aborted || this.pointRequest !== controller) return;
    const indices = forecastIndices(manifest, start);
    const cell = indexAt(manifest.grid, location.lon, location.lat);
    if (cell === null) {
      this.update({ pointForecast: { status: 'outside', manifest, hours: [] } }); return;
    }
    if (!indices.length) { this.update({ pointForecast: { status: 'error', manifest, hours: [] } }); return; }
    // Preserve the displayed 48 h window; keep up to 23 earlier samples only
    // long enough to compute rolling totals for those displayed hours.
    const withTotals = this.state.manifest?.precipitationAccumulations?.includes(24) || manifest.precipitationAccumulations?.includes(24);
    const firstIndex = withTotals ? Math.max(0, indices[0] - 23) : indices[0];
    const sampleIndices = forecastIndices(manifest).slice(firstIndex, indices[indices.length - 1] + 1);
    const samples = sampleIndices.map(index => samplePoint(manifest, index));
    const tileRequest = pointTileRequest(manifest, cell);
    let tileReady = false;
    if (tileRequest) try {
      const tile = this.pointTiles.get(tileRequest.path) ?? await fetchJson<PointTile>(new URL(tileRequest.path, this.base).href, signal);
      if (this.disposed || signal.aborted || this.pointRequest !== controller) return;
      validatePointTile(tile, manifest, tileRequest);
      this.pointTiles.set(tileRequest.path, tile);
      if (this.pointTiles.size > 4) this.pointTiles.delete(this.pointTiles.keys().next().value!);
      samples.splice(0, samples.length, ...samplePointTile(tile, manifest, cell, sampleIndices));
      tileReady = true;
    } catch { if (this.disposed || signal.aborted || this.pointRequest !== controller) return; /* Legacy hourly grids remain authoritative if optional tiles are unavailable. */ }
    let cursor = 0;
    const worker = async () => {
      while (!signal.aborted && !this.disposed && cursor < sampleIndices.length) {
        const position = cursor++, frameIndex = sampleIndices[position], entry = manifest.frames[frameIndex];
        try {
          const frame = this.frames.get(entry.path) ?? await fetchJson<Frame>(new URL(entry.path, this.base).href, signal);
          validateFrame(frame, manifest, entry.hour);
          if (!signal.aborted) samples[position] = samplePoint(manifest, frameIndex, frame, location.lon, location.lat);
        } catch { /* Keep this hour's null readings; never bridge a failed file. */ }
      }
    };
    if (!tileReady) await Promise.all(Array.from({ length: Math.min(3, sampleIndices.length) }, worker));
    if (this.disposed || signal.aborted || this.pointRequest !== controller) return;
    const hours = (withTotals ? withPrecipitationTotals(samples) : samples).slice(indices[0] - firstIndex);
    const missing = hours.filter(hour => hour.unavailable).length;
    const gaps = hours.some((hour, index) => index > 0 && Date.parse(hour.validTime) - Date.parse(hours[index - 1].validTime) > 5_400_000);
    const shortened = Date.parse(hours[0].validTime) > start || Date.parse(hours.at(-1)!.validTime) < forecastWindowEnd(start);
    this.update({ pointForecast: { status: missing === hours.length ? 'error' : missing || gaps || shortened ? 'partial' : 'ready', manifest, hours } });
  }
  setStations(showStations: boolean): void {
    if (this.state.displayMode !== 'both') return;
    this.update({ showStations });
    if (showStations && !this.state.stations.length) void this.refreshStations();
  }
  async refreshStations(): Promise<void> {
    if (this.disposed || this.state.displayMode === 'forecast') return;
    try {
      const stations = await loadStations(this.lifetime.signal);
      this.update({ stations, stationsError: false, station: this.state.station ? stations.find(s => s.id === this.state.station!.id) ?? this.state.station : undefined });
    } catch { if (!this.disposed) this.update({ stationsError: true }); }
  }
  async refresh(): Promise<void> {
    if (this.state.showStations) void this.refreshStations();
    await this.loadModel();
  }
  play(): void {
    if (this.disposed || !this.state.manifest || this.state.playing) return;
    const version = ++this.playGeneration;
    this.update({ playing: true, stationView: 'forecast' });
    const tick = async (): Promise<void> => {
      if (version !== this.playGeneration || this.disposed || !this.state.manifest) return;
      const indices = forecastIndices(this.state.manifest);
      if (!indices.length) { this.pause(); return; }
      await this.selectFrame(indices[(indices.indexOf(this.state.frameIndex) + 1) % indices.length]);
      if (version !== this.playGeneration || this.disposed || this.state.status !== 'ready') return;
      this.timer = setTimeout(() => void tick(), 1200);
    };
    this.timer = setTimeout(() => void tick(), 500);
  }
  pause(): void {
    ++this.playGeneration;
    clearTimeout(this.timer);
    this.update({ playing: false });
  }
  dispose(): void {
    this.disposed = true;
    ++this.generation;
    ++this.playGeneration;
    clearTimeout(this.timer);
    clearInterval(this.refreshTimer);
    clearTimeout(this.expiryTimer);
    this.catalogueRequest?.abort();
    this.request?.abort();
    this.pointRequest?.abort();
    this.lifetime.abort();
    this.frames.clear();
    this.accumulations.clear();
    this.pointTiles.clear();
  }
}
