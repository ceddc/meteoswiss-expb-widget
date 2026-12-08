/** @jsx jsx */
import { React, jsx } from 'jimu-core';
import { withStoreThemeIntlRender } from 'jimu-for-test';
import { act, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { WeatherDetails, WeatherPopup } from '../src/runtime/weather-popup';
import { WeatherPanel } from '../src/runtime/weather-panel';
import fetchMock from 'jest-fetch-mock';
import { ForecastStore, initialSnapshot } from '../src/shared/forecast-store';
import { samplePoint, withPrecipitationTotals } from '../src/shared/point-forecast';
import { color } from '../src/shared/weather';
import messages from '../src/runtime/translations/default';
import { registerCalciteTestElements } from './calcite-elements';

jest.mock('esri/core/reactiveUtils', () => ({ __esModule: true,
  default: function(properties) { Object.assign(this, properties); }, watch: jest.fn()
}));
const run = '2026-10-17T08:00:00Z';
const manifest = { run, model: 'ICON-CH2', grid: { west: 6, east: 8, south: 45, north: 47, width: 2, height: 2 },
  frames: [0,1,48].map(hour => ({ hour, validTime: new Date(Date.parse(run) + hour * 3_600_000).toISOString() })) } as any;
const frame = { u: [3,0,0,0], v: [4,0,0,0], temperature: [10,0,0,0], precipitation: [.1,0,0,0], snow: [2,0,0,0] } as any;
const state = { ...initialSnapshot(), status: 'ready' as const, model: 'ch2' as const, manifest, frame, pointForecastStart: Date.parse(run),
  station: { id: 'NEU', name: 'Neuchâtel', lon: 6.5, lat: 46.5, time: run, wind: 12, precipitation: .4, temperature: 15, direction: 180, gust: 20, altitude: 485 },
  pointForecast: { status: 'ready' as const, manifest, hours: manifest.frames.map((_, index) => samplePoint(manifest, index, { ...frame, temperature: [10 + index,0,0,0] }, 6.5, 46.5)) } };
let store: ForecastStore;
const render = () => withStoreThemeIntlRender(true, undefined, 'fr', messages);
beforeAll(registerCalciteTestElements);
beforeEach(() => { store = new ForecastStore('https://example.test/data/', 'wind', jest.fn()); });
afterEach(() => { cleanup(); store.dispose(); jest.restoreAllMocks(); jest.useRealTimers(); });

test('popup charts are read-only and independent of map time, model and errors', () => {
  const retry = jest.fn();
  const ui = render()(<WeatherDetails state={state} onRetry={retry} />);
  const observation = within(ui.getByRole('region', { name: 'Observation' }));
  expect(observation.getByText('Pluie sur 10 min')).toBeTruthy(); expect(observation.getByText(/0,4/)).toBeTruthy();
  expect(observation.getByText(/15/)).toBeTruthy(); expect(observation.getByText(/20/)).toBeTruthy();
  const observedTime = observation.getByText(/17 oct./).textContent;
  expect(ui.queryByRole('img')).toBeNull();
  fireEvent.click(ui.getByRole('tab', { name: 'Prévisions 48 h' }));
  expect(ui.container.querySelectorAll('[data-chart-metric]')).toHaveLength(1);
  expect(ui.getByRole('img', { name: /Vent sur 48 h/ })).toBeTruthy();
  expect(ui.getByText('Pluie sur 1 h')).toBeTruthy();
  expect(ui.queryByRole('slider')).toBeNull();
  const chart = ui.getByRole('img', { name: /^Vent sur 48 h/ });
  jest.spyOn(chart, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 300 } as DOMRect);
  fireEvent(chart, new MouseEvent('pointermove', { clientX: 292, bubbles: true }));
  expect(ui.container.querySelector('[data-reading="temperature"]')!.textContent).toContain('12');
  fireEvent.click(chart); expect(retry).not.toHaveBeenCalled();
  const mapChanged = { ...state, frameIndex: 2, model: 'ch1', manifest: { ...manifest, model: 'OTHER MAP MODEL' }, status: 'model-error' };
  ui.rerender(<WeatherDetails state={mapChanged} onRetry={retry} />);
  expect(ui.container.querySelector('[data-reading="temperature"]')!.textContent).toContain('12');
  fireEvent.pointerLeave(chart);
  expect(ui.container.querySelector('[data-reading="temperature"]')!.textContent).toContain('10');

  expect(ui.getByText(/ICON-CH2/)).toBeTruthy();
  expect(ui.queryByText(/OTHER MAP MODEL/)).toBeNull(); expect(ui.queryByText(/Prévisions indisponibles/)).toBeNull();
  fireEvent.click(ui.getByRole('tab', { name: 'Observations' }));
  expect(within(ui.getByRole('region', { name: 'Observation' })).getByText(/17 oct./).textContent).toBe(observedTime);
});

