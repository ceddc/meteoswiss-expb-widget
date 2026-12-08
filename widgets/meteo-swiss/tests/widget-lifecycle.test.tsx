/** @jsx jsx */
import { React, jsx, Immutable, appActions, getAppStore } from 'jimu-core';
import { initStore, withStoreThemeIntlRender } from 'jimu-for-test';
import { act, cleanup, fireEvent, waitFor } from '@testing-library/react';
import fetchMock from 'jest-fetch-mock';
import Widget from '../src/runtime/widget';
import { WeatherMap } from '../src/runtime/weather-map';
import { ForecastStore } from '../src/shared/forecast-store';
import messages from '../src/runtime/translations/default';
import * as weather from '../src/shared/weather';

beforeAll(() => {
  if (!customElements.get('calcite-icon')) customElements.define('calcite-icon', class extends HTMLElement {});
});

const mockViews = {};
jest.mock('../src/runtime/weather-popup', () => ({ WeatherPopup: () => null }));
jest.mock('jimu-arcgis', () => ({ JimuMapViewComponent: ({ useMapWidgetId, onActiveViewChange }) => {
  const { React } = jest.requireActual('jimu-core');
  React.useEffect(() => { if (mockViews[useMapWidgetId] !== null) onActiveViewChange(mockViews[useMapWidgetId]); }, [useMapWidgetId]); return null;
} }));
jest.mock('../src/runtime/weather-map', () => ({ WeatherMap: jest.fn().mockImplementation(() => ({ update: jest.fn(), setLanguage: jest.fn(), dispose: jest.fn(), goHome: jest.fn() })) }));
jest.mock('../src/runtime/weather-panel', () => ({ WeatherPanel: ({ state, onInspect }) => {
  const { React } = jest.requireActual('jimu-core');
  return React.createElement('button', { onClick: onInspect, 'data-display-mode': state.displayMode }, state.inspecting ? 'Cliquez sur la carte' : 'Choisir un point');
} }));
function view(type = '2d', mapWidgetId = 'map-1') {
  return { mapWidgetId, view: { type, destroyed: false }, whenJimuMapViewLoaded: jest.fn().mockResolvedValue(undefined), isCached: jest.fn().mockReturnValue(false),
    addCacheListener: jest.fn(), removeCacheListener: jest.fn(), addRestoreListener: jest.fn(), removeRestoreListener: jest.fn() };
}
const props = (mapId = 'map-1') => ({ id: 'weather', config: Immutable({ dataUrl: 'https://example.test/data/', initialMetric: 'wind' }), useMapWidgetIds: [mapId] } as any);
const render = () => withStoreThemeIntlRender(false, undefined, 'fr', messages);
beforeEach(() => { initStore(); fetchMock.resetMocks(); fetchMock.mockReject(new Error('Offline')); (WeatherMap as jest.Mock).mockClear(); mockViews['map-1'] = view(); mockViews['map-2'] = view('2d', 'map-2'); });
afterEach(() => { cleanup(); jest.restoreAllMocks(); });

test('switching the host map and unmounting remove owned renderers, subscriptions and requests', async () => {
  const dispose = jest.spyOn(ForecastStore.prototype, 'dispose');
  const ui = render()(<Widget {...props()} />);
  await ui.findByText('Choisir un point'); const first = (WeatherMap as jest.Mock).mock.results[0].value;
  ui.rerender(<Widget {...props('map-2')} />);
  await waitFor(() => expect(first.dispose).toHaveBeenCalledTimes(1));
  expect(mockViews['map-1'].removeCacheListener).toHaveBeenCalled();
  ui.unmount(); expect(dispose).toHaveBeenCalled();
  for (const result of (WeatherMap as jest.Mock).mock.results) expect(result.value.dispose).toHaveBeenCalledTimes(1);
});

