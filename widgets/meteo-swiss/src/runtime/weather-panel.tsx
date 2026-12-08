/** @jsx React.createElement */
import { React, css } from 'jimu-core';
import { styled, useTheme } from 'jimu-theme';
import { Alert, Button, Paper } from 'jimu-ui';
import { CalciteIcon, CalciteLabel, CalciteSegmentedControl, CalciteSegmentedControlItem, CalciteSwitch } from 'calcite-components';
import { localTime as swissTime, swissDateTimeFormat, metrics, type Metric } from '../shared/weather';
import { mapPrecipitationHours, type ForecastSnapshot, type ForecastStore } from '../shared/forecast-store';
import { forecastIndices } from '../shared/forecast-window';
import catalogues from './translations/catalogues';
import { LanguagePicker, useWidgetLanguage, useWidgetText } from '../shared/widget-language';
import { ALL_METRICS } from '../shared/config-validation';
import { colorRamp } from '../shared/color-ramps';
import { WeatherSpinner } from './weather-spinner';

export interface WeatherPanelProps {
  state: ForecastSnapshot;
  store: ForecastStore;
  mapError: boolean;
  inController?: boolean;
  onInspect: () => void;
  enabledMetrics?: readonly Metric[];
}

/** Compact map controls. Location measurements and charts live in the host popup. */
export function WeatherPanel({ state, store, mapError, inController = false, onInspect, enabledMetrics = ALL_METRICS }: WeatherPanelProps) {
  const t = useWidgetText(catalogues), theme = useTheme();
  const language = useWidgetLanguage(), locale = language + '-CH';
  const localTime = (iso: string) => swissTime(iso, true, locale);
  const timelineDate = React.useMemo(() => swissDateTimeFormat(locale, { day: 'numeric', month: 'short' }), [locale]);
  const timelineHour = React.useMemo(() => swissDateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), [locale]);
  const hasForecast = state.displayMode !== 'stations';
  const showStationsControl = state.displayMode === 'both' || !state.displayMode;
  const showWindControl = hasForecast && enabledMetrics.includes('wind');
  const busy = state.status === 'loading-model' || state.status === 'loading-frame';
  const error = state.status === 'model-error' || state.status === 'frame-error';
  const manifest = state.manifest, entry = manifest?.frames[state.frameIndex];
  const indices = forecastIndices(manifest), position = indices.indexOf(state.frameIndex);
  const firstEntry = manifest?.frames[indices[0]], lastEntry = manifest?.frames[indices.at(-1)!];
  const progress = indices.length > 1 ? Math.max(0, position) / (indices.length - 1) * 100 : 0;
  const timelineReadouts = [
    { key: 'start', label: t('meteoTimelineStart'), entry: firstEntry },
    { key: 'selected', label: t('meteoTimelineSelected'), entry },
    { key: 'end', label: t('meteoTimelineEnd'), entry: lastEntry }
  ];
  const keys: Record<Metric, string> = { wind: 'meteoWind', precipitation: 'meteoRain', temperature: 'meteoTemperature', snow: 'meteoSnow' };
  const shortKeys: Record<Metric, string> = { wind: 'meteoWind', precipitation: 'meteoRainShort', temperature: 'meteoTemperatureShort', snow: 'meteoSnowShort' };
  const precipitationHours = mapPrecipitationHours(state);
  const hasTotal = manifest?.precipitationAccumulations?.includes(24);
  const layerOptions = enabledMetrics.flatMap<{ metric: Metric; label: string; title: string; hours: 1 | 24 }>(metric => {
    const label = t(shortKeys[metric]);
    if (metric !== 'precipitation' || !hasTotal) return [{ metric, label, title: t(keys[metric]), hours: 1 as const }];
    return [
      { metric, hours: 1 as const, label: t('meteoRainOneHourShort'), title: t('meteoRainHour') },
      { metric, hours: 24 as const, label: t('meteoRainTotalShort'), title: t('meteoRainTotal') }
    ];
  });
  const activeLayer = layerOptions.find(option => option.metric === state.metric && option.hours === precipitationHours);
  const windowUnavailable = precipitationHours !== 1 && entry && entry.hour < precipitationHours;
  const selected = metrics[state.metric], ramp = colorRamp(state.metric, state.colorRamps?.[state.metric], precipitationHours);
  const minimum = ramp.stops[0][0], maximum = ramp.stops.at(-1)![0];
  const temperatureCentre = state.metric === 'temperature' && state.colorRamps?.temperature === 'swiss';
  const hasPoint = !!(state.point || state.station);
  return <Panel variant='elevation' elevation='none' shape='none' className='jimu-widget widget-meteo-swiss' data-widget-surface='meteo' data-controller-panel={inController}>
    <div className='meteo-row meteo-head' data-inspecting={state.inspecting}><h2 className={inController && !state.inspecting ? 'sr-only' : undefined}>{t(state.inspecting ? 'meteoClickMap' : 'meteoTitle')}</h2>
      <div className='meteo-status' role='status' aria-live='polite' aria-atomic='true'>
        <span className='sr-only'>{busy ? t(state.status === 'loading-model' ? 'meteoLoadingModel' : 'meteoLoadingFrame') : ''}</span>
        {busy && <WeatherSpinner />}
      </div>
      <Button className='meteo-point-action' size='sm' type={state.inspecting ? 'primary' : 'tertiary'} aria-label={t(state.inspecting ? 'meteoClickMap' : hasPoint ? 'meteoChangePoint' : 'meteoPointWeather')}
        aria-pressed={state.inspecting} disabled={hasForecast && !entry && !state.frame && state.status !== 'loading-frame' && state.status !== 'expired'} onClick={onInspect} title={t(state.inspecting ? 'meteoClickMap' : hasPoint ? 'meteoChangePoint' : 'meteoPointWeather')}>
        <CalciteIcon icon='pin' scale='s' /><span className='meteo-point-label'>{t(hasPoint ? 'meteoPointChangeShort' : 'meteoPointShort')}</span>
      </Button>
      {(hasPoint || state.inspecting) && <Button className='meteo-header-icon' type='tertiary' icon size='sm' aria-label={t(state.inspecting ? 'meteoCancelPoint' : 'meteoClear')}
        onClick={() => state.inspecting ? onInspect() : store.clearPoint()}><CalciteIcon icon='x' scale='s' /></Button>}
      <LanguagePicker t={t} />
    </div>
    {(showStationsControl || showWindControl) && <div className='meteo-visibility-controls' role='group' aria-label={t('meteoVisibility')}>
      {showStationsControl && <CalciteLabel layout='inline' scale='m'>
        <CalciteSwitch scale='m' data-overlay='stations' label={t('meteoStationsShort')} checked={state.showStations}
          onCalciteSwitchChange={event => store.setStations(event.currentTarget.checked)} />{t('meteoStationsShort')}
      </CalciteLabel>}
      {showWindControl && <CalciteLabel layout='inline' scale='m' data-unavailable={state.metric !== 'wind'}>
        <CalciteSwitch scale='m' data-overlay='wind' label={t('meteoWindAnimation')} checked={state.metric === 'wind' && state.wind}
          disabled={state.metric !== 'wind'} onCalciteSwitchChange={event => store.setWind(event.currentTarget.checked)} />{t('meteoWindAnimation')}
      </CalciteLabel>}
    </div>}
    {hasForecast && <React.Fragment><CalciteSegmentedControl width='full' scale='s' appearance='solid'
      className='meteo-layer-options' aria-label={t('meteoParameter')} value={activeLayer?.title}
      onCalciteSegmentedControlChange={event => {
        const option = layerOptions.find(layer => layer.title === event.currentTarget.value);
        if (!option) return;
        if (option.metric === 'precipitation') void store.setMetric(option.metric, option.hours);
        else void store.setMetric(option.metric);
      }}>
      {layerOptions.map(option => <CalciteSegmentedControlItem key={`${option.metric}-${option.hours}`}
        data-metric={option.metric} data-precipitation-hours={option.metric === 'precipitation' ? option.hours : undefined}
        value={option.title} checked={activeLayer === option} title={option.title}><span>{option.label}</span></CalciteSegmentedControlItem>)}
    </CalciteSegmentedControl>
    <div className='meteo-legend-row'>
    <div className='meteo-legend' aria-label={t('meteoLegend')}>
      <div className='meteo-scale' role='img' aria-label={`${t(keys[state.metric])} (${state.metric === 'precipitation' ? `mm / ${precipitationHours} h` : selected.unit})`}
        style={{ background: ramp.gradient }} />
      {state.metric === 'wind' ? <div className='meteo-speed-ticks meteo-muted'>
        {[0, 25, 50, 75, maximum].map(value => <span key={value} style={{ left: `${value / maximum * 100}%` }}>{value.toLocaleString(locale)}{value === 50 ? ' km/h' : value === maximum ? '+' : ''}</span>)}
      </div> : temperatureCentre ? <div className='meteo-speed-ticks meteo-muted'>
        {[minimum,0,maximum].map(value => <span key={value} style={{ left: `${(value-minimum)/(maximum-minimum)*100}%` }}>{value}{value === 0 ? ` ${selected.unit}` : value === maximum ? '+' : ''}</span>)}
      </div> : <div className='meteo-row meteo-muted meteo-legend-values'><span>{minimum}</span><span>{state.metric === 'precipitation' ? `${selected.unit} / ${precipitationHours} h` : selected.unit}</span><span>{maximum}+</span></div>}
    </div>
    </div>
    {windowUnavailable && <p className='meteo-muted meteo-window-unavailable' role='status'>{t('meteoPrecipitationUnavailable', { hours: precipitationHours })}</p>}
    {error && <Alert type='error' text={t(state.status === 'model-error' ? 'meteoModelError' : 'meteoFrameError')} />}
    {state.status === 'expired' && <Alert type='warning' text={t('meteoExpired')} />}
    <section className='meteo-timeline' aria-label={t('meteoForecastHour')} aria-busy={busy}>
      <div className='meteo-time-readout meteo-time-selected' data-timeline-time='selected'>
        <span className='meteo-time-caption'>{t(precipitationHours === 1 ? 'meteoTimelineSelected' : 'meteoPrecipitationWindowEnd')}</span>
        <time className='meteo-time' dateTime={entry?.validTime} aria-label={entry ? t('meteoForecastAt', { time: localTime(entry.validTime) }) : undefined}>
          <span className='meteo-time-date'>{entry ? timelineDate.format(new Date(entry.validTime)) : '--'}</span><span aria-hidden='true'>·</span>
          <strong>{entry ? timelineHour.format(new Date(entry.validTime)) : '--:--'}</strong>
        </time>
      </div>
      <div className='meteo-playback'>
        <Button size='sm' icon type='tertiary' disabled={!entry || busy || position <= 0} aria-label={t('meteoPrevious')}
          onClick={() => { store.pause(); void store.selectFrame(indices[position - 1]); }}><CalciteIcon icon='chevron-left' scale='s' /></Button>
        <Button size='sm' icon type='primary' disabled={!entry || error} aria-label={t(state.playing ? 'meteoPause' : 'meteoPlay')}
          onClick={() => state.playing ? store.pause() : store.play()}><CalciteIcon icon={state.playing ? 'pause' : 'play'} scale='s' /></Button>
        <Button size='sm' icon type='tertiary' disabled={!entry || busy || position >= indices.length - 1} aria-label={t('meteoNext')}
          onClick={() => { store.pause(); void store.selectFrame(indices[position + 1]); }}><CalciteIcon icon='chevron-right' scale='s' /></Button>
      </div>
      <fieldset className='meteo-time-slider' disabled={!entry || indices.length <= 1}>
        <div className='meteo-range-rail' aria-hidden='true' style={{ background: `linear-gradient(to right, ${theme.sys.color.primary.main} ${progress}%, ${theme.sys.color.divider.primary} ${progress}%)` }} />
        <input className='meteo-range' type='range' step={1} aria-label={t('meteoForecastHour')} aria-valuetext={entry ? localTime(entry.validTime) : undefined}
          min={0} max={Math.max(1, indices.length - 1)} value={Math.max(0, position)}
          onChange={event => { store.pause(); void store.selectFrame(indices[Number(event.target.value)]); }} />
      </fieldset>
      <div className='meteo-time-bounds'>
        {timelineReadouts.filter(readout => readout.key !== 'selected').map(readout => <div className='meteo-time-readout' key={readout.key} data-timeline-time={readout.key}>
          <span className='sr-only'>{readout.label}</span><time dateTime={readout.entry?.validTime} aria-label={readout.entry ? `${readout.label} : ${localTime(readout.entry.validTime)}` : undefined}>
            <span>{readout.entry ? timelineDate.format(new Date(readout.entry.validTime)) : '--'}</span>
            <strong>{readout.entry ? timelineHour.format(new Date(readout.entry.validTime)) : '--:--'}</strong>
          </time>
        </div>)}
      </div>
    </section></React.Fragment>}
    {mapError && <Alert type='error' text={t('meteoMapError')} />}
    {state.showStations && state.stationsError && <Alert type='warning' text={t('meteoStationsError')} />}
    {manifest && Date.now() - Date.parse(manifest.run) > 86_400_000 && <p className='meteo-muted meteo-model-age' role='status'>{t('meteoOldModel')}</p>}
  </Panel>;
}