test('zero station wind is calm while a nonzero wind from zero degrees is north', () => {
  const observation = (wind: number | null, direction: number | null) =>
    <WeatherDetails state={{ ...state, station: { ...state.station, wind, direction } }} onRetry={jest.fn()} />;
  const ui = render()(observation(0, 0));
  const summary = () => ui.container.querySelector('.weather-observation .weather-wind-direction')?.textContent;
  expect(summary()).toBe('Vent calme');
  ui.rerender(observation(5, 0));
  expect(summary()).toBe('De N (0°)');
  ui.rerender(observation(null, null));
  expect(summary()).toBeUndefined();
});

test('forecast arrows rotate toward the flow in their own square viewport', () => {
  const ui = render()(<WeatherDetails initialTab='forecast' state={state} onRetry={jest.fn()} />);
  const arrow = ui.container.querySelector<SVGSVGElement>('.weather-wind-arrow')!;
  expect(arrow.getAttribute('viewBox')).toBe('-6 -6 12 12');
  expect(arrow.closest('.weather-series')).toBeNull();
  const angle = Number(arrow.querySelector('path')!.getAttribute('transform')!.slice(7, -1));
  expect(angle).toBeCloseTo(36.87);
});

test('partial and failed charts expose missing data and a retry; plain points do not claim observations', () => {
  const retry = jest.fn();
  const ui = render()(<WeatherDetails state={{ ...state, station: undefined, point: { lon: 6.5, lat: 46.5 }, pointForecast: { status: 'partial', hours: state.pointForecast.hours } }} onRetry={retry} />);
  expect(ui.container.querySelector('.weather-observation')).toBeNull();
  expect(ui.getByText(/Certaines heures/)).toBeTruthy(); fireEvent.click(ui.getByRole('button', { name: 'Réessayer' }));
  expect(retry).toHaveBeenCalled();
  ui.rerender(<WeatherDetails state={{ ...state, pointForecast: { status: 'error', hours: [] } }} onRetry={retry} />);
  expect(ui.getByText(/Aucune échéance/)).toBeTruthy(); expect(ui.container.querySelector('[data-chart-metric]')).toBeNull();
});

test('forecast header only adds the hovered time and keeps the red map reference unchanged', () => {
  const ui = render()(<WeatherDetails initialTab='forecast' state={state} referenceTime={manifest.frames[0].validTime} onRetry={jest.fn()} />);
  const header=ui.container.querySelector('.weather-forecast-header')!;
  expect(header?.querySelector('time') ?? null).toBeNull();
  expect(ui.getByRole('tab',{name:'Observations'})).toBeTruthy();
  const marker=ui.container.querySelector('[data-now-marker]')!.getAttribute('d');
  const chart=ui.getByRole('img',{name:/^Vent sur 48 h/});
  jest.spyOn(chart,'getBoundingClientRect').mockReturnValue({left:0,width:300} as DOMRect);
  fireEvent(chart,new MouseEvent('pointermove',{clientX:292,bubbles:true}));
  expect(ui.container.querySelector('.weather-forecast-header time')?.getAttribute('datetime')).toBe(manifest.frames[2].validTime);
  expect(ui.container.querySelector('[data-reading="temperature"]')!.textContent).toContain('12');
  expect(ui.container.querySelector('[data-now-marker]')!.getAttribute('d')).toBe(marker);
  fireEvent.pointerLeave(chart); expect(ui.container.querySelector('.weather-forecast-header time')).toBeNull();
  expect(ui.container.querySelector('[data-reading="temperature"]')!.textContent).toContain('10');
});

