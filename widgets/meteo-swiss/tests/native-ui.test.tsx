/** @jsx jsx */
import { React, jsx, Immutable } from 'jimu-core';
import { withStoreThemeIntlRender } from 'jimu-for-test';
import { fireEvent, cleanup, within } from '@testing-library/react';
import { WeatherPanel } from '../src/runtime/weather-panel';
import Setting from '../src/setting/setting';
import { ForecastStore, initialSnapshot } from '../src/shared/forecast-store';
import messages from '../src/runtime/translations/default';
import settingMessages from '../src/setting/translations/default';
import { enabledMetrics } from '../src/shared/config-validation';
import { registerCalciteTestElements } from './calcite-elements';

beforeAll(registerCalciteTestElements);

function selectMetric(container: HTMLElement, metric: string) {
  const item = container.querySelector<HTMLCalciteSegmentedControlItemElement>(`[data-metric="${metric}"]`)!;
  const group = item.closest('calcite-segmented-control')!;
  group.value = item.value;
  fireEvent(group, new CustomEvent('calciteSegmentedControlChange'));
}

jest.mock('jimu-ui/advanced/setting-components', () => {
  const actual = jest.requireActual('jimu-ui/advanced/setting-components');
  const { React } = jest.requireActual('jimu-core');
  return { ...actual, MapWidgetSelector: ({ onSelect }) => React.createElement('button', { onClick: () => onSelect(['map-1', 'map-2']) }, 'Choisir la carte de test') };
});
afterEach(cleanup);

test('older configurations default to the Swiss boundary and the admin can restore either extent', () => {
  const config = Immutable({ dataUrl: 'https://example.test/data/', initialMetric: 'snow' });
  const save = jest.fn();
  const render = (value: typeof config) => <Setting {...({ id: 'weather', config: value, onSettingChange: save } as any)} />;
  const ui = withStoreThemeIntlRender(true, undefined, 'fr', settingMessages)(render(config));
  const checkbox = ui.getByRole('checkbox', { name: 'Limiter la météo au territoire suisse' }) as HTMLInputElement;
  expect(checkbox.checked).toBe(true);
  fireEvent.click(checkbox);
  const next = save.mock.calls[0][0].config;
  expect(next).toEqual({ ...config, clipToSwitzerland: false });
  ui.rerender(render(next));
  expect(checkbox.checked).toBe(false);
  fireEvent.click(checkbox);
  expect(save.mock.calls[1][0].config.clipToSwitzerland).toBe(true);
});

test('admin can set a preferred model without mutating layers, palettes or the saved input', async () => {
  const config=Immutable({dataUrl:'https://example.test/data/',initialMetric:'snow',colorRamps:{snow:'pubu'}}),save=jest.fn();
  const ui=withStoreThemeIntlRender(true,undefined,'fr',settingMessages)(<Setting {...({id:'weather',config,onSettingChange:save} as any)} />);
  const model=ui.getByRole('button',{name:/Horizon des prévisions/});
  expect(model.textContent).toContain("Jusqu'à 33 h"); fireEvent.click(model);
  // JSDOM has no layout; Popper marks its menu hidden for a zero-sized anchor.
  fireEvent.click(await ui.findByText("Jusqu'à 5 jours"));
  const next=save.mock.calls.at(-1)[0].config;
  expect(next.initialModel).toBe('ch2'); expect(next.initialMetric).toBe('snow'); expect(next.colorRamps.snow).toBe('pubu');
  expect(config).not.toHaveProperty('initialModel');
});

