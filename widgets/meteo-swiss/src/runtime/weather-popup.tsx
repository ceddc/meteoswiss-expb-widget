/** @jsx React.createElement */
import { React, ReactDOM, css } from 'jimu-core';
import { styled, useTheme } from 'jimu-theme';
import { Alert, Button, Tab, Tabs } from 'jimu-ui';
import type MapView from '@arcgis/core/views/MapView';
import type Graphic from '@arcgis/core/Graphic';
import { mapPrecipitationHours, type ForecastSnapshot, type ForecastStore } from '../shared/forecast-store';
import { chartGeometry } from '../shared/point-forecast';
import { forecastWindowEnd } from '../shared/forecast-window';
import { color, compass, directionFrom, format as formatValue, indexAt, localTime as swissTime, metrics, showsOnRaster, valueAt, type Metric } from '../shared/weather';
import { stationPopupTab, type StationPopupTab } from '../shared/config-validation';
import { inSwitzerland } from '../shared/swiss-boundary';
import catalogues from './translations/catalogues';
import { useWidgetLanguage, useWidgetText } from '../shared/widget-language';
import { WeatherSpinner } from './weather-spinner';

/** A portal preserves ExB's theme/locale/store context inside the HOST popup.
 * No second popup widget, map, React root or chart library is created. */
export function WeatherPopup({ view, state, store, feature, container, clipToSwitzerland, initialStationTab }: { view: MapView; state: ForecastSnapshot; store: ForecastStore; feature?: Graphic; container: HTMLElement; clipToSwitzerland?: boolean; initialStationTab?: StationPopupTab }) {
  const theme = useTheme();
  const loadForecast = React.useCallback(() => void store.loadPointForecast(), [store]);
  React.useEffect(() => {
    if (!state.popupOpen || !feature || view.destroyed || !view.popup) return;
    // The SDK owns feature selection/opening. This component only supplies
    // themed chart content and observes dismissal; it never reopens a popup.
    const popup = view.popup;
    const dockEnabled = popup.dockEnabled, dockOptions = popup.dockOptions, visibleElements = popup.visibleElements;
    const actionBar = visibleElements?.actionBar, collapseButton = visibleElements?.collapseButton;
    const host = popup.container instanceof HTMLElement ? popup.container : undefined;
    // Public Calcite Flow tokens cross the native panel's shadow root. Restore only
    // our own values when another feature/widget takes over the host popup.
    const tokens: Record<string, string> = {
      '--calcite-color-foreground-1': theme.sys.color.surface.paper,
      '--calcite-color-foreground-2': theme.sys.color.surface.paper,
      '--calcite-flow-background-color': theme.sys.color.surface.paper,
      '--calcite-flow-header-background-color': theme.sys.color.surface.paper,
      '--calcite-flow-footer-background-color': theme.sys.color.surface.paper,
      '--calcite-flow-header-action-background-color': theme.sys.color.surface.paper,
      '--calcite-flow-header-action-background-color-hover': theme.sys.color.action.hover,
      '--calcite-flow-header-action-text-color': theme.sys.color.surface.paperText,
      '--calcite-flow-heading-text-color': theme.sys.color.surface.paperText,
      '--calcite-flow-header-content-space': '8px 12px',
      '--calcite-flow-item-header-border-block-end': '0'
    };
    const previousTokens = host ? Object.entries(tokens).map(([key, value]) => {
      const previous = host.style.getPropertyValue(key), priority = host.style.getPropertyPriority(key);
      host.style.setProperty(key, value);
      return { key, previous, priority, applied: host.style.getPropertyValue(key) };
    }) : [];
    // On narrow maps the widget controller uses a bottom sheet.
    popup.dockOptions = { position: view.width < 600 ? 'top-center' : 'top-right', buttonEnabled: false, breakpoint: false };
    popup.dockEnabled = true;
    const appliedDock = popup.dockOptions;
    if (visibleElements) { visibleElements.actionBar = false; visibleElements.collapseButton = false; }
    return () => {
      for (const { key, previous, priority, applied } of previousTokens) {
        if (host!.style.getPropertyValue(key) === applied) {
          if (previous) host!.style.setProperty(key, previous, priority); else host!.style.removeProperty(key);
        }
      }
      if (view.destroyed) return;
      if (popup.dockOptions === appliedDock) { popup.dockOptions = dockOptions; if (popup.dockEnabled) popup.dockEnabled = dockEnabled; }
      if (visibleElements && popup.visibleElements === visibleElements) {
        if (!visibleElements.actionBar) visibleElements.actionBar = actionBar;
        if (!visibleElements.collapseButton) visibleElements.collapseButton = collapseButton;
      }
    };
  }, [view, store, feature, state.popupOpen, theme]);
  if (!state.popupOpen || !feature) return null;
  const referenceTime = state.manifest?.frames[state.frameIndex]?.validTime;
  const location = state.station ?? state.point;
  const grid = state.manifest?.grid;
  const cell = grid && location ? indexAt(grid, location.lon, location.lat) : null;
  const duration = mapPrecipitationHours(state);
  let mapValue: number | null = null, direction: number | null = null;
  if (cell !== null && location && (!clipToSwitzerland || inSwitzerland(location.lon, location.lat))) {
    if (duration !== 1 && state.accumulation?.validTime === referenceTime) mapValue = state.accumulation?.precipitation[cell] ?? null;
    if (duration === 1 && state.frame && state.frame.validTime === referenceTime) {
      mapValue = valueAt(state.frame, state.metric, cell);
      const u = state.frame.u[cell], v = state.frame.v[cell];
      if (state.metric === 'wind' && u !== null && v !== null && Math.hypot(u, v) > .1) direction = directionFrom(u, v);
    }
  }
  const swatch = state.opacity > 0 && mapValue !== null && showsOnRaster(state.metric, mapValue)
    ? `rgb(${color(state.metric, mapValue, state.colorRamps?.[state.metric], duration).join(', ')})` : undefined;
  return ReactDOM.createPortal(<WeatherDetails key={state.station?.id ?? `${location?.lon},${location?.lat}`}
    state={state} referenceTime={referenceTime} initialTab={stationPopupTab(initialStationTab)}
    mapReading={{ metric: state.metric, total: duration === 24, value: mapValue, swatch, direction }} onRetry={loadForecast} />, container);
}