test('popup charts use one accent and retain a distinct red temporal reference', () => {
  const ui=render()(<WeatherDetails initialTab='forecast' state={state} referenceTime={manifest.frames[0].validTime} onRetry={jest.fn()} />);
  const paints=[...ui.container.querySelectorAll('.weather-chart path[stroke-width="2.5"],.weather-chart rect')].map(el=>el.getAttribute('stroke')??el.getAttribute('fill'));
  expect(new Set(paints).size).toBe(1); expect(paints.length).toBeGreaterThan(0);
  expect(ui.container.querySelector('[data-now-marker]')!.getAttribute('stroke')).not.toBe(paints[0]);
  expect(ui.container.querySelectorAll('.weather-chart-range')).toHaveLength(0);
  expect(ui.getByRole('img',{name:/Vent sur 48 h, de 18 à 18/}).querySelector('title')?.textContent).toContain('18');
});

test('wind direction keeps its row for north, calm and unavailable samples', () => {
  const withWind=(wind:number|null,direction:number|null)=>({...state,pointForecast:{...state.pointForecast,hours:[{...state.pointForecast.hours[0],wind,direction},...state.pointForecast.hours.slice(1)]}});
  const ui=render()(<WeatherDetails initialTab='forecast' state={withWind(10,0)} referenceTime={manifest.frames[0].validTime} onRetry={jest.fn()} />);
  const row=ui.container.querySelector('.weather-summary .weather-wind-direction')!;
  expect(row.textContent).toBe('De N (0°)');
  ui.rerender(<WeatherDetails initialTab='forecast' state={withWind(0,null)} referenceTime={manifest.frames[0].validTime} onRetry={jest.fn()} />);
  expect(ui.container.querySelector('.weather-summary .weather-wind-direction')).toBe(row); expect(row.textContent).toBe('Vent calme');
  expect(ui.container.querySelector('[data-reading="wind"]')!.textContent).toContain('0');
  ui.rerender(<WeatherDetails initialTab='forecast' state={withWind(null,null)} referenceTime={manifest.frames[0].validTime} onRetry={jest.fn()} />);
  expect(ui.container.querySelector('.weather-summary .weather-wind-direction')).toBe(row); expect(row.textContent).toBe('Direction --');
  expect(ui.container.querySelector('[data-reading="wind"]')!.textContent).toContain('--');
});