test('visual palette cards show all alternatives with classic selected by default and preserve other fields', () => {
  const config=Immutable({dataUrl:'https://example.test/data/',initialMetric:'temperature',initialModel:'ch2',enabledMetrics:['temperature'],colorRamps:{wind:'cividis'}}),save=jest.fn();
  const ui=withStoreThemeIntlRender(true,undefined,'fr',settingMessages)(<Setting {...({id:'weather',config,onSettingChange:save} as any)} />);
  const choice=within(ui.getByRole('radiogroup',{name:'Palette - Température'}));
  expect((choice.getByRole('radio',{name:'Météo classique'}) as HTMLInputElement).checked).toBe(true);
  expect(choice.getAllByRole('radio')).toHaveLength(3); expect(ui.queryByRole('radiogroup',{name:'Palette - Vent'})).toBeNull();
  expect(ui.container.querySelectorAll('.meteo-ramp-swatch')).toHaveLength(3);
  fireEvent.click(choice.getByRole('radio',{name:'Échelle suisse'})); const next=save.mock.calls.at(-1)[0].config;
  expect(next.colorRamps.temperature).toBe('swiss'); expect(next.colorRamps.wind).toBe('cividis'); expect(next.initialModel).toBe('ch2');
  expect(config.colorRamps).not.toHaveProperty('temperature');
  ui.rerender(<Setting {...({id:'weather',config:next,onSettingChange:save} as any)} />);
  expect((within(ui.getByRole('radiogroup',{name:'Palette - Température'})).getByRole('radio',{name:'Échelle suisse'}) as HTMLInputElement).checked).toBe(true);
});

test('admin transparency saves only the selected layer and preserves palette/model settings', () => {
  const config=Immutable({dataUrl:'https://example.test/data/',initialMetric:'wind',initialModel:'ch2',colorRamps:{wind:'cividis'},layerOpacity:{wind:80,snow:15}}),save=jest.fn();
  const ui=withStoreThemeIntlRender(true,undefined,'fr',settingMessages)(<Setting {...({id:'weather',config,onSettingChange:save} as any)} />);
  const wind=ui.getByRole('slider',{name:'Transparence du fond - Vent'});
  expect(wind.getAttribute('value')).toBe('20');
  expect(ui.getByRole('slider',{name:'Transparence du fond - Précipitations'}).getAttribute('value')).toBe('55');
  fireEvent.change(wind,{target:{value:'100'}}); const next=save.mock.calls.at(-1)[0].config;
  expect(next.layerOpacity).toEqual({wind:0,precipitation:45,temperature:45,snow:15});
  expect(next.initialModel).toBe('ch2'); expect(next.colorRamps.wind).toBe('cividis'); expect(config.layerOpacity.wind).toBe(80);
});

test('admin map-content choices preserve hidden layer settings and restore the palette cards', () => {
  const config=Immutable({dataUrl:'https://example.test/data/',initialMetric:'snow',initialModel:'ch2',enabledMetrics:['snow'],colorRamps:{snow:'pubu'}}),save=jest.fn();
  const ui=withStoreThemeIntlRender(true,undefined,'fr',settingMessages)(<Setting {...({id:'weather',config,onSettingChange:save} as any)} />);
  fireEvent.click(ui.getByRole('radio',{name:'Stations uniquement'})); const next=save.mock.calls.at(-1)[0].config;
  expect(next.displayMode).toBe('stations'); expect(next.initialModel).toBe('ch2'); expect(next.colorRamps.snow).toBe('pubu'); expect(config).not.toHaveProperty('displayMode');
  ui.rerender(<Setting {...({id:'weather',config:next,onSettingChange:save} as any)} />);
  expect(ui.queryByRole('radiogroup',{name:/Palette -/})).toBeNull(); expect(ui.queryByText('Couches disponibles')).toBeNull();
  fireEvent.click(ui.getByRole('radio',{name:'Stations et couches météo'}));
  ui.rerender(<Setting {...({id:'weather',config:save.mock.calls.at(-1)[0].config,onSettingChange:save} as any)} />);
  expect((within(ui.getByRole('radiogroup',{name:'Palette - Hauteur de neige'})).getByRole('radio',{name:'Échelle suisse'}) as HTMLInputElement).checked).toBe(true);
});