type WeatherDetailsState = Pick<ForecastSnapshot, 'pointForecast' | 'pointForecastStart' | 'station' | 'point'>;
interface MapReading { metric: Metric; total: boolean; value: number | null; swatch?: string; direction?: number | null }

function WindArrow({ from }: { from: number }) {
  return <svg className='weather-bearing' aria-hidden='true' viewBox='-6 -6 12 12'>
    <path d='M0 4V-4M-3-1L0-4 3-1' transform={`rotate(${(from + 180) % 360})`} fill='none' stroke='currentColor' strokeWidth='1.5' />
  </svg>;
}

/** Read-only forecast view. It has no access to the map timeline or playback. */
export function WeatherDetails({ state, referenceTime, mapReading, onRetry, initialTab = 'observations' }: { state: WeatherDetailsState; referenceTime?: string; mapReading?: MapReading; onRetry: () => void; initialTab?: StationPopupTab }) {
  const t = useWidgetText(catalogues), theme = useTheme();
  const language = useWidgetLanguage(), locale = language + '-CH';
  const localTime = (iso: string) => swissTime(iso, true, locale);
  const format = (value: number | null, digits = 1) => formatValue(value, digits, locale);
  const [selectedTab, setSelectedTab] = React.useState(initialTab);
  const tab = state.station ? selectedTab : 'forecast';
  const needsForecast = tab === 'forecast' && !state.pointForecast;
  React.useEffect(() => {
    if (needsForecast) onRetry();
  }, [needsForecast, onRetry]);
  const [hover, setHover] = React.useState<number>();
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    const tick = () => setNow(Date.now()), timer = setInterval(tick, 60_000);
    window.addEventListener('focus', tick);
    return () => { clearInterval(timer); window.removeEventListener('focus', tick); };
  }, []);
  React.useEffect(() => { setHover(undefined); }, [state.pointForecast?.hours, referenceTime, tab]);
  const forecast = state.pointForecast, manifest = forecast?.manifest, hours = forecast?.hours ?? [], station = state.station;
  const windLabel = (speed: number | null, from?: number | null) => {
    if (speed === 0) return t('meteoCalmWind');
    if (speed !== null && from != null) {
      return t('meteoWindFromShort', { direction: compass(from, language), degrees: format(from, 0) });
    }
    return t('meteoDirectionUnavailable');
  };
  const reference = referenceTime ? Date.parse(referenceTime) : now;
  const referenceVisible = !!hours.length && reference >= Date.parse(hours[0].validTime) && reference <= Date.parse(hours.at(-1)!.validTime);
  const outsideWindow = Boolean(referenceTime && !referenceVisible);
  const referenceIndex = referenceVisible ? hours.findIndex(item => Date.parse(item.validTime) === reference) : -1;
  const firstAvailable = hours.findIndex(item => !item.unavailable);
  const selectedIndex = hover ?? (referenceTime && referenceVisible ? referenceIndex : firstAvailable);
  const hour = hours[selectedIndex];
  const metric = mapReading?.metric ?? 'wind';
  const total = metric === 'precipitation' && !!mapReading?.total;
  const keys: Record<Metric, string> = { wind: 'meteoWind', temperature: 'meteoTemperature', precipitation: total ? 'meteoRainTotalShort' : 'meteoRainHour', snow: 'meteoSnowShort' };
  const chartHours = React.useMemo(() => total ? hours.map(item => ({ ...item, precipitation: item.precipitation24h ?? null })) : hours, [hours, total]);
  const chartHour = chartHours[selectedIndex];
  const geometry = React.useMemo(() => chartGeometry(chartHours, metric), [chartHours, metric]);
  const values = chartHours.flatMap(item => item[metric] === null ? [] : [item[metric]!]);
  const chartTitle = t('meteoChartDescription', { metric: t(keys[metric]), min: values.length ? format(Math.min(...values)) : '--', max: values.length ? format(Math.max(...values)) : '--', unit: metrics[metric].unit });
  const mapValue = hover === undefined && !outsideWindow ? mapReading?.value ?? null : null;
  const observationValue = (value: number | null, unit: string) => value === null
    ? <span className='weather-missing'>{t('meteoNotMeasured')}</span>
    : <React.Fragment>{format(value)} <small>{unit}</small></React.Fragment>;
  const accent = theme.sys.color.primary.main;
  const fromPointer = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect(), fraction = Math.max(0, Math.min(1, ((event.clientX - box.left) / box.width * 300 - 8) / 284));
    const time = Date.parse(hours[0].validTime) + fraction * (Date.parse(hours.at(-1)!.validTime) - Date.parse(hours[0].validTime));
    return hours.reduce((best, item, index) => Math.abs(Date.parse(item.validTime) - time) < Math.abs(Date.parse(hours[best].validTime) - time) ? index : best, 0);
  };
  const last = hours.at(-1), partial = state.pointForecastStart !== undefined && last && Date.parse(last.validTime) < forecastWindowEnd(state.pointForecastStart);
  const observations = station && <section className='weather-observation' aria-label={t('meteoObservation')}>
      <header className='weather-muted weather-observation-header'>
        <time dateTime={station.time}>{localTime(station.time)}</time>
        <span>SwissMetNet</span>
      </header>
      <dl className='weather-now'>
        <div><dt>{t('meteoWind')}</dt><dd>{observationValue(station.wind, 'km/h')}</dd>
          {station.wind !== null && <span className='weather-muted weather-wind-direction'>
            {station.wind > 0 && station.direction != null && <WindArrow from={station.direction} />}{windLabel(station.wind, station.direction)}
          </span>}
        </div>
        <div><dt>{t('meteoTemperature')}</dt><dd>{observationValue(station.temperature, '°C')}</dd></div>
        <div><dt>{t('meteoRainTenMinutes')}</dt><dd>{observationValue(station.precipitation, 'mm')}</dd></div>
        <div><dt>{t('meteoGustLabel')}</dt><dd>{observationValue(station.gust, 'km/h')}</dd></div>
      </dl>
      {now - Date.parse(station.time) > 1_800_000 && <p className='weather-warning'>{t('meteoOldObservation')}</p>}
    </section>;
  const hasSeries = hours.length > 0 && forecast?.status !== 'error';
  const referenceDate = new Date(reference).toISOString();
  const referenceLabel = t(referenceTime ? 'meteoMapTimeAt' : 'meteoNowAt', { time: localTime(referenceDate) });
  const forecastContent = <section className='weather-forecast'>
    {(!station || hover !== undefined || (hasSeries && !outsideWindow)) && <div className='weather-forecast-top'>
      {(!station || hover !== undefined) && <header className='weather-forecast-header'>
        {!station && <h3>{t('meteoNext48Hours')}</h3>}
        {hover !== undefined && hour && <time className='weather-hover-time' dateTime={hour.validTime}>{localTime(hour.validTime)}</time>}
      </header>}
      {hasSeries && !outsideWindow && <div className='weather-current-time'><time dateTime={referenceDate}>{referenceLabel}</time></div>}
    </div>}
    {(!forecast || forecast.status === 'loading') && <div className='weather-loading' role='status'><span className='weather-loading-icon' aria-hidden='true'><WeatherSpinner /></span><span>{t('meteoLoadingModel')}</span></div>}
    {forecast?.status === 'outside' && <Alert type='warning' text={t('meteoOutsideCoverage')} />}
    {forecast?.status === 'error' && <Alert type='warning' text={t('meteoNoPointForecast')} />}
    {forecast?.status === 'partial' && <p className='weather-warning' role='status'>{t('meteoMissingHours')}</p>}
    {partial && <p className='weather-warning'>{t('meteoPartialForecast', { time: localTime(last.validTime) })}</p>}
    {hasSeries && <React.Fragment>
      {outsideWindow && <div className='weather-map-reading'>
        <time className='weather-muted' dateTime={referenceDate}>{referenceLabel}</time>
        {mapReading?.value != null && <React.Fragment>
          <p className='weather-reading' data-outside-map-reading>
            {mapReading.swatch && <span className='weather-map-swatch' data-map-swatch aria-hidden='true' style={{ backgroundColor: mapReading.swatch }} title={t('meteoMapColor')} />}
            <small>{t(keys[metric])}</small> {format(mapReading.value, metric === 'precipitation' ? 2 : 1)} <small>{metrics[metric].unit}</small>
          </p>
          {metric === 'wind' && <p className='weather-muted weather-wind-direction'>
            {mapReading.value > 0 && mapReading.direction != null && <WindArrow from={mapReading.direction} />}{windLabel(mapReading.value, mapReading.direction)}
          </p>}
        </React.Fragment>}
        <p className='weather-muted weather-map-status'>{t('meteoMapTimeOutsideCharts')}</p>
      </div>}
      {outsideWindow && hover === undefined && hour && <time className='weather-summary-time weather-muted' dateTime={hour.validTime}>{t('meteoForecastAt', { time: localTime(hour.validTime) })}</time>}
      <dl className='weather-summary'>
        {(Object.keys(keys) as Metric[]).map(key => {
          const active = key === metric;
          const sample = key === 'precipitation' && total ? hour?.precipitation24h : hour?.[key];
          const useMapReading = active && mapValue !== null;
          const value = useMapReading ? mapValue : sample ?? null;
          const direction = useMapReading ? mapReading?.direction : hour?.direction;
          return <div key={key} data-active={active}>
            <dt>{t(key === 'temperature' ? 'meteoTemperatureShort' : keys[key])}</dt>
            <dd className='weather-reading' data-reading={key}>
              {useMapReading && mapReading?.swatch && <span className='weather-map-swatch' data-map-swatch aria-hidden='true' style={{ backgroundColor: mapReading.swatch }} title={t('meteoMapColor')} />}
              {format(value, key === 'precipitation' ? 2 : 1)} <small>{metrics[key].unit}</small>
            </dd>
            {key === 'wind' && <span className='weather-muted weather-wind-direction'>
              {value !== null && value > 0 && direction != null && <WindArrow from={direction} />}{windLabel(value, direction)}
            </span>}
          </div>;
        })}
      </dl>
      <section className='weather-chart' data-chart-metric={metric}>
        <h3>{t(keys[metric])}</h3>
        <div className='weather-plot'><svg className='weather-series' viewBox='0 0 300 60' preserveAspectRatio='none' role='img' aria-label={chartTitle}
          onPointerMove={event => setHover(fromPointer(event))} onPointerLeave={() => setHover(undefined)}>
          <title>{chartTitle}</title>
          <path d='M8 44H292' stroke={theme.sys.color.divider.primary} strokeWidth='1' />
          {metric === 'precipitation' && !total ? chartHours.map(item => item.precipitation === null ? null : <rect key={item.frameIndex}
            x={geometry.x(item) - 2} y={geometry.y(item.precipitation)} width='4' height={Math.max(0, 44 - geometry.y(item.precipitation))} fill={accent} />)
            : geometry.paths.map((path, index) => <path key={index} d={path} fill='none' stroke={accent} strokeWidth='2.5' strokeLinecap='round' />)}
          {chartHour && (hover !== undefined || referenceVisible) && <React.Fragment><path d={`M${geometry.x(chartHour)} 4V46`} stroke={theme.sys.color.surface.paperHint} strokeWidth='1' strokeDasharray='2 2' />
            {chartHour[metric] !== null && <circle cx={geometry.x(chartHour)} cy={geometry.y(chartHour[metric]!)} r='3.5' fill={accent} stroke={theme.sys.color.surface.paper} strokeWidth='1.5' />}</React.Fragment>}
          {referenceVisible && <path data-now-marker d={`M${geometry.xAtTime(reference)} 2V58`} stroke={theme.sys.color.error.main} strokeWidth='2' />}
        </svg>
          {metric === 'wind' && chartHours.map((item, index) => {
            if (index % 6 !== 0 || item.direction === null) return null;
            return <svg key={item.frameIndex} aria-hidden='true' className='weather-wind-arrow' viewBox='-6 -6 12 12'
              style={{ left: `${geometry.x(item) / 300 * 100}%` }}>
              <path d='M0 4V-4M-3-1L0-4 3-1' transform={`rotate(${(item.direction + 180) % 360})`} fill='none' stroke={accent} strokeWidth='1.5' />
            </svg>;
          })}
        </div>
      </section>
      <div className='weather-axis weather-muted'><time dateTime={hours[0].validTime}>{localTime(hours[0].validTime)}</time><time dateTime={last!.validTime}>{localTime(last!.validTime)}</time></div>
    </React.Fragment>}
    {(forecast?.status === 'partial' || forecast?.status === 'error') && <Button size='sm' type='tertiary' onClick={onRetry}>{t('meteoRetryCharts')}</Button>}
  </section>;
  const visibleManifest = tab === 'forecast' ? manifest : undefined;
  return <Popup lang={language} className='meteo-weather-popup' aria-label={t('meteoLocationWeather')}>
    {station ? <Tabs fill type='underline' aria-label={t('meteoLocationWeather')} value={tab} onChange={value => setSelectedTab(stationPopupTab(value))}>
      <Tab id='observations' title={t('meteoObservations')}>{observations!}</Tab>
      <Tab id='forecast' title={t('meteoNext48Hours')}>{forecastContent}</Tab>
    </Tabs> : forecastContent}
    <footer className='weather-source weather-muted'>
      <p title={visibleManifest?.model}>
        <a href='https://opendatadocs.meteoswiss.ch/general/download' target='_blank' rel='noopener noreferrer' title={t('meteoDataAccess')}>{t('meteoSource')}</a>
        {' · '}<a href='https://opendatadocs.meteoswiss.ch/general/terms-of-use' target='_blank' rel='noopener noreferrer'>CC BY 4.0</a>{visibleManifest ? ` · ${t('meteoRun', { time: localTime(visibleManifest.run) })}` : ''}<span className='sr-only'>{visibleManifest ? ` - ${visibleManifest.model}` : ''}</span>
      </p>
      {visibleManifest && now - Date.parse(visibleManifest.run) > 86_400_000 && <p className='weather-warning'>{t('meteoOldModel')}</p>}
      {tab === 'forecast' && <p>{t('meteoChartUnitsShort')}</p>}
    </footer>
  </Popup>;
}