test('automatic playback keeps native popup rows and curves mounted through calm wind and frame loading', async () => {
  jest.useFakeTimers({ now: Date.parse(run) }); fetchMock.resetMocks(); store.dispose();
  const catalogue = { ...manifest, schemaVersion: 1, frames: [0,1,2].map(hour => ({ hour,
    validTime: new Date(Date.parse(run) + hour * 3_600_000).toISOString(), path: `run/${String(hour).padStart(3,'0')}.json` })) };
  const frames = catalogue.frames.map((entry, hour) => ({ ...frame, run, hour, validTime: entry.validTime,
    u: [hour === 0 ? 3 : 0,0,0,0], v: [hour === 0 ? 4 : hour === 1 ? 0 : -1,0,0,0],
    temperature: [10+hour,0,0,0], precipitation: [(hour+1)/10,0,0,0], snow: [2+hour,0,0,0] }));
  let delayFrame = false;
  fetchMock.mockResponse(async request => {
    if (/ch[12]\.json$/.test(request.url)) return JSON.stringify(catalogue);
    const hour = Number(request.url.match(/(\d{3})\.json$/)![1]);
    if (delayFrame && hour === 1) await new Promise(resolve => setTimeout(resolve,40));
    return JSON.stringify(frames[hour]);
  });
  const container=document.createElement('div'); document.body.append(container);
  const feature:any={layer:{},attributes:{ObjectID:1}};
  const view:any={width:800,destroyed:false,popup:{container:document.createElement('div'),dockOptions:{},visibleElements:{}}};
  let rerender: ((next: ReturnType<typeof initialSnapshot>) => void) | undefined;
  store=new ForecastStore('https://example.test/data/','wind',next=>rerender?.(next));
  await store.loadModel(); await store.selectStation(state.station); await store.loadPointForecast();
  const surface=(next:ReturnType<typeof initialSnapshot>)=><React.Fragment>
    <WeatherPanel state={next} store={store} mapError={false} onInspect={jest.fn()} />
    <WeatherPopup initialStationTab='forecast' view={view} state={next} store={store} feature={feature} container={container} />
  </React.Fragment>;
  const ui=render()(surface(store.snapshot)); rerender=next=>ui.rerender(surface(next));
  const row=container.querySelector('.weather-summary .weather-wind-direction')!, charts=[...container.querySelectorAll('.weather-chart')];
  const paths=()=>[...container.querySelectorAll('path[stroke-width="2.5"],rect')].map(el=>el.outerHTML);
  const originalPaths=paths(), change=ui.getByRole('button',{name:'Changer de point'}), status=ui.container.querySelector('.meteo-status')!;
  delayFrame=true; fireEvent.click(ui.getByRole('button',{name:'Lire'}));
  await act(async()=>{await jest.advanceTimersByTimeAsync(500);});
  expect(store.snapshot.status).toBe('loading-frame'); expect(store.snapshot.frame).toBeUndefined();
  expect(ui.getByRole('button',{name:'Changer de point'})).toBe(change); expect(change.hasAttribute('disabled')).toBe(false);
  expect(status.querySelector('[data-weather-spinner]')).toBeTruthy(); expect(status.contains(change)).toBe(false);
  expect(row.textContent).toBe('Vent calme'); expect(container.querySelector('.weather-summary .weather-wind-direction')).toBe(row);
  expect([...container.querySelectorAll('[data-reading]')].map(el=>el.textContent)).toEqual(['0 km/h','11 °C','0,2 mm','3 cm']);
  expect([...container.querySelectorAll('[data-now-marker]')].map(el=>el.getAttribute('d'))).toEqual(['M150 2V58']);
  expect(container.querySelector('.weather-current-time time')!.getAttribute('datetime')).toBe(catalogue.frames[1].validTime);
  await act(async()=>{await jest.advanceTimersByTimeAsync(40);});
  expect(store.snapshot.status).toBe('ready'); expect(status.querySelector('[data-weather-spinner]')).toBeNull();
  await act(async()=>{await jest.advanceTimersByTimeAsync(1200);});
  expect(row.textContent).toBe('De N (0°)'); expect(container.querySelector('.weather-summary .weather-wind-direction')).toBe(row);
  expect([...container.querySelectorAll('[data-reading]')].map(el=>el.textContent)).toEqual(['3,6 km/h','12 °C','0,3 mm','4 cm']);
  expect([...container.querySelectorAll('[data-now-marker]')].map(el=>el.getAttribute('d'))).toEqual(['M292 2V58']);
  expect([...container.querySelectorAll('.weather-chart')]).toEqual(charts); expect(paths()).toEqual(originalPaths);
  fireEvent.click(ui.getByRole('button',{name:'Pause'}));
  await act(async()=>{await jest.advanceTimersByTimeAsync(5000);});
  expect(store.snapshot.frameIndex).toBe(2); expect(store.snapshot.playing).toBe(false);
  ui.unmount(); container.remove(); fetchMock.resetMocks();
});