test('station-only runtime retains explicit inspection without runtime configuration', () => {
  const store=new ForecastStore('https://example.test/data/','wind',jest.fn(),{displayMode:'stations'});
  const ui=withStoreThemeIntlRender(true,undefined,'fr',messages)(<WeatherPanel state={store.snapshot} store={store} mapError={false} onInspect={jest.fn()} />);
  expect(ui.queryByLabelText('Donnée météo')).toBeNull(); expect(ui.queryByRole('region',{name:'Heure de prévision'})).toBeNull();
  expect(ui.queryByRole('button',{name:'Lire'})).toBeNull(); expect(ui.getByRole('button',{name:'Météo au point'}).hasAttribute('disabled')).toBe(false);
  expect(ui.queryByText('Stations')).toBeNull(); expect(ui.queryByText('Horizon des prévisions')).toBeNull();
  expect(ui.queryByRole('button',{name:'Réglages'})).toBeNull(); expect(ui.queryByRole('button',{name:'Actualiser'})).toBeNull(); store.dispose();
});

test('forecast-only runtime keeps layer controls and prevents users from enabling stations', () => {
  const store=new ForecastStore('https://example.test/data/','wind',jest.fn(),{displayMode:'forecast'});
  const ui=withStoreThemeIntlRender(true,undefined,'fr',messages)(<WeatherPanel state={store.snapshot} store={store} mapError={false} onInspect={jest.fn()} />);
  expect(ui.getByLabelText('Donnée météo')).toBeTruthy();
  expect(ui.queryByText('Stations')).toBeNull(); expect(ui.getByText('Vent animé')).toBeTruthy(); store.dispose();
});

test('runtime legend places the configured diverging zero-temperature reference correctly', () => {
  const store=new ForecastStore('https://example.test/data/','temperature',jest.fn(),{colorRamps:{temperature:'swiss'}});
  const ui=withStoreThemeIntlRender(true,undefined,'fr',messages)(<WeatherPanel state={store.snapshot} store={store} mapError={false} onInspect={jest.fn()} />);
  const zero=ui.getByText('0 °C'); expect(zero.getAttribute('style')).toContain(`${20/55*100}%`);
  store.dispose();
});
test('Stations keeps the first control in panel A and wind animation is disabled on other layers', () => {
  const store = new ForecastStore('https://example.test/data/', 'wind', jest.fn());
  const metric = jest.spyOn(store, 'setMetric'), wind = jest.spyOn(store, 'setWind'), stations = jest.spyOn(store, 'setStations');
  const ui = withStoreThemeIntlRender(true, undefined, 'fr', messages)(<WeatherPanel state={initialSnapshot()} store={store} mapError={false} onInspect={jest.fn()} />);
  expect(ui.getByRole('heading', { name: 'Météo' })).toBeTruthy();
  expect(ui.queryByRole('link', { name: /MétéoSuisse|CC BY/ })).toBeNull();
  expect(ui.container.querySelector('.meteo-speed-ticks')!.textContent).toContain('50 km/h');
  const windSwitch = ui.getByText('Vent animé').querySelector('calcite-switch')!;
  const stationSwitch = ui.getByText('Stations').querySelector('calcite-switch')!;
  expect(windSwitch.checked).toBe(true); expect(stationSwitch.checked).toBe(true);
  for (const toggle of [windSwitch, stationSwitch]) {
    toggle.checked = false;
    fireEvent(toggle, new CustomEvent('calciteSwitchChange'));
  }
  expect(wind).toHaveBeenCalledWith(false); expect(stations).toHaveBeenCalledWith(false);
  ui.rerender(<WeatherPanel state={store.snapshot} store={store} mapError={false} onInspect={jest.fn()} />);
  expect(windSwitch.checked).toBe(false); expect(stationSwitch.checked).toBe(false);
  selectMetric(ui.container, 'snow'); expect(metric).toHaveBeenCalledWith('snow');
  ui.rerender(<WeatherPanel state={store.snapshot} store={store} mapError={false} onInspect={jest.fn()} />);
  expect(ui.container.querySelector('.meteo-visibility-controls calcite-switch')).toBe(stationSwitch);
  expect(ui.getByText('Vent animé').querySelector('calcite-switch')).toBe(windSwitch);
  expect(windSwitch.hasAttribute('disabled')).toBe(true);
  expect(ui.getByRole('button', { name: 'Météo au point' }).hasAttribute('disabled')).toBe(true);
  store.dispose();
});