const Popup = styled('section')(({ theme }) => css`
  color: ${theme.sys.color.surface.paperText}; background: ${theme.sys.color.surface.paper}; font-family: ${theme.sys.typography.fontFamily}; min-width: 0;
  font-size: ${theme.sys.typography.label2.fontSize}; container-type: inline-size;
  h3, p { margin: 0; } h3 { font-size: 14px; line-height: 20px; font-weight: ${theme.sys.typography.fontWeightMedium}; }
  .weather-muted { color: ${theme.sys.color.surface.paperHint}; font-size: ${theme.sys.typography.label3.fontSize}; }
  .weather-observation, .weather-forecast { padding-block-start: 4px; }
  .weather-observation-header { display: flex; justify-content: space-between; gap: 0 12px; flex-wrap: wrap; }
  .weather-missing { color: ${theme.sys.color.surface.paperHint}; font-size: 12px; font-weight: normal; }
  .weather-map-reading {
    display: flex; flex-wrap: wrap; align-items: baseline; column-gap: 10px;
    padding-inline-start: 7px; border-inline-start: 2px solid ${theme.sys.color.divider.secondary}; margin-block: 2px 4px;
  }
  .weather-map-reading > .weather-reading { flex-wrap: wrap; white-space: normal; }
  .weather-map-reading > .weather-map-status { flex-basis: 100%; }
  .weather-summary-time { display: block; margin-block: 2px; }
  .weather-bearing { width: 12px; height: 12px; flex: 0 0 auto; }
  .weather-wind-direction .weather-bearing { vertical-align: -2px; margin-inline-end: 4px; }
  .weather-forecast-top, .weather-forecast-header { display: flex; justify-content: space-between; align-items: baseline; gap: 0 8px; flex-wrap: wrap; }
  .weather-forecast-top { margin-block-end: 4px; }
  .weather-forecast-header { flex: 1 1 auto; }
  .weather-now { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 4px; margin-block: 4px 0; }
  .weather-now div { min-width: 0; } .weather-now dt { font-size: ${theme.sys.typography.label3.fontSize}; color: ${theme.sys.color.surface.paperHint}; }
  .weather-now dd { margin: 0; font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; } .weather-now small { font-size: 12px; font-weight: normal; }
  time { font-variant-numeric: tabular-nums; }
  .weather-hover-time { font-size: 11px; color: ${theme.sys.color.surface.paperHint}; }
  .weather-current-time { color: ${theme.sys.color.error.main}; display: flex; gap: ${theme.sys.spacing(2)}; align-items: center; font-size: ${theme.sys.typography.label3.fontSize}; }
  .weather-current-time::before { content: ''; height: ${theme.sys.spacing(3)}; border-inline-start: 2px solid currentColor; }
  .weather-summary { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3px; margin: 0 0 4px; }
  .weather-summary > div { min-width: 0; padding: 2px 6px; border-radius: 4px; }
  @container (min-width: 400px) {
    .weather-summary, .weather-now { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  }
  .weather-summary > div[data-active=true] { background: ${theme.sys.color.action.default}; }
  .weather-summary dt { color: ${theme.sys.color.surface.paperHint}; font-size: 11px; }
  .weather-reading { display: flex; align-items: baseline; gap: 4px; margin: 0; font-size: 18px; font-weight: 600; line-height: 24px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .weather-reading small { font-size: 11px; font-weight: normal; }
  .weather-map-swatch { align-self: center; width: 12px; height: 12px; flex: 0 0 auto; border-radius: 50%; border: 1px solid ${theme.sys.color.divider.secondary}; }
  .weather-wind-direction { display: block; min-height: 14px; line-height: 14px; white-space: nowrap; }
  .weather-plot { position: relative; }
  .weather-series { display: block; width: 100%; height: 56px; overflow: visible; cursor: crosshair; touch-action: pan-y; }
  .weather-chart h3 { font-size: 12px; }
  .weather-wind-arrow { position: absolute; top: calc(100% * 55 / 60); width: 10px; height: 10px; transform: translate(-50%, -50%); pointer-events: none; }
  .weather-axis { display: flex; justify-content: space-between; gap: ${theme.sys.spacing(2)}; padding-block-start: 2px; }
  .weather-source { border-block-start: 1px solid ${theme.sys.color.divider.secondary}; padding-block-start: 4px; margin-block-start: 4px; font-size: 11px; line-height: 16px; }
  .weather-source a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
  .weather-source a:hover { color: ${theme.sys.color.primary.main}; }
  .weather-warning { border-inline-start: 2px solid ${theme.sys.color.warning.main}; padding-inline-start: ${theme.sys.spacing(2)}; margin-block: ${theme.sys.spacing(1)}; }
  .weather-loading { display: flex; align-items: center; gap: ${theme.sys.spacing(3)}; padding-block: ${theme.sys.spacing(4)}; }
  .weather-loading-icon { display: grid; place-items: center; flex: 0 0 20px; width: 20px; height: 20px; }
`);