test('forecast loading overlaps host initialization and unmount prevents a late renderer', async () => {
  let finish: () => void;
  mockViews['map-1'].whenJimuMapViewLoaded.mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
  const load = jest.spyOn(ForecastStore.prototype, 'loadModel'), dispose = jest.spyOn(ForecastStore.prototype, 'dispose');
  const ui = render()(<Widget {...props()} />);
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  expect(WeatherMap).not.toHaveBeenCalled();
  ui.unmount(); expect(dispose).toHaveBeenCalled();
  await act(async () => { finish!(); }); expect(WeatherMap).not.toHaveBeenCalled();
});
test('inspection requests map control and stops when another widget owns it', async () => {
  const ui = render()(<Widget {...props()} />); fireEvent.click(await ui.findByText('Choisir un point'));
  expect(getAppStore().getState().mapWidgetsInfo['map-1'].autoControlWidgetId).toBe('weather');
  expect(ui.getByText('Cliquez sur la carte')).toBeTruthy();
  act(() => { getAppStore().dispatch(appActions.requestAutoControlMapWidget('map-1', 'other-tool')); });
  await ui.findByText('Choisir un point');
  expect(getAppStore().getState().mapWidgetsInfo['map-1'].autoControlWidgetId).toBe('other-tool');
  ui.unmount(); expect(getAppStore().getState().mapWidgetsInfo['map-1'].autoControlWidgetId).toBe('other-tool');
});
test('caching the host map pauses playback and releases only this widget control', async () => {
  const pause = jest.spyOn(ForecastStore.prototype, 'pause');
  const ui = render()(<Widget {...props()} />); fireEvent.click(await ui.findByText('Choisir un point'));
  act(() => { mockViews['map-1'].addCacheListener.mock.calls[0][0](); });
  expect(pause).toHaveBeenCalled(); expect(getAppStore().getState().mapWidgetsInfo['map-1'].autoControlWidgetId).toBeFalsy();
  expect(ui.getByText('Choisir un point')).toBeTruthy();
});

test('Escape and one-shot point selection return map control to normal navigation', async () => {
  const ui = render()(<Widget {...props()} />);
  fireEvent.click(await ui.findByText('Choisir un point'));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(ui.getByText('Choisir un point')).toBeTruthy();
  expect(getAppStore().getState().mapWidgetsInfo['map-1'].autoControlWidgetId).toBeFalsy();
  fireEvent.click(ui.getByText('Choisir un point'));
  act(() => { (WeatherMap as jest.Mock).mock.calls[0][1].onPoint(7, 46); });
  expect(ui.getByText('Choisir un point')).toBeTruthy();
  expect(getAppStore().getState().mapWidgetsInfo['map-1'].autoControlWidgetId).toBeFalsy();
});
test('a 3D view receives a French explanation without adding weather resources', async () => {
  mockViews['map-1'] = view('3d'); const ui = render()(<Widget {...props()} />);
  expect(await ui.findByText('Ce widget nécessite une carte 2D.')).toBeTruthy(); expect(WeatherMap).not.toHaveBeenCalled();
});

test.each(['not a URL', 'http://example.com/data/', 42])('an invalid saved data URL shows configuration help and recovers after an edit (%s)', async dataUrl => {
  const ui = render()(<Widget {...props()} config={props().config.set('dataUrl', dataUrl)} />);
  expect(await ui.findByText(messages.meteoConfigure)).toBeTruthy();
  expect(fetchMock).not.toHaveBeenCalled();
  expect(WeatherMap).not.toHaveBeenCalled();
  ui.rerender(<Widget {...props()} />);
  await ui.findByText('Choisir un point');
  expect(WeatherMap).toHaveBeenCalledTimes(1);
});

test('a newly selected map cannot temporarily attach weather to the previous map', async () => {
  mockViews['map-2'] = null; // The framework has not reported the new active view yet.
  const ui = render()(<Widget {...props()} />); await ui.findByText('Choisir un point');
  const previous = (WeatherMap as jest.Mock).mock.results[0].value;
  ui.rerender(<Widget {...props('map-2')} />);
  await ui.findByText('Chargement de la carte...');
  expect(previous.dispose).toHaveBeenCalledTimes(1);
  expect(WeatherMap).toHaveBeenCalledTimes(1);
});

test('an old initial layer excluded by admin choices starts on the first allowed layer', async () => {
  const config = Immutable({ dataUrl: 'https://example.test/data/', initialMetric: 'wind', enabledMetrics: ['temperature'] });
  const ui = render()(<Widget {...props()} config={config} />); await ui.findByText('Choisir un point');
  const map = (WeatherMap as jest.Mock).mock.results[0].value;
  expect(map.update).toHaveBeenCalled();
  expect(map.update.mock.calls.every(([state]) => state.metric === 'temperature')).toBe(true);
});