test('admin model and opacity cannot be changed by the runtime UI', () => {
  const store=new ForecastStore('https://example.test/data/','wind',jest.fn(),{initialModel:'ch2',layerOpacity:{wind:25}});
  const ui=withStoreThemeIntlRender(true,undefined,'fr',messages)(<WeatherPanel state={store.snapshot} store={store} mapError={false} onInspect={jest.fn()} />);
  expect(ui.getAllByRole('slider')).toHaveLength(1);
  expect(ui.queryByRole('combobox')).toBeNull(); expect(ui.container.querySelector('select,details')).toBeNull();
  for (const name of ['Réglages','Horizon des prévisions','Données et limites','Actualiser','Vue Suisse']) expect(ui.queryByRole('button',{name})).toBeNull();
  expect(ui.queryByText('Transparence du fond')).toBeNull(); expect(ui.queryByText('Données et limites')).toBeNull();
  expect(store.snapshot.model).toBe('ch2'); expect(store.snapshot.opacity).toBe(25); store.dispose();
});

test('selected location details stay in the popup, leaving four compact layer choices', () => {
  const store = new ForecastStore('https://example.test/data/', 'wind', jest.fn());
  const state = { ...initialSnapshot(), station: { id: 'NEU', name: 'Neuchâtel', temperature: 15 } as any };
  const ui = withStoreThemeIntlRender(true, undefined, 'fr', messages)(<WeatherPanel state={state} store={store} mapError={false} onInspect={jest.fn()} />);
  expect(ui.container.querySelectorAll('[data-metric]')).toHaveLength(4);
  expect(ui.container.querySelector('[data-point-metric]')).toBeNull();
  expect(ui.queryByText('Neuchâtel')).toBeNull(); expect(ui.queryByText('Maintenant')).toBeNull();
  expect(ui.getByRole('button', { name: 'Changer de point' })).toBeTruthy();
  store.dispose();
});

test('B starts with layer choices only and requires its point button to activate inspection', () => {
  const store = new ForecastStore('https://example.test/data/', 'wind', jest.fn());
  const inspect = jest.fn(), clear = jest.spyOn(store, 'clearPoint');
  const state = { ...initialSnapshot(), frame: { u: [3], v: [4] } as any };
  const ui = withStoreThemeIntlRender(true, undefined, 'fr', messages)(<WeatherPanel state={state} store={store} mapError={false} onInspect={inspect} />);
  expect(ui.container.querySelector('[data-point-metric]')).toBeNull();
  expect(ui.getByRole('button', { name: 'Météo au point' }).getAttribute('aria-pressed')).toBe('false');
  selectMetric(ui.container, 'precipitation'); expect(inspect).not.toHaveBeenCalled();
  fireEvent.click(ui.getByRole('button', { name: 'Météo au point' })); expect(inspect).toHaveBeenCalledTimes(1);
  ui.rerender(<WeatherPanel state={{ ...state, inspecting: true }} store={store} mapError={false} onInspect={inspect} />);
  fireEvent.click(ui.getByRole('button', { name: 'Annuler la sélection' })); expect(inspect).toHaveBeenCalledTimes(2);
  ui.rerender(<WeatherPanel state={{ ...state, point: { lon: 7, lat: 46 } }} store={store} mapError={false} onInspect={inspect} />);
  fireEvent.click(ui.getByRole('button', { name: 'Effacer le point' })); expect(clear).toHaveBeenCalledTimes(1);
  store.dispose();
});

