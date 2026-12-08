import Graphic from 'esri/Graphic';
import GraphicsLayer from 'esri/layers/GraphicsLayer';
import FeatureLayer from 'esri/layers/FeatureLayer';
import MediaLayer from 'esri/layers/MediaLayer';
import ImageElement from 'esri/layers/support/ImageElement';
import LocalMediaElementSource from 'esri/layers/support/LocalMediaElementSource';
import ExtentAndRotationGeoreference from 'esri/layers/support/ExtentAndRotationGeoreference';
import Polygon from 'esri/geometry/Polygon';
import { swissBoundaryRings, inSwitzerland } from '../shared/swiss-boundary';
import Extent from 'esri/geometry/Extent';
import Point from 'esri/geometry/Point';
import SpatialReference from 'esri/geometry/SpatialReference';
import SimpleMarkerSymbol from 'esri/symbols/SimpleMarkerSymbol';
import PopupTemplate from 'esri/PopupTemplate';
import * as projectOperator from 'esri/geometry/operators/projectOperator';
import * as webMercatorUtils from 'esri/geometry/support/webMercatorUtils';
import * as reactiveUtils from 'esri/core/reactiveUtils';
import type MapView from '@arcgis/core/views/MapView';
import { mapPrecipitationHours, type ForecastSnapshot } from '../shared/forecast-store';
import { color, indexAt, showsOnRaster, valueAt, type Station } from '../shared/weather';
import catalogues from './translations/catalogues';
import type { WidgetLanguage } from '../shared/widget-language';
import { localTime } from '../shared/weather';
import { WindField } from '../shared/wind-field';
import { rasterIndices } from '../shared/raster-sampling';
import { WIND_SPEED_COLORS, windSpeedColors, windSpeedBand, windTravelPixels, windArrowLength, visibleWindArea } from '../shared/wind-style';

const windOutline = 'rgba(15,51,63,0.85)';

interface Options {
  clipToSwitzerland: boolean;
  isActive: () => boolean;
  onPoint: (lon: number, lat: number, feature?: Graphic) => void;
  onStation: (station: Station, feature: Graphic) => void;
  popupContainer: HTMLElement;
  onPopupDismiss: () => void;
  canSelectStation?: () => boolean;
  onError: () => void;
}

/** Adds only weather-owned map resources; the host retains its map and camera. */
export class WeatherMap {
  private state?: ForecastSnapshot;
  private language: WidgetLanguage = 'fr';
  private disposed = false;
  private observed = new FeatureLayer({ listMode: 'hide', source: [], objectIdField: 'ObjectID',
    geometryType: 'point', spatialReference: { wkid: 4326 }, outFields: ['*'], popupEnabled: true,
    fields: [
      { name: 'ObjectID', alias: 'ObjectID', type: 'oid' }, { name: 'stationId', type: 'string' },
      { name: 'name', type: 'string' }, { name: 'altitude', type: 'double' },
      { name: 'measuredAt', type: 'date' }, { name: 'wind', type: 'double' },
      { name: 'direction', type: 'double' }, { name: 'temperature', type: 'double' },
      { name: 'precipitation', type: 'double' }, { name: 'gust', type: 'double' },
      { name: 'stale', type: 'integer' }
    ],
    renderer: { type: 'unique-value', field: 'stale', uniqueValueInfos: [0, 1].map(stale => ({ value: stale,
      symbol: { type: 'simple-marker', style: 'circle', size: 8, color: stale ? '#a5a9ad' : '#ffffff', outline: { color: '#256d9a', width: 1.5 } } })) },
    popupTemplate: { title: '{name}', outFields: ['*'], content: [{ type: 'fields', fieldInfos: ['stationId', 'altitude', 'measuredAt', 'wind', 'direction', 'temperature', 'precipitation', 'gust'].map(fieldName => ({ fieldName })) }] }
  });
  private stationIds = new Map<string, number>();
  private featureIds = new Set<number>();
  private pendingStations?: Station[];
  private writingStations = false;
  private clickGeneration = 0;
  private marker = new GraphicsLayer({ listMode: 'hide' });
  private raster?: MediaLayer;
  private rasterSource?: LocalMediaElementSource;
  private rasterGeneration = 0;
  private windField = new WindField();
  private windColors = WIND_SPEED_COLORS;
  private map;
  private surface?: HTMLElement;
  private oldCursor = '';
  private canvas = document.createElement('canvas');
  private context = this.canvas.getContext('2d')!;
  private heads = document.createElement('canvas');
  private headContext = this.heads.getContext('2d')!;
  private animation = 0;
  private lastAnimation = 0;
  private projectionReady: boolean;
  private spatial;
  private wgs84 = new SpatialReference({ wkid: 4326 });
  private projectedBorder?: number[][][];
  private windClip?: { key: string; path: Path2D };
  private sampling?: { key: string; extent: Extent; indices: Array<number | null> };
  private clickHandle: { remove(): void };
  private popupHandle: { remove(): void };
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private particles = Array.from({ length: 420 }, () => ({ x: Math.random(), y: Math.random(), age: Math.random() * 220, speed: 0, band: 0, path: [] as Array<{ x: number; y: number }> }));