test('the red current-time reference uses the real clock and updates independently of map or hover time', () => {
  jest.useFakeTimers({ now: Date.parse(run) + 12 * 3_600_000 });
  const ui = render()(<WeatherDetails initialTab='forecast' state={state} onRetry={jest.fn()} />);
  const marker = ui.container.querySelector('[data-now-marker]')!;
  expect(ui.container.querySelectorAll('[data-now-marker]')).toHaveLength(1);
  expect(marker.getAttribute('d')).toBe('M79 2V58');
  expect(ui.getByText(/Maintenant :/)).toBeTruthy(); expect(ui.queryByRole('slider')).toBeNull();
  const before = marker.getAttribute('d');
  act(() => { jest.advanceTimersByTime(60_000); });
  expect(marker.getAttribute('d')).not.toBe(before);
  const clockPosition = marker.getAttribute('d');
  const changedMap = { ...state, frameIndex: 48, model: 'ch1' };
  ui.rerender(<WeatherDetails initialTab='forecast' state={changedMap} onRetry={jest.fn()} />);
  expect(marker.getAttribute('d')).toBe(clockPosition);
});


test('the red reference follows map time and readings without changing the forecast series', () => {
  const ui = render()(<WeatherDetails initialTab='forecast' state={state} referenceTime={manifest.frames[0].validTime} onRetry={jest.fn()} />);
  expect(ui.container.querySelector('[data-now-marker]')!.getAttribute('d')).toBe('M8 2V58');
  ui.rerender(<WeatherDetails initialTab='forecast' state={state} referenceTime={manifest.frames[2].validTime} onRetry={jest.fn()} />);
  expect(ui.container.querySelector('[data-now-marker]')!.getAttribute('d')).toBe('M292 2V58');
  expect(ui.container.querySelector('[data-reading="temperature"]')!.textContent).toContain('12');
  expect(ui.getByText(/Carte :/)).toBeTruthy(); expect(ui.queryByRole('slider')).toBeNull();
  ui.rerender(<WeatherDetails initialTab='forecast' state={state} referenceTime='2026-10-30T08:00:00Z' onRetry={jest.fn()} />);
  expect(ui.container.querySelector('[data-now-marker]')).toBeNull();
  expect(ui.getByText(/hors des 48 h/)).toBeTruthy();
  expect(ui.container.querySelector('.weather-summary-time')?.getAttribute('datetime')).toBe(manifest.frames[0].validTime);
  expect(ui.container.querySelector('[data-reading="temperature"]')!.textContent).toBe('10 °C');
  expect(ui.container.querySelectorAll('[data-chart-metric]')).toHaveLength(1);
});

test.each([[800, 'top-right'], [390, 'top-center']])('native popup at %i px docks at %s and reopens without replacing the template', (width, position) => {
  const container = document.createElement('div'); document.body.append(container);
  const feature: any = { layer: {}, attributes: { ObjectID: 1 }, popupTemplate: { title: 'Station', content: () => container } };
  const template=feature.popupTemplate;
  const dockOptions={position:'bottom-left',buttonEnabled:true}, visibleElements={actionBar:true,collapseButton:true};
  const popupRoot=document.createElement('div'); popupRoot.style.setProperty('--calcite-flow-header-background-color','plum');
  const popup: any={selectedFeature:feature,visible:true,dockEnabled:false,dockOptions,visibleElements,container:popupRoot};
  const view: any={width,destroyed:false,popup,openPopup:jest.fn(),closePopup:jest.fn()};
  const active={...state,popupOpen:true};
  const ui=render()(<WeatherPopup view={view} state={active} store={store} feature={feature} container={container} />);
  expect(within(container).getByRole('region',{name:'Météo du lieu'})).toBeTruthy();
  expect(popup.dockEnabled).toBe(true); expect(feature.popupTemplate).toBe(template);
  expect(popup.dockOptions.position).toBe(position);
  expect(popupRoot.style.getPropertyValue('--calcite-flow-header-background-color')).not.toBe('plum');
  expect(popupRoot.style.getPropertyValue('--calcite-flow-header-background-color')).toBe(popupRoot.style.getPropertyValue('--calcite-flow-background-color'));
  for(let i=0;i<3;i++){
    popup.visible=false;
    ui.rerender(<WeatherPopup view={view} state={{...state,popupOpen:false}} store={store} feature={feature} container={container} />);
    expect(container.querySelector('.meteo-weather-popup')).toBeNull();
    expect(popupRoot.style.getPropertyValue('--calcite-flow-header-background-color')).toBe('plum');
    popup.visible=true;
    ui.rerender(<WeatherPopup view={view} state={active} store={store} feature={feature} container={container} />);
    expect(container.querySelector('.meteo-weather-popup')).toBeTruthy();
  }
  expect(view.openPopup).not.toHaveBeenCalled(); expect(view.closePopup).not.toHaveBeenCalled();
  expect(feature.popupTemplate).toBe(template);
  popup.selectedFeature={layer:{},attributes:{ObjectID:7}};ui.unmount();
  expect(view.closePopup).not.toHaveBeenCalled(); expect(popup.dockOptions).toBe(dockOptions);
  expect(popupRoot.style.getPropertyValue('--calcite-flow-header-background-color')).toBe('plum');
  expect(visibleElements.actionBar).toBe(true);container.remove();
});