test('settings preserve immutable saved config and save map binding at the top level', () => {
  const config = Immutable({ dataUrl: 'https://example.test/data/', initialMetric: 'wind' }), onSettingChange = jest.fn();
  const ui = withStoreThemeIntlRender(true, undefined, 'fr', settingMessages)(<Setting {...({ id: 'weather', config, onSettingChange } as any)} />);
  fireEvent.click(ui.getByText('Choisir la carte de test'));
  expect(onSettingChange).toHaveBeenLastCalledWith({ id: 'weather', useMapWidgetIds: ['map-1'] });
  const input = ui.getByLabelText('Dossier de prévisions (URL HTTPS)');
  fireEvent.change(input, { target: { value: 'https://new.example.test/forecast' } }); fireEvent.blur(input);
  const saved = onSettingChange.mock.calls.at(-1)[0]; expect(saved.config.dataUrl).toBe('https://new.example.test/forecast/');
  expect(saved.config.initialMetric).toBe('wind'); expect(config.dataUrl).toBe('https://example.test/data/');
  const count = onSettingChange.mock.calls.length;
  fireEvent.change(input, { target: { value: 'http://unsafe.example.test/' } }); fireEvent.blur(input);
  expect(onSettingChange).toHaveBeenCalledTimes(count); expect(ui.getByText(/Saisissez une URL HTTPS/)).toBeTruthy();
});

test('a selected location never restricts the map timeline', () => {
  const store = new ForecastStore('https://example.test/data/', 'wind', jest.fn());
  const select = jest.spyOn(store, 'selectFrame').mockResolvedValue(undefined), run = '2026-10-17T07:00:00Z';
  const state = { ...initialSnapshot(), status: 'ready' as const, point: { lon: 7, lat: 46 }, pointForecastStart: Date.parse(run) + 3_600_000, frameIndex: 2,
    manifest: { run, grid: { west: 6, east: 8, south: 45, north: 47, width: 2, height: 2 }, frames: [0,1,2,3].map(hour => ({ hour, validTime: new Date(Date.parse(run) + hour * 3_600_000).toISOString(), path: `run/00${hour}.json` })) } as any,
    frame: { u: [3,3,3,3], v: [4,4,4,4], temperature: [10,10,10,10], precipitation: [0,0,0,0], snow: [0,0,0,0] } as any };
  const ui = withStoreThemeIntlRender(true, undefined, 'fr', messages)(<WeatherPanel state={state} store={store} mapError={false} onInspect={jest.fn()} />);
  const slider = ui.getByRole('slider', { name: 'Heure de prévision' });
  expect(slider.getAttribute('max')).toBe('3'); expect(slider.getAttribute('value')).toBe('2');
  fireEvent.change(slider, { target: { value: '3' } }); expect(select).toHaveBeenCalledWith(3);
  store.dispose();
});