  constructor(private readonly view: MapView, private readonly options: Options) {
    this.map = view.map;
    this.spatial = view.spatialReference;
    if (options.clipToSwitzerland) this.observed.copyright = '© swisstopo';
    this.observed.popupTemplate = new PopupTemplate({ title: '{name}', outFields: ['*'], content: () => options.popupContainer });
    this.popupHandle = reactiveUtils.watch(() => [view.popup?.visible, view.popup?.selectedFeature] as const, ([visible, feature]) => {
      if (this.disposed || !options.isActive()) return;
      if (!visible || !feature || options.canSelectStation?.() === false) { if (this.state?.popupOpen) options.onPopupDismiss(); return; }
      if (feature.layer === this.observed) {
        const station = this.state?.stations.find(item => item.id === feature.attributes.stationId);
        if (station) { options.onStation(station, feature); return; }
      } else if (feature.layer === this.marker && feature.attributes?.meteoPoint) {
        options.onPoint(feature.attributes.meteoLongitude, feature.attributes.meteoLatitude, feature); return;
      }
      if (this.state?.popupOpen) options.onPopupDismiss();
    });
    this.map.addMany([this.observed, this.marker]);
    const container = typeof view.container === 'string' ? document.getElementById(view.container) : view.container;
    this.surface = container?.querySelector<HTMLElement>('.esri-view-surface') ?? container ?? undefined;
    this.oldCursor = this.surface?.style.cursor ?? '';
    this.canvas.className = 'meteo-wind-canvas';
    this.heads.className = 'meteo-wind-heads';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.heads.setAttribute('aria-hidden', 'true');
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0;';
    this.heads.style.cssText = this.canvas.style.cssText;
    this.surface?.append(this.canvas, this.heads);
    this.projectionReady = this.spatial.isWGS84 || this.spatial.isWebMercator;
    if (!this.projectionReady) void projectOperator.load().then(() => {
      if (this.disposed) return;
      this.projectionReady = true;
      if (this.state) this.renderRaster(this.state);
    }).catch(() => { if (!this.disposed) options.onError(); });
    this.clickHandle = view.on('click', event => {
      if (!this.state || !options.isActive() || this.disposed || !this.projectionReady || options.canSelectStation?.() === false) return;
      const state = this.state;
      // Ordinary clicks are handled by the SDK's popup-enabled features.
      if (!state.inspecting) return;
      event.stopPropagation?.();
      const version = ++this.clickGeneration;
      void (async () => {
        if (state.showStations) {
          const result = await view.hitTest(event, { include: [this.observed] });
          if (this.disposed || !options.isActive() || version !== this.clickGeneration || options.canSelectStation?.() === false) return;
          for (const hit of result.results) if (hit.type === 'graphic') {
            const station = this.state!.stations.find(s => s.id === hit.graphic.attributes.stationId);
            if (station) { void view.openPopup({ features: [hit.graphic], location: hit.graphic.geometry as Point, shouldFocus: false }).catch(() => options.onError()); return; }
          }
        }
        if (!this.state?.inspecting || !event.mapPoint) return;
        const point = this.toGeographic(event.mapPoint);
        if (point?.longitude != null && point.latitude != null &&
          (!options.clipToSwitzerland || inSwitzerland(point.longitude, point.latitude))) options.onPoint(point.longitude, point.latitude);
      })().catch(() => { if (!this.disposed) options.onError(); });
    });
    this.animation = requestAnimationFrame(this.animate);
  }