test.each([
  ['en-GB', '48-hour forecast', 'Source: MeteoSwiss'],
  ['de-CH', '48-Stunden-Prognose', 'Quelle: MeteoSchweiz'],
  ['it-CH', 'Previsioni a 48 ore', 'Fonte: MeteoSvizzera'],
  ['rm', 'Previsiuns per 48 uras', 'Funtauna: MeteoSvizra']
])('location forecast and credit follow %s', (locale, heading, credit) => {
  const ui = withStoreThemeIntlRender(true, undefined, locale)(<WeatherDetails initialTab='forecast' state={state} onRetry={jest.fn()} />);
  expect(ui.getByRole('tab', { name: heading, selected: true })).toBeTruthy();
  expect(ui.getByRole('link', { name: credit }).getAttribute('href')).toBe('https://opendatadocs.meteoswiss.ch/general/download');
  expect(ui.getByRole('link', { name: 'CC BY 4.0' })).toBeTruthy();
});


test('map-matched swatch follows the loaded raster and its configured scale', () => {
  const container = document.createElement('div'); document.body.append(container);
  const view: any = { width: 800, destroyed: false, popup: { container: document.createElement('div'), dockOptions: {}, visibleElements: {} } };
  const feature: any = {};
  const selectedTime = manifest.frames[0].validTime;
  const rain = { ...state, metric: 'precipitation' as const, precipitationHours: 24 as const, popupOpen: true, frame: undefined,
    colorRamps: { precipitation: 'viridis' as const },
    accumulation: { hours: 24 as const, run, hour: 0, validTime: selectedTime, precipitation: [17.23, null, null, null] } };
  const popup = (snapshot: ReturnType<typeof initialSnapshot>) => <WeatherPopup initialStationTab='forecast' state={snapshot} view={view} store={store} feature={feature} container={container} />;
  const ui = render()(popup(rain));
  expect(container.querySelector('[data-reading="precipitation"]')!.textContent).toBe('17,23 mm');
  expect(container.querySelector('[data-chart-metric]')!.getAttribute('data-chart-metric')).toBe('precipitation');
  const expected = color('precipitation', 17.23, 'viridis', 24);
  expect(container.querySelector<HTMLElement>('[data-map-swatch]')!.style.backgroundColor).toBe(`rgb(${expected.join(', ')})`);
  ui.rerender(popup({ ...rain, frameIndex: 1 }));
  expect(container.querySelector('[data-map-swatch]')).toBeNull();
  ui.rerender(popup({ ...rain, accumulation: { ...rain.accumulation, precipitation: [0, 0, 0, 0] } }));
  expect(container.querySelector('[data-map-swatch]')).toBeNull();
  expect(container.querySelector('[data-reading="precipitation"]')!.textContent).toBe('0 mm');
  ui.unmount(); container.remove();
});