test('hour loading keeps the timeline mounted, focused and usable without a status row', () => {
  const store = new ForecastStore('https://example.test/data/', 'wind', jest.fn());
  const pause = jest.spyOn(store, 'pause'), run = '2026-10-17T07:00:00Z';
  const state = { ...initialSnapshot(), status: 'ready' as const, frameIndex: 1, playing: true,
    manifest: { run, frames: [0,1,2].map(hour => ({ hour, validTime: new Date(Date.parse(run) + hour * 3_600_000).toISOString(), path: `run/${hour}.json` })) } as any };
  const props = { store, mapError: false, onInspect: jest.fn() };
  const ui = withStoreThemeIntlRender(true, undefined, 'fr', messages)(<WeatherPanel {...props} state={state} />);
  const timeline = ui.getByRole('region', { name: 'Heure de prévision' });
  const slider = ui.getByRole('slider', { name: 'Heure de prévision' });
  slider.focus();
  ui.rerender(<WeatherPanel {...props} state={{ ...state, status: 'loading-frame', frameIndex: 2 }} />);
  expect(ui.getByRole('region', { name: 'Heure de prévision' })).toBe(timeline);
  expect(ui.getByRole('slider', { name: 'Heure de prévision' })).toBe(slider);
  expect(document.activeElement).toBe(slider);
  expect(slider.getAttribute('value')).toBe('2'); expect(slider.matches(':disabled')).toBe(false);
  expect(timeline.getAttribute('aria-busy')).toBe('true');
  const status = within(ui.container.querySelector('.meteo-head')!).getByRole('status');
  expect(status.closest('.meteo-head')).toBeTruthy(); expect(status.textContent).toContain(messages.meteoLoadingFrame);
  expect(ui.getByRole('button', { name: 'Heure suivante' }).hasAttribute('disabled')).toBe(true);
  fireEvent.click(ui.getByRole('button', { name: 'Pause' })); expect(pause).toHaveBeenCalled();
  ui.rerender(<WeatherPanel {...props} state={{ ...state, frameIndex: 2 }} />);
  expect(within(ui.container.querySelector('.meteo-head')!).getByRole('status')).toBe(status); expect(status.textContent).toBe('');
  expect(timeline.getAttribute('aria-busy')).toBe('false');
  store.dispose();
});

test('custom timeline separates exact Zurich start, selected and end dates across midnight and DST', () => {
  const store = new ForecastStore('https://example.test/data/', 'wind', jest.fn());
  // DST repeats 02:00 in Zurich: the control must keep distinct exact UTC steps.
  const times = ['2026-10-24T22:00:00Z', '2026-10-25T00:00:00Z', '2026-10-25T01:00:00Z', '2026-10-25T22:00:00Z'];
  const state = { ...initialSnapshot(), status:'ready' as const, frameIndex:1,
    manifest:{ run:times[0], frames:times.map((validTime,hour)=>({hour,validTime,path:`run/${hour}.json`})) } as any };
  const ui = withStoreThemeIntlRender(true, undefined, 'fr', messages)(<WeatherPanel state={state} store={store} mapError={false} onInspect={jest.fn()} />);
  const readout = (key:string) => ui.container.querySelector(`[data-timeline-time=${key}]`)!;
  expect(readout('start').textContent).toContain('Début25 oct.00:00');
  expect(readout('selected').textContent).toContain('Sur la carte25 oct.·02:00');
  expect(readout('end').textContent).toContain('Fin25 oct.23:00');
  const input = ui.getByRole('slider', {name:'Heure de prévision'});
  expect(input.tagName).toBe('INPUT'); expect(input.getAttribute('type')).toBe('range');
  ui.rerender(<WeatherPanel state={{...state,frameIndex:2,status:'loading-frame'}} store={store} mapError={false} onInspect={jest.fn()} />);
  expect(readout('selected').querySelector('time')?.getAttribute('datetime')).toBe(times[2]);
  expect(readout('selected').textContent).toContain('02:00');
  expect(ui.getByRole('slider',{name:'Heure de prévision'})).toBe(input);
  expect(input.getAttribute('value')).toBe('2'); expect(input.matches(':disabled')).toBe(false);
  store.dispose();
});