  update(next: ForecastSnapshot): void {
    if (this.disposed) return;
    const previous = this.state;
    this.state = next;
    if (next.displayMode === 'stations' && this.animation) { cancelAnimationFrame(this.animation); this.animation = 0; }
    else if (next.displayMode !== 'stations' && !this.animation) this.animation = requestAnimationFrame(this.animate);
    const paletteChanged = next.colorRamps?.[next.metric] !== previous?.colorRamps?.[next.metric];
    const windowChanged = previous && mapPrecipitationHours(next) !== mapPrecipitationHours(previous);
    if (next.colorRamps?.wind !== previous?.colorRamps?.wind) this.windColors = windSpeedColors(next.colorRamps?.wind);
    if ((previous?.point || previous?.station) && !next.point && !next.station) this.closeOwnedPopup();
    if (next.inspecting !== previous?.inspecting || next.showStations !== previous?.showStations) ++this.clickGeneration;
    const showWind = next.displayMode !== 'stations' && next.metric === 'wind' && next.wind;
    this.canvas.style.display = this.heads.style.display = showWind ? '' : 'none';
    if (this.surface) this.surface.style.cursor = next.inspecting ? 'crosshair' : this.oldCursor;
    // Keep the last visual field while an hour loads. Point readings remain
    // unavailable until the requested frame is ready; errors clear both fields.
    if (next.displayMode === 'stations') { this.clearRaster(); this.windField.clear(); this.clearWind(); }
    else if (!next.frame && !next.accumulation) {
      if (next.status !== 'loading-frame' || next.metric !== previous?.metric || paletteChanged || windowChanged) this.clearRaster();
      if (next.status !== 'loading-frame') { this.windField.clear(); this.clearWind(); }
    } else if (next.frame !== previous?.frame || next.accumulation !== previous?.accumulation || next.metric !== previous?.metric || paletteChanged || windowChanged) this.renderRaster(next);
    if (next.displayMode !== 'stations' && next.frame && next.manifest && !this.windField.setFrame(next.frame, JSON.stringify([next.model, next.frame.run, next.manifest.grid]), performance.now())) this.clearWind();
    if (this.raster) this.raster.opacity = next.opacity / 100;
    this.observed.visible = next.displayMode !== 'forecast' && next.showStations;
    if (next.displayMode !== 'forecast' && next.stations !== previous?.stations) {
      const stations = this.options.clipToSwitzerland ? next.stations.filter(station => inSwitzerland(station.lon, station.lat)) : next.stations;
      void this.updateStations(stations);
    }
    if (next.point !== previous?.point) {
      this.marker.removeAll();
      const location = next.point;
      if (location) {
        const feature = new Graphic({ geometry: new Point({ longitude: location.lon, latitude: location.lat }),
          attributes: { meteoPoint: `${location.lon}/${location.lat}`, meteoLongitude: location.lon, meteoLatitude: location.lat },
          symbol: new SimpleMarkerSymbol({ size: 12, color: '#ffffff', outline: { color: '#007ac2', width: 2 } }),
          popupTemplate: new PopupTemplate({ title: `${location.lat.toFixed(3)}, ${location.lon.toFixed(3)}`, content: () => this.options.popupContainer }) });
        this.marker.add(feature);
        void this.view.openPopup({ features: [feature], location: feature.geometry as Point, shouldFocus: false }).catch(() => { if (!this.disposed) this.options.onError(); });
      }
    }
    if (next.windMode !== previous?.windMode || next.wind !== previous?.wind || next.metric !== previous?.metric || paletteChanged) this.clearWind();
  }

  setLanguage(language: WidgetLanguage) {
    this.language = language;
    const m = catalogues[language];
    this.observed.title = m.meteoProvider + ' - ' + m.meteoStationsShort;
    this.marker.title = m.meteoPointWeather;
    const aliases: Record<string, string> = {
      stationId: m.meteoStationId, name: m.meteoName, altitude: m.meteoAltitude + ' (m)',
      measuredAt: m.meteoMeasuredTime, wind: m.meteoWind + ' (km/h)', direction: m.meteoDirection + ' (°)',
      temperature: m.meteoTemperature + ' (°C)', precipitation: m.meteoRainTenMinutes + ' (mm)',
      gust: m.meteoGustLabel + ' (km/h)', stale: m.meteoStaleReading
    };
    for (const field of this.observed.fields) {
      if (aliases[field.name]) field.alias = aliases[field.name];
    }
    this.updateRasterTitle(this.state);
  }