test('configured CH2 starts first and palette changes update the same renderer without fetching again', async () => {
  const config=Immutable({dataUrl:'https://example.test/data/',initialMetric:'wind',initialModel:'ch2',colorRamps:{wind:'viridis'}});
  const ui=render()(<Widget {...props()} config={config} />); await ui.findByText('Choisir un point');
  expect(fetchMock.mock.calls[0][0]).toBe('https://example.test/data/ch2.json');
  const renderer=(WeatherMap as jest.Mock).mock.results[0].value,requests=fetchMock.mock.calls.length;
  expect(renderer.update.mock.calls.at(-1)[0].model).toBe('ch2');
  ui.rerender(<Widget {...props()} config={config.set('colorRamps',{wind:'cividis'})} />);
  await waitFor(()=>expect(renderer.update.mock.calls.at(-1)[0].colorRamps.wind).toBe('cividis'));
  expect(WeatherMap).toHaveBeenCalledTimes(1); expect(fetchMock.mock.calls).toHaveLength(requests);
  ui.rerender(<Widget {...props()} config={config.set('layerOpacity',{wind:10,temperature:90})} />);
  await waitFor(()=>expect(renderer.update.mock.calls.at(-1)[0].opacity).toBe(10));
  expect(WeatherMap).toHaveBeenCalledTimes(1); expect(fetchMock.mock.calls).toHaveLength(requests);
  ui.rerender(<Widget {...props()} />);
  await waitFor(()=>expect(WeatherMap).toHaveBeenCalledTimes(2));
  expect(fetchMock.mock.calls.some(([url])=>String(url).endsWith('/ch1.json'))).toBe(true);
});

test('changing admin display mode cleans up owned resources and loads only the new content', async () => {
  const config=Immutable({dataUrl:'https://example.test/data/',initialMetric:'wind',displayMode:'stations'});
  const ui=render()(<Widget {...props()} config={config} />); await ui.findByText('Choisir un point');
  expect(fetchMock.mock.calls.every(([url])=>!String(url).endsWith('.json'))).toBe(true);
  const first=(WeatherMap as jest.Mock).mock.results[0].value,calls=fetchMock.mock.calls.length;
  ui.rerender(<Widget {...props()} config={config.set('displayMode','forecast')} />);
  await waitFor(()=>expect(WeatherMap).toHaveBeenCalledTimes(2)); expect(first.dispose).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls.slice(calls).map(([url])=>url)).toEqual(['https://example.test/data/ch1.json']);
});

test('station-only controls initialize correctly before a slow station response', async () => {
  jest.spyOn(weather,'loadStations').mockImplementation(()=>new Promise(()=>{}));
  const config=Immutable({dataUrl:'https://example.test/data/',initialMetric:'wind',displayMode:'stations'});
  const ui=render()(<Widget {...props()} config={config} />);
  const panel=await ui.findByText('Choisir un point'); expect(panel.getAttribute('data-display-mode')).toBe('stations');
  expect(fetchMock).not.toHaveBeenCalled();
  expect((WeatherMap as jest.Mock).mock.results[0].value.update.mock.calls.at(-1)[0].status).toBe('ready');
});

test('native repeated selection is idempotent and the same station reopens after dismissal', async () => {
  const select = jest.spyOn(ForecastStore.prototype, 'selectStation');
  const ui = render()(<Widget {...props()} />); await ui.findByText('Choisir un point');
  const options=(WeatherMap as jest.Mock).mock.calls[0][1];
  const station={id:'GVE',lon:6.1,lat:46.2,name:'Geneve'};
  const layer={},feature={layer,attributes:{ObjectID:1}};
  await act(async()=>{options.onStation(station,feature);options.onStation(station,{layer,attributes:{ObjectID:1}});});
  expect(select).toHaveBeenCalledTimes(1);
  await act(async()=>{options.onPopupDismiss();options.onStation(station,feature);});
  expect(select).toHaveBeenCalledTimes(2);
});

test('runtime follows the host by default and allows a language override only when enabled', async () => {
  const config = props().config.set('dataUrl', '').set('language', 'it');
  const ui = render()(<Widget {...props()} config={config} />);
  expect(ui.container.querySelector('.jimu-widget[lang]')?.getAttribute('lang')).toBe('fr');
  expect(ui.queryByRole('button', { name: /^Langue/ })).toBeNull();
  ui.rerender(<Widget {...props()} config={config.set('showLanguageSwitcher', true)} />);
  expect(ui.container.querySelector('.jimu-widget[lang]')?.getAttribute('lang')).toBe('it');
  fireEvent.click(ui.getByRole('button', { name: /^Lingua/ }));
  fireEvent.click(await ui.findByText('Deutsch'));
  expect(ui.container.querySelector('.jimu-widget[lang]')?.getAttribute('lang')).toBe('de');
  ui.rerender(<Widget {...props()} config={config.set('showLanguageSwitcher', false)} />);
  expect(ui.container.querySelector('.jimu-widget[lang]')?.getAttribute('lang')).toBe('fr');
  expect(ui.queryByRole('button', { name: /^Langue/ })).toBeNull();
});