const Panel = styled(Paper)(({ theme }) => css`
  height: auto; min-width: 0; container-type: inline-size; padding: ${theme.sys.spacing(2)} ${theme.sys.spacing(3)};
  border: 1px solid ${theme.sys.color.divider.secondary}; border-radius: 4px;
  box-shadow: 0 1px 4px color-mix(in srgb, ${theme.sys.color.surface.paperText} 18%, transparent);
  color: ${theme.sys.color.surface.paperText}; font-family: ${theme.sys.typography.fontFamily};
  --calcite-color-brand: ${theme.sys.color.primary.main};
  --calcite-color-brand-hover: ${theme.sys.color.primary.dark};
  --calcite-color-brand-press: ${theme.sys.color.primary.dark};
  --calcite-color-foreground-1: ${theme.sys.color.surface.paper};
  --calcite-color-foreground-2: ${theme.sys.color.action.default};
  --calcite-color-foreground-3: ${theme.sys.color.action.hover};
  --calcite-color-background: ${theme.sys.color.surface.paper};
  --calcite-color-text-1: ${theme.sys.color.surface.paperText};
  --calcite-color-text-2: ${theme.sys.color.surface.paperHint};
  --calcite-color-border-1: ${theme.sys.color.divider.primary};
  --calcite-color-border-2: ${theme.sys.color.divider.secondary};
  --calcite-font-family: ${theme.sys.typography.fontFamily};
  .meteo-row { display: flex; align-items: center; justify-content: space-between; gap: ${theme.sys.spacing(2)}; }
  .meteo-muted { color: ${theme.sys.color.surface.paperHint}; font-size: ${theme.sys.typography.label2.fontSize}; }
  .meteo-head { min-height: 32px; margin-block-end: 4px; gap: 4px; }
  h2 { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 16px; font-weight: 600; margin: 0; }
  &[data-controller-panel=true] { border: 0; border-radius: 0; box-shadow: none; }
  &[data-controller-panel=true] .meteo-head[data-inspecting=false] .meteo-point-action { order: -1; }
  &[data-controller-panel=true] .meteo-head[data-inspecting=false] .meteo-status { margin-inline-end: auto; }
  .meteo-head[data-inspecting=true] h2 { font-size: 12px; }
  .meteo-point-action { flex-shrink: 0; gap: 4px; min-width: 0; padding: 4px 6px; border-radius: 4px; font-size: 12px; }
  .meteo-header-icon { flex-shrink: 0; border-radius: 4px; }
  calcite-segmented-control-item { min-block-size: 32px; }
  .meteo-layer-options { --calcite-segmented-control-item-padding-inline: 5px; }
  .meteo-layer-options span { white-space: nowrap; font-size: 11px; }
  @container (min-width: 276px) { calcite-segmented-control { --calcite-font-size--2: var(--calcite-font-size--1); } }
  .meteo-legend { min-width: 0; }
  .meteo-legend-row { margin-block: 6px 8px; }
  .meteo-legend-values { gap: 2px; white-space: nowrap; font-size: 11px; }
  .meteo-window-unavailable { font-size: 11px; line-height: 14px; }
  .meteo-scale { height: 5px; border-radius: 4px; margin-block-end: 4px; }
  .meteo-speed-ticks { position: relative; height: ${theme.sys.spacing(4)}; font-size: ${theme.sys.typography.label3.fontSize}; }
  .meteo-speed-ticks > span { position: absolute; white-space: nowrap; transform: translateX(-50%); }
  .meteo-speed-ticks > span:first-child { transform: none; }
  .meteo-speed-ticks > span:last-child { transform: translateX(-100%); }
  .meteo-timeline { display: grid; grid-template-columns: minmax(0,1fr) auto; grid-template-areas: 'selected play' 'slider slider' 'bounds bounds'; column-gap: 8px; align-items: center; border-block-start: 1px solid ${theme.sys.color.divider.secondary}; padding-block-start: 8px; }
  .meteo-time-readout { min-width: 0; font-variant-numeric: tabular-nums; }
  .meteo-time-readout[data-timeline-time=end] { text-align: end; }
  .meteo-time-selected { grid-area: selected; }
  .meteo-time-caption { display: block; font-size: 11px; line-height: 14px; color: ${theme.sys.color.surface.paperHint}; }
  .meteo-time { display: flex; align-items: baseline; gap: 8px; white-space: nowrap; }
  .meteo-time strong { font-size: 22px; line-height: 28px; font-weight: 600; }
  .meteo-time .meteo-time-date { font-size: 13px; color: ${theme.sys.color.surface.paperHint}; }
  .meteo-time-bounds { grid-area: bounds; display: flex; justify-content: space-between; gap: 8px; padding-inline: 0; color: ${theme.sys.color.surface.paperHint}; }
  .meteo-time-bounds time { display: flex; align-items: baseline; gap: 4px; font-size: 12px; line-height: 16px; white-space: nowrap; }
  .meteo-time-bounds strong { font-size: inherit; font-weight: 400; }
  .meteo-time-slider { grid-area: slider; position: relative; min-width: 0; margin: 0; padding: 0; border: 0; height: 32px; }
  .meteo-range-rail { position: absolute; inset: 14px 8px; height: 4px; border-radius: 4px; pointer-events: none; }
  .meteo-range { appearance: none; -webkit-appearance: none; display: block; width: 100%; height: 32px; margin: 0; padding: 0; background: transparent; cursor: pointer; border: 0; border-radius: 4px; color: ${theme.sys.color.primary.main}; }
  .meteo-range::-webkit-slider-runnable-track { height: 4px; background: transparent; }
  .meteo-range::-moz-range-track { height: 4px; background: transparent; }
  .meteo-range::-webkit-slider-thumb { appearance: none; -webkit-appearance: none; margin-top: -6px; width: 16px; height: 16px; border-radius: 50%; border: 3px solid ${theme.sys.color.surface.paper}; background: ${theme.sys.color.primary.main}; box-shadow: 0 0 0 1.5px ${theme.sys.color.primary.main}; }
  .meteo-range::-moz-range-thumb { box-sizing: border-box; width: 16px; height: 16px; border-radius: 50%; border: 3px solid ${theme.sys.color.surface.paper}; background: ${theme.sys.color.primary.main}; box-shadow: 0 0 0 1.5px ${theme.sys.color.primary.main}; }
  .meteo-range:focus-visible, .meteo-playback button:focus-visible { outline: 2px solid ${theme.sys.color.primary.main}; outline-offset: 3px; }
  .meteo-time-slider:disabled { opacity: .45; }
  .meteo-range:disabled { cursor: default; }
  .meteo-playback { grid-area: play; display: flex; gap: 2px; }
  .meteo-playback button { width: 32px; height: 32px; padding: 0; }
  .meteo-visibility-controls { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); align-items: center; gap: 8px;
    margin: 0 calc(0px - ${theme.sys.spacing(3)}) 8px; padding: 5px ${theme.sys.spacing(3)}; min-height: 34px;
    background: ${theme.sys.color.action.default}; border-block: 1px solid ${theme.sys.color.divider.secondary}; }
  .meteo-visibility-controls calcite-label { --calcite-label-margin-bottom: 0; }
  .meteo-visibility-controls [data-unavailable=true] { color: ${theme.sys.color.surface.paperHint}; }
  .meteo-status { position: relative; display: grid; place-items: center; overflow: hidden; flex: 0 0 20px; width: 20px; height: 20px; pointer-events: none; }
  .meteo-model-age { border-inline-start: 2px solid ${theme.sys.color.warning.main}; padding-inline-start: ${theme.sys.spacing(1)}; }
  p { margin-block: ${theme.sys.spacing(1)}; }
  @container (max-width: 275px) { .meteo-point-label { display: none; } }
`);