  private updateRasterTitle(state?: ForecastSnapshot) {
    const field = state?.accumulation ?? state?.frame;
    if (!this.raster || !state || !field) return;
    const m = catalogues[this.language];
    const titles = { wind: m.meteoWind, precipitation: m.meteoRain, snow: m.meteoSnow, temperature: m.meteoTemperature };
    const title = state.metric === 'precipitation' ? `${titles[state.metric]} · ${mapPrecipitationHours(state)} h` : titles[state.metric];
    this.raster.title = [m.meteoProvider, title, localTime(field.validTime, true, this.language + '-CH')].join(' - ');
  }

  /** All edits are to this client-side layer, never to a remote feature service. */
  private async updateStations(stations: Station[]): Promise<void> {
    this.pendingStations = stations;
    if (this.writingStations) return;
    this.writingStations = true;
    try {
      await this.observed.load();
      while (this.pendingStations && !this.disposed) {
        const rows = this.pendingStations; this.pendingStations = undefined;
        const graphics = rows.map(station => {
          if (!this.stationIds.has(station.id)) this.stationIds.set(station.id, this.stationIds.size + 1);
          return new Graphic({ geometry: new Point({ longitude: station.lon, latitude: station.lat }), attributes: {
            ObjectID: this.stationIds.get(station.id), stationId: station.id, name: station.name, altitude: station.altitude,
            measuredAt: Date.parse(station.time), wind: station.wind, direction: station.direction, temperature: station.temperature,
            precipitation: station.precipitation, gust: station.gust, stale: Date.now() - Date.parse(station.time) > 1_800_000 ? 1 : 0
          } });
        });
        const target = new Set(graphics.map(graphic => graphic.attributes.ObjectID as number));
        if (!graphics.length && !this.featureIds.size) continue;
        const result = await this.observed.applyEdits({
          addFeatures: graphics.filter(graphic => !this.featureIds.has(graphic.attributes.ObjectID)),
          updateFeatures: graphics.filter(graphic => this.featureIds.has(graphic.attributes.ObjectID)),
          deleteFeatures: [...this.featureIds].filter(id => !target.has(id)).map(objectId => ({ objectId }))
        });
        if (this.disposed) return;
        for (const edit of result.addFeatureResults) if (!edit.error) this.featureIds.add(edit.objectId);
        for (const edit of result.deleteFeatureResults) if (!edit.error) this.featureIds.delete(edit.objectId);
        if ([...result.addFeatureResults, ...result.updateFeatureResults, ...result.deleteFeatureResults].some(edit => edit.error)) this.options.onError();
      }
    } catch { if (!this.disposed) this.options.onError(); }
    finally { this.writingStations = false; }
  }

  private clearRaster(): void {
    ++this.rasterGeneration;
    if (!this.raster) return;
    if (!this.view.destroyed) this.map.remove(this.raster);
    this.raster.destroy();
    this.raster = undefined;
    this.rasterSource = undefined;
  }
  private clearWind(): void {
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.headContext.clearRect(0, 0, this.heads.width, this.heads.height);
    for (const particle of this.particles) particle.path.length = 0;
  }
  private toGeographic(point: Point): Point | null {
    if (point.spatialReference.isWGS84) return point;
    return point.spatialReference.isWebMercator ? webMercatorUtils.webMercatorToGeographic(point) as Point : projectOperator.execute(point, this.wgs84) as Point;
  }
  private screen(lon: number, lat: number): { x: number; y: number } | null {
    let point = new Point({ longitude: lon, latitude: lat });
    if (!this.spatial.isWGS84 && !this.spatial.isWebMercator) point = projectOperator.execute(point, this.spatial) as Point;
    return point ? this.view.toScreen(point) : null;
  }

  private borderRings(): number[][][] {
    if (!this.projectedBorder) {
      if (this.spatial.isWGS84) this.projectedBorder = swissBoundaryRings;
      else {
        const polygon = new Polygon({ rings: swissBoundaryRings, spatialReference: this.wgs84 });
        const projected = this.spatial.isWebMercator ? webMercatorUtils.geographicToWebMercator(polygon) : projectOperator.execute(polygon, this.spatial);
        this.projectedBorder = (projected as Polygon | null)?.rings ?? [];
      }
    }
    return this.projectedBorder;
  }