test('24-hour point totals require 24 consecutive valid hourly samples', () => {
  const hours = Array.from({ length: 26 }, (_, frameIndex) => ({
    frameIndex, validTime: new Date(Date.parse(run) + frameIndex * 3_600_000).toISOString(), precipitation: .1,
    wind: null, direction: null, temperature: null, snow: null, unavailable: false
  }));
  const totals = withPrecipitationTotals(hours);
  expect(totals[22].precipitation24h).toBeNull();
  expect(totals[23].precipitation24h).toBe(2.4);
  expect(totals[25].precipitation24h).toBe(2.4);
  expect(withPrecipitationTotals(hours.filter((_, i) => i !== 4)).at(-1)?.precipitation24h).toBeNull();
  expect(withPrecipitationTotals(hours.map((hour, i) => i === 6 ? { ...hour, precipitation: null } : hour)).at(-1)?.precipitation24h).toBeNull();
});

test('observations open first and the forecast loads on first use', () => {
  const load = jest.fn();
  const unloaded = { ...state, pointForecast: undefined };
  const ui = render()(<WeatherDetails state={unloaded} onRetry={load} />);
  expect(ui.getByRole('tab', { name: 'Observations', selected: true })).toBeTruthy();
  expect(ui.queryByRole('img')).toBeNull();
  expect(load).not.toHaveBeenCalled();
  fireEvent.click(ui.getByRole('tab', { name: 'Prévisions 48 h' }));
  expect(load).toHaveBeenCalledTimes(1);
  ui.rerender(<WeatherDetails state={state} onRetry={load} />);
  expect(ui.getByRole('img', { name: /^Vent sur 48 h/ })).toBeTruthy();
  fireEvent.click(ui.getByRole('tab', { name: 'Observations' }));
  fireEvent.click(ui.getByRole('tab', { name: 'Prévisions 48 h' }));
  expect(load).toHaveBeenCalledTimes(1);
});

test('a free point opens and loads its forecast directly', () => {
  const load = jest.fn();
  const ui = render()(<WeatherDetails state={{ ...state, station: undefined, pointForecast: undefined }} onRetry={load} />);
  expect(ui.queryByRole('tab')).toBeNull();
  expect(ui.getByRole('heading', { name: 'Prévisions 48 h' })).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(1);
});

test('an observation without a sensor reading keeps the actual wind and reports each missing value', () => {
  const station = { ...state.station, temperature: null, precipitation: null, wind: 21.2, direction: 2, gust: 32.4 };
  const ui = render()(<WeatherDetails state={{ ...state, station }} onRetry={jest.fn()} />);
  const observation = within(ui.getByRole('region', { name: 'Observation' }));
  expect(observation.getAllByText('Non mesurée')).toHaveLength(2);
  expect(observation.getByText(/21,2/)).toBeTruthy();
  expect(observation.getByText(/32,4/)).toBeTruthy();
  expect(observation.getByText('De N (2°)').querySelector('path')?.getAttribute('transform')).toBe('rotate(182)');
});

test('an out-of-range map reading stays separate from the 48-hour forecast values', () => {
  const referenceTime = '2026-10-30T08:00:00Z';
  const ui = render()(<WeatherDetails initialTab='forecast' state={state} referenceTime={referenceTime}
    mapReading={{ metric: 'temperature', total: false, value: 5.8, swatch: 'rgb(172, 213, 194)' }} onRetry={jest.fn()} />);
  const map = ui.container.querySelector('[data-outside-map-reading]')!;
  expect(map.textContent).toContain('5,8');
  expect(map.querySelector('[data-map-swatch]')).toBeTruthy();
  expect(map.closest('.weather-map-reading')!.querySelector('time')!.dateTime).toBe(new Date(referenceTime).toISOString());
  expect(ui.container.querySelector<HTMLTimeElement>('.weather-summary-time')!.dateTime).toBe(manifest.frames[0].validTime);
  expect([...ui.container.querySelectorAll('[data-reading]')].map(el => el.textContent))
    .toEqual(['18 km/h', '10 °C', '0,1 mm', '2 cm']);
  expect(ui.container.querySelector('[data-now-marker]')).toBeNull();
});