test('model loading reserves the complete disabled timeline until data are available', () => {
  const store = new ForecastStore('https://example.test/data/', 'wind', jest.fn());
  const props = { store, mapError: false, onInspect: jest.fn() };
  const ui = withStoreThemeIntlRender(true, undefined, 'fr', messages)(<WeatherPanel {...props} state={initialSnapshot()} />);
  const timeline = ui.getByRole('region', { name: 'Heure de prévision' });
  const slider = ui.getByRole('slider', { name: 'Heure de prévision' });
  expect(slider.matches(':disabled')).toBe(true);
  for (const name of ['Heure précédente', 'Lire', 'Heure suivante']) expect(ui.getByRole('button', { name }).hasAttribute('disabled')).toBe(true);
  expect(ui.getByRole('status').textContent).toContain(messages.meteoLoadingModel);
  const run = '2026-10-17T07:00:00Z';
  ui.rerender(<WeatherPanel {...props} state={{ ...initialSnapshot(), status: 'ready', manifest: { run, frames: [0,1].map(hour => ({ hour, validTime: new Date(Date.parse(run) + hour * 3_600_000).toISOString(), path: `run/${hour}.json` })) } as any }} />);
  expect(ui.getByRole('region', { name: 'Heure de prévision' })).toBe(timeline);
  expect(ui.getByRole('slider', { name: 'Heure de prévision' })).toBe(slider);
  expect(slider.matches(':disabled')).toBe(false);
  store.dispose();
});

test('admin layer choices are immutable, preserve saved fields and keep one valid initial layer', () => {
  const config = Immutable({ dataUrl: 'https://example.test/data/', initialMetric: 'wind', enabledMetrics: ['wind', 'temperature'] });
  const save = jest.fn(), render = withStoreThemeIntlRender(true, undefined, 'fr', settingMessages);
  const ui = render(<Setting {...({ id: 'weather', config, onSettingChange: save } as any)} />);
  fireEvent.click(ui.getByRole('checkbox', { name: 'Vent' }));
  const next = save.mock.calls.at(-1)[0].config;
  expect([...next.enabledMetrics]).toEqual(['temperature']); expect(next.initialMetric).toBe('temperature');
  expect(next.dataUrl).toBe(config.dataUrl); expect([...config.enabledMetrics]).toEqual(['wind', 'temperature']);
  ui.rerender(<Setting {...({ id: 'weather', config: next, onSettingChange: save } as any)} />);
  expect((ui.getByRole('checkbox', { name: 'Température' }) as HTMLInputElement).disabled).toBe(true);
  expect(enabledMetrics()).toEqual(['wind', 'precipitation', 'temperature', 'snow']);
  expect(enabledMetrics([])).toHaveLength(4); expect(enabledMetrics(['snow', 'wind', 'wind'])).toEqual(['wind', 'snow']);
});

test('runtime only offers the admin-configured map layers', () => {
  const store = new ForecastStore('https://example.test/data/', 'wind', jest.fn());
  const ui = withStoreThemeIntlRender(true, undefined, 'fr', messages)(<WeatherPanel state={initialSnapshot()} store={store} enabledMetrics={['wind', 'precipitation']} mapError={false} onInspect={jest.fn()} />);
  expect(ui.container.querySelectorAll('[data-metric]')).toHaveLength(2);
  expect(within(ui.getByLabelText('Donnée météo')).getByText('Vent')).toBeTruthy();
  expect(ui.container.querySelector('[data-metric=temperature]')).toBeNull();
  expect(ui.container.querySelector('[data-metric=snow]')).toBeNull();
  store.dispose();
});

test('settings follow the host locale and can save Rumantsch Grischun for this widget', async () => {
  const config = Immutable({ initialMetric: 'wind', dataUrl: 'https://example.test/data/' });
  const save = jest.fn();
  const props = { id: 'weather', config, onSettingChange: save } as any;
  const ui = withStoreThemeIntlRender(true, undefined, 'de-CH')(<Setting {...props} />);
  const toggle = ui.getByRole('checkbox', { name: 'Sprachauswahl anzeigen' }) as HTMLInputElement;
  expect(toggle.checked).toBe(false);
  expect(ui.queryByRole('button', { name: /^Sprache/ })).toBeNull();
  fireEvent.click(toggle);
  const enabled = save.mock.calls.at(-1)[0].config;
  expect(enabled.showLanguageSwitcher).toBe(true);
  ui.rerender(<Setting {...props} config={enabled} />);
  fireEvent.click(ui.getByRole('button', { name: /^Sprache/ }));
  fireEvent.click(await ui.findByText('Rumantsch Grischun'));
  const saved = save.mock.calls.at(-1)[0].config;
  expect(saved.language).toBe('rm');
  expect(saved.dataUrl).toBe(config.dataUrl);
  ui.rerender(<Setting {...props} config={saved} />);
  expect(ui.getByRole('button', { name: /^Lingua/ })).toBeTruthy();
  expect(ui.getByText('Ordinatur da las previsiuns (URL HTTPS)')).toBeTruthy();
});