  private borderPath(position: (x: number, y: number) => { x: number; y: number }): Path2D {
    const path = new Path2D();
    for (const ring of this.borderRings()) {
      ring.forEach(([x, y], index) => {
        const point = position(x, y);
        if (index === 0) path.moveTo(point.x, point.y);
        else path.lineTo(point.x, point.y);
      });
      path.closePath();
    }
    return path;
  }

  private clippedImage(image: HTMLCanvasElement, extent: Extent): HTMLCanvasElement {
    // Trace the border at display resolution rather than drawing a staircase of forecast cells.
    const output = document.createElement('canvas');
    const scale = Math.max(1, 1600 / Math.max(image.width, image.height));
    output.width = Math.round(image.width * scale);
    output.height = Math.round(image.height * scale);
    const ctx = output.getContext('2d')!;
    const path = this.borderPath((x, y) => ({
      x: (x - extent.xmin) * output.width / extent.width,
      y: (extent.ymax - y) * output.height / extent.height
    }));
    ctx.clip(path, 'evenodd');
    ctx.drawImage(image, 0, 0, output.width, output.height);
    return output;
  }

  private screenBorder(): Path2D {
    const { center, width, height, rotation, resolution } = this.view;
    const key = [center.x, center.y, width, height, rotation, resolution, this.view.padding.left, this.view.padding.right,
      this.view.padding.top, this.view.padding.bottom].join('/');
    if (this.windClip?.key !== key) {
      const path = this.borderPath((x, y) => this.view.toScreen(new Point({ x, y, spatialReference: this.spatial })));
      this.windClip = { key, path };
    }
    return this.windClip.path;
  }

  private renderRaster(state: ForecastSnapshot): void {
    const { frame, accumulation } = state;
    if (state.displayMode === 'stations' || (!frame && !accumulation) || !state.manifest || !this.projectionReady || this.disposed) return;
    const precipitationHours = mapPrecipitationHours(state);
    const grid = state.manifest.grid, key = JSON.stringify(grid);
    if (this.sampling?.key !== key) {
      const source = new Extent({ xmin: grid.west, ymin: grid.south, xmax: grid.east, ymax: grid.north, spatialReference: this.wgs84 });
      const extent = this.spatial.isWGS84 ? source : this.spatial.isWebMercator ? webMercatorUtils.geographicToWebMercator(source) as Extent : projectOperator.execute(source, this.spatial) as Extent;
      if (!extent) { this.options.onError(); return; }
      let indices: Array<number | null>;
      if (this.spatial.isWGS84 || this.spatial.isWebMercator) indices = rasterIndices(grid, extent, this.spatial.isWebMercator);
      else {
        const points: Point[] = [];
        for (let y = 0; y < grid.height; y++) for (let x = 0; x < grid.width; x++) points.push(new Point({
          x: extent.xmin + (x + .5) * extent.width / grid.width,
          y: extent.ymax - (y + .5) * extent.height / grid.height, spatialReference: this.spatial }));
        const geographic = projectOperator.executeMany(points, this.wgs84) as Point[];
        indices = geographic.map(p => p ? indexAt(grid, p.x, p.y) : null);
      }
      this.sampling = { key, extent, indices };
    }
    const image = document.createElement('canvas');
    image.width = grid.width; image.height = grid.height;
    const context = image.getContext('2d')!, pixels = context.createImageData(grid.width, grid.height);
    this.sampling.indices.forEach((index, i) => {
      if (index === null) return;
      const value = accumulation ? accumulation.precipitation[index] : valueAt(frame!, state.metric, index);
      if (value === null) return;
      const hidden = !showsOnRaster(state.metric, value);
      // A quiet speed backdrop lets the opaque coloured flow remain readable.
      const rgb = color(state.metric, value, state.colorRamps?.[state.metric], precipitationHours), offset = i * 4;
      pixels.data[offset] = rgb[0]; pixels.data[offset + 1] = rgb[1]; pixels.data[offset + 2] = rgb[2];
      pixels.data[offset + 3] = hidden ? 0 : state.metric === 'wind' ? 128 : 255;
    });
    context.putImageData(pixels, 0, 0);
    const element = new ImageElement({ image: this.options.clipToSwitzerland ? this.clippedImage(image, this.sampling.extent) : image, georeference: new ExtentAndRotationGeoreference({ extent: this.sampling.extent }) });
    const generation = ++this.rasterGeneration;
    // In 4.32, assigning ImageElement.image does not reload its content.
    // Prepare a new element, then replace it atomically in the SAME layer.
    void element.load().then(() => {
      if (this.disposed || generation !== this.rasterGeneration) return;
      if (this.rasterSource && this.raster) this.rasterSource.elements.splice(0, this.rasterSource.elements.length, element);
      else {
        this.rasterSource = new LocalMediaElementSource({ elements: [element] });
        this.raster = new MediaLayer({ listMode: 'hide', source: this.rasterSource, copyright: this.options.clipToSwitzerland ? '© swisstopo' : '' });
        this.map.add(this.raster, 0);
      }
      this.updateRasterTitle(state);
      this.raster!.opacity = this.state!.opacity / 100;
    }).catch(() => { if (!this.disposed && generation === this.rasterGeneration) this.options.onError(); });
  }