test('the main layer control offers hourly precipitation and the daily total when available', () => {
  const store = new ForecastStore('https://example.test/data/', 'wind', jest.fn());
  const setMetric = jest.spyOn(store, 'setMetric').mockResolvedValue(undefined);
  const state = initialSnapshot();
  const manifest = { frames: [{ hour: 0, validTime: '2026-12-05T01:00:00Z' }], precipitationAccumulations: [6, 24] };
  const render = (metric: typeof state.metric, upgraded: boolean, hours: 1 | 24 = 1, allowed?: Array<typeof state.metric>) =>
    <WeatherPanel state={{ ...state, metric, precipitationHours: hours, manifest: {
      ...manifest, precipitationAccumulations: upgraded ? manifest.precipitationAccumulations : undefined
    } as typeof state.manifest }} store={store} enabledMetrics={allowed} mapError={false} onInspect={jest.fn()} />;
  const ui = withStoreThemeIntlRender(true, undefined, 'fr', messages)(render('wind', true));
  const control = ui.getByLabelText('Donnée météo') as unknown as HTMLCalciteSegmentedControlElement;
  expect(within(control).getByText('Pluie 1 h')).toBeTruthy();
  expect(within(control).getByText('Cumul 24 h')).toBeTruthy();
  expect(ui.container.querySelectorAll('calcite-segmented-control')).toHaveLength(1);
  expect(ui.queryByText('6 h')).toBeNull();
  control.value = 'Précipitations cumulées sur 24 h';
  fireEvent(control, new CustomEvent('calciteSegmentedControlChange'));
  expect(setMetric).toHaveBeenLastCalledWith('precipitation', 24);
  ui.rerender(render('precipitation', true, 24));
  expect(ui.getByText('Fin du cumul')).toBeTruthy();
  expect(ui.getByText('mm / 24 h')).toBeTruthy();
  expect(ui.getByText('Cumul sur 24 h indisponible pour cette heure.')).toBeTruthy();
  ui.rerender(render('wind', false));
  expect(within(control).getByText('Pluie')).toBeTruthy();
  expect(ui.queryByText('Cumul 24 h')).toBeNull();
  ui.rerender(render('wind', true, 1, ['wind']));
  expect(ui.queryByText('Pluie 1 h')).toBeNull();
  expect(ui.queryByText('Cumul 24 h')).toBeNull();
  store.dispose();
});

test('the admin can choose the initial station tab', async () => {
  const config = Immutable({ dataUrl: 'https://example.test/data/', initialMetric: 'wind' });
  const onSettingChange = jest.fn();
  const ui = withStoreThemeIntlRender(true, undefined, 'fr', settingMessages)(<Setting {...({ id: 'weather', config, onSettingChange } as any)} />);
  const initialTab = ui.getByRole('button', { name: /^Onglet initial des stations/ });
  expect(initialTab.textContent).toContain('Observations');
  fireEvent.click(initialTab);
  fireEvent.click(await ui.findByText('Prévisions 48 h'));
  expect(onSettingChange.mock.calls.at(-1)[0].config).toEqual({ ...config, stationPopupTab: 'forecast' });
  expect(config).not.toHaveProperty('stationPopupTab');
});