  private animate = (now: number): void => {
    if (this.disposed) return;
    this.animation = requestAnimationFrame(this.animate);
    const width = this.view.width, height = this.view.height, state = this.state;
    if (this.canvas.width !== width || this.canvas.height !== height) { this.canvas.width = this.heads.width = width; this.canvas.height = this.heads.height = height; this.clearWind(); }
    if (state?.displayMode === 'stations' || state?.metric !== 'wind' || !state.wind || !this.windField.ready || !state.manifest || !this.projectionReady || !this.options.isActive() || !this.view.stationary || document.hidden) { this.clearWind(); return; }
    if (now - this.lastAnimation < 33) return;
    if (now - this.lastAnimation > 1000) this.clearWind();
    const step = Math.min(2, (now - this.lastAnimation) / 33 || 1);
    this.lastAnimation = now;
    const grid = state.manifest.grid;
    const sample = (x: number, y: number) => {
      const mapPoint = this.view.toMap({ x, y }), point = mapPoint && this.toGeographic(mapPoint);
      if (!point || point.longitude == null || point.latitude == null) return null;
      const lon = point.longitude, lat = point.latitude;
      const vector = this.windField.sampleAt(grid, lon, lat, this.reducedMotion.matches ? Infinity : now);
      return vector ? { lon, lat, ...vector } : null;
    };
    const ctx = this.context;
    const heads = this.headContext;
    heads.clearRect(0, 0, width, height);
    const arrowsOnly = state.windMode === 'arrows' || this.reducedMotion.matches;
    if (arrowsOnly) this.clearWind();
    ctx.clearRect(0, 0, width, height);
    if (this.options.clipToSwitzerland) {
      const border = this.screenBorder();
      ctx.save(); ctx.clip(border, 'evenodd');
      heads.save(); heads.clip(border, 'evenodd');
    }
    ctx.lineCap = heads.lineCap = 'round'; ctx.lineJoin = heads.lineJoin = 'round';
    const corners = [this.screen(grid.west, grid.north), this.screen(grid.east, grid.north),
      this.screen(grid.east, grid.south), this.screen(grid.west, grid.south)];
    const area = corners.every((point): point is { x: number; y: number } => point !== null)
      ? visibleWindArea(corners, width, height) : width * height;
    const count = area > 0 ? Math.min(this.particles.length, Math.max(35, Math.round(area / 2800))) : 0;
    const particles = this.particles.slice(0, count);
    if (!arrowsOnly) for (const particle of particles) {
      if ((particle.age += step) > 220 || particle.x < 0 || particle.x > 1 || particle.y < 0 || particle.y > 1) { particle.x = Math.random(); particle.y = Math.random(); particle.age = 0; particle.path.length = 0; }
      const x = particle.x * width, y = particle.y * height, wind = sample(x, y);
      if (!wind || Math.hypot(wind.u, wind.v) < .2) { particle.age = 221; continue; }
      const to = this.screen(wind.lon + wind.u / Math.max(.2, Math.cos(wind.lat * Math.PI / 180)) * .0008, wind.lat + wind.v * .0008);
      if (!to) continue;
      particle.speed = Math.hypot(wind.u, wind.v); particle.band = windSpeedBand(particle.speed);
      const dx = to.x - x, dy = to.y - y, scale = step * windTravelPixels(particle.speed) / Math.max(.000001, Math.hypot(dx, dy));
      const nx = x + dx * scale, ny = y + dy * scale;
      if (!particle.path.length) particle.path.push({ x, y });
      particle.path.push({ x: nx, y: ny });
      if (particle.path.length > 56) particle.path.shift();
      particle.x = nx / width; particle.y = ny / height;
    }
    // Group by speed to keep the same colours as the legend without one draw
    // call per segment. Tails retain the existing taper and fade.
    const groups = new Map<number, typeof particles>();
    if (!arrowsOnly) for (const particle of particles) {
      if (particle.path.length < 2 || particle.age > 220) continue;
      if (!groups.has(particle.band)) groups.set(particle.band, []);
      groups.get(particle.band)!.push(particle);
    }
    for (let age = 0; age < 6; age++) for (const [band, group] of groups) {
      ctx.beginPath();
      for (const particle of group) {
        const path = particle.path, length = path.length - 1;
        const start = Math.floor(length * age / 6), end = Math.floor(length * (age + 1) / 6);
        if (end <= start) continue;
        ctx.moveTo(path[start].x, path[start].y);
        for (let i = start + 1; i <= end; i++) ctx.lineTo(path[i].x, path[i].y);
      }
      const strength = (age + 1) / 6;
      ctx.globalAlpha = strength;
      ctx.strokeStyle = windOutline; ctx.lineWidth = 1 + strength * 2.5; ctx.stroke();
      ctx.strokeStyle = this.windColors[band]; ctx.lineWidth = .4 + strength * 1.3; ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (!arrowsOnly) for (const particle of particles) {
      const path = particle.path;
      if (path.length < 3 || particle.age > 220) continue;
      const tip = path[path.length - 1], previous = path[path.length - 3], angle = Math.atan2(tip.y - previous.y, tip.x - previous.x);
      heads.save(); heads.translate(tip.x, tip.y); heads.rotate(angle);
      const length = 5.5 + Math.min(2.5, particle.speed * .1);
      heads.beginPath(); heads.moveTo(2, 0); heads.lineTo(-length, -length * .55); heads.lineTo(-length * .7, 0); heads.lineTo(-length, length * .55); heads.closePath();
      heads.fillStyle = this.windColors[particle.band]; heads.fill();
      heads.strokeStyle = windOutline; heads.lineWidth = 1.5; heads.stroke(); heads.restore();
    }
    if (state.windMode !== 'particles' || arrowsOnly) for (let y = 40; y < height; y += 60) for (let x = 40; x < width; x += 60) {
      const wind = sample(x, y); if (!wind || Math.hypot(wind.u, wind.v) < .2) continue;
      const to = this.screen(wind.lon + wind.u * .001 / Math.cos(wind.lat * Math.PI / 180), wind.lat + wind.v * .001); if (!to) continue;
      const speed = Math.hypot(wind.u, wind.v), length = windArrowLength(speed);
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(to.y - y, to.x - x));
      ctx.beginPath(); ctx.moveTo(-length / 2, 0); ctx.lineTo(length / 2, 0); ctx.lineTo(length / 2 - 5, -3); ctx.moveTo(length / 2, 0); ctx.lineTo(length / 2 - 5, 3);
      ctx.strokeStyle = windOutline; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.strokeStyle = this.windColors[windSpeedBand(speed)]; ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore();
    }
    if (this.options.clipToSwitzerland) { heads.restore(); ctx.restore(); }
  };

  goHome(): void { if (this.options.isActive()) void this.view.goTo(new Extent({ xmin: 5.8, ymin: 45.65, xmax: 10.6, ymax: 47.95, spatialReference: this.wgs84 })).catch(() => {}); }
  private closeOwnedPopup(): void {
    const selected = this.view.popup?.selectedFeature;
    if (!this.view.destroyed && (selected?.layer === this.observed || selected?.layer === this.marker)) this.view.closePopup();
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.animation);
    this.clickHandle.remove(); this.popupHandle.remove();
    this.closeOwnedPopup();
    if (this.surface) this.surface.style.cursor = this.oldCursor;
    this.canvas.remove(); this.heads.remove(); this.windField.clear(); this.clearRaster();
    for (const layer of [this.observed, this.marker]) { if (!this.view.destroyed) this.map.remove(layer); layer.destroy(); }
  }
}
