/** @jsx React.createElement */
import { React, css } from 'jimu-core';
import { styled } from 'jimu-theme';
import type { AllWidgetSettingProps } from 'jimu-for-builder';
import { Alert, Checkbox, Label, Option, Radio, Select, Slider, TextInput } from 'jimu-ui';
import { MapWidgetSelector, SettingSection, SettingRow } from 'jimu-ui/advanced/setting-components';
import type { IMConfig } from '../config';
import type { Metric } from '../shared/weather';
import { metrics } from '../shared/weather';
import type { Model } from '../shared/forecast-store';
import { colorRamp, normalizeColorRamps, RAMP_OPTIONS, RAMP_LABELS, type ColorRampId } from '../shared/color-ramps';
import { ALL_METRICS, displayMode, enabledMetrics, normalizeDataUrl, normalizeLayerOpacity, stationPopupTab } from '../shared/config-validation';
import catalogues from './translations/catalogues';
import { LanguagePicker, LanguageSelectionContext, useWidgetLanguage, useWidgetText, type LanguageChoice } from '../shared/widget-language';

export default function Setting(props: AllWidgetSettingProps<IMConfig>) {
  const onChange = (language: LanguageChoice) => props.onSettingChange({ id: props.id, config: props.config.set('language', language) });
  const selection = props.config.showLanguageSwitcher === true ? { choice: props.config.language ?? 'auto', onChange } : undefined;
  return <LanguageSelectionContext.Provider value={selection}>
    <SettingContent {...props} />
  </LanguageSelectionContext.Provider>;
}

function SettingContent(props: AllWidgetSettingProps<IMConfig>) {
  const t = useWidgetText(catalogues);
  const language = useWidgetLanguage();
  const [url, setUrl] = React.useState(props.config.dataUrl ?? '');
  const [invalid, setInvalid] = React.useState(false);
  const uid = React.useId();
  const allowed = enabledMetrics(props.config.enabledMetrics);
  const ramps = normalizeColorRamps(props.config.colorRamps);
  const opacity = normalizeLayerOpacity(props.config.layerOpacity);
  const initialModel = props.config.initialModel === 'ch2' ? 'ch2' : 'ch1';
  const contents = displayMode(props.config.displayMode);
  const rampNames: Record<ColorRampId, string> = { swiss: t('meteoRampSwiss'), meteo: t('meteoRampLegacy'), viridis: 'Viridis', cividis: 'Cividis' };
  const metricLabels: Record<Metric, string> = { wind: 'meteoSettingWind', precipitation: 'meteoSettingRain', temperature: 'meteoSettingTemperature', snow: 'meteoSettingSnow' };
  const initial = allowed.includes(props.config.initialMetric) ? props.config.initialMetric : allowed[0];
  const toggleMetric = (metric: Metric, checked: boolean) => {
    const next = ALL_METRICS.filter(key => key === metric ? checked : allowed.includes(key));
    if (!next.length) return;
    const config = props.config.set('enabledMetrics', next).set('initialMetric', next.includes(initial) ? initial : next[0]);
    props.onSettingChange({ id: props.id, config });
  };
  React.useEffect(() => { setUrl(props.config.dataUrl ?? ''); setInvalid(false); }, [props.config.dataUrl]);
  const saveUrl = (value: string) => {
    const normalized = normalizeDataUrl(value);
    setInvalid(normalized === null);
    if (normalized !== null) props.onSettingChange({ id: props.id, config: props.config.set('dataUrl', normalized) });
  };
  return <SettingsPanel lang={language}>
    <SettingSection title={t('meteoLanguage')}>
      <SettingRow>
        <Label className='d-flex align-items-center' for={`${uid}-language-switcher`}>
          <Checkbox id={`${uid}-language-switcher`} className='mr-2' checked={props.config.showLanguageSwitcher === true}
            onChange={event => props.onSettingChange({ id: props.id, config: props.config.set('showLanguageSwitcher', event.target.checked) })} />
          {t('meteoShowLanguageSwitcher')}
        </Label>
      </SettingRow>
      {props.config.showLanguageSwitcher === true && <SettingRow label={t('meteoInitialLanguage')}><LanguagePicker t={t} /></SettingRow>}
    </SettingSection>
    <SettingSection title={t('meteoSettingMap')}>
      <MapWidgetSelector useMapWidgetIds={props.useMapWidgetIds} onSelect={(ids: string[]) => props.onSettingChange({ id: props.id, useMapWidgetIds: ids.slice(0, 1) })} />
    </SettingSection>
    <SettingSection title={t('meteoSettingContents')}>
      <div role='radiogroup' aria-label={t('meteoSettingContents')}>
        {(['both','stations','forecast'] as const).map(mode => <Label key={mode} className='d-flex align-items-center' for={`${uid}-contents-${mode}`}>
          <Radio id={`${uid}-contents-${mode}`} name={`${uid}-contents`} className='mr-2' checked={contents === mode}
            onChange={() => props.onSettingChange({ id: props.id, config: props.config.set('displayMode', mode) })} />{t(`meteoSettingContents_${mode}`)}
        </Label>)}
      </div>
      <SettingRow>
        <Label className='d-flex align-items-center' for={`${uid}-swiss-boundary`}>
          <Checkbox id={`${uid}-swiss-boundary`} className='mr-2' checked={props.config.clipToSwitzerland !== false}
            onChange={event => props.onSettingChange({ id: props.id, config: props.config.set('clipToSwitzerland', event.target.checked) })} />
          {t('meteoSettingSwissBoundary')}
        </Label>
      </SettingRow>
    </SettingSection>
    {contents !== 'forecast' && <SettingSection title={t('meteoSettingPopup')}>
      <SettingRow flow='wrap' label={t('meteoSettingStationTab')}>
        <Select className='w-100' aria-label={t('meteoSettingStationTab')} value={stationPopupTab(props.config.stationPopupTab)}
          onChange={event => props.onSettingChange({ id: props.id, config: props.config.set('stationPopupTab', stationPopupTab(event.target.value)) })}>
          <Option value='observations'>{t('meteoSettingStationObservations')}</Option>
          <Option value='forecast'>{t('meteoSettingStationForecast')}</Option>
        </Select>
      </SettingRow>
    </SettingSection>}
    <SettingSection title={t('meteoSettingData')}>
      <SettingRow flow='wrap' label={t('meteoSettingDataUrl')}>
        <TextInput id={`${uid}-data-url`} className='w-100' aria-label={t('meteoSettingDataUrl')} value={url} onChange={event => setUrl(event.target.value)} onAcceptValue={saveUrl} />
      </SettingRow>
      <p>{t('meteoSettingDataHelp')}</p>
      {invalid && <Alert type='error' text={t('meteoSettingDataInvalid')} />}
      {contents !== 'stations' && <React.Fragment><SettingRow flow='wrap' label={t('meteoSettingInitialModel')}>
        <Select className='w-100' aria-label={t('meteoSettingInitialModel')} value={initialModel}
          onChange={event => props.onSettingChange({ id: props.id, config: props.config.set('initialModel', event.target.value as Model) })}>
          <Option value='ch1'>{t('meteoSettingCh1')}</Option><Option value='ch2'>{t('meteoSettingCh2')}</Option>
        </Select>
      </SettingRow>
      <p>{t('meteoSettingInitialModelHelp')}</p></React.Fragment>}
    </SettingSection>
    {contents !== 'stations' && <React.Fragment><SettingSection title={t('meteoSettingLayers')}>
      {ALL_METRICS.map(metric => <SettingRow key={metric}>
        <Label className='d-flex align-items-center' for={`${uid}-${metric}`}>
          <Checkbox id={`${uid}-${metric}`} className='mr-2' checked={allowed.includes(metric)} disabled={allowed.length === 1 && allowed[0] === metric}
            onChange={event => toggleMetric(metric, event.target.checked)} />{t(metricLabels[metric])}
        </Label>
      </SettingRow>)}
      <SettingRow flow='wrap' label={t('meteoSettingInitial')}>
        <Select className='w-100' aria-label={t('meteoSettingInitial')} value={initial} onChange={event => props.onSettingChange({ id: props.id, config: props.config.set('initialMetric', event.target.value as Metric) })}>
          {allowed.map(metric => <Option key={metric} value={metric}>{t(metricLabels[metric])}</Option>)}
        </Select>
      </SettingRow>
    </SettingSection>
    <SettingSection title={t('meteoSettingPalettes')}>
      {allowed.map(metric => {
        const ramp = colorRamp(metric, ramps[metric]);
        return <SettingRow key={metric} flow='wrap' label={t(metricLabels[metric])}>
          <div className='meteo-ramp-grid' role='radiogroup' aria-label={`${t('meteoSettingPalette')} - ${t(metricLabels[metric])}`} data-ramp-preview={metric}>
            {RAMP_OPTIONS[metric].map(id => <Label key={id}
              className='meteo-ramp-card' for={`${uid}-${metric}-${id}`} title={t(RAMP_LABELS[id])} data-ramp-id={id} data-selected={ramps[metric] === id}>
              <span className='meteo-ramp-title'><Radio id={`${uid}-${metric}-${id}`} name={`${uid}-ramp-${metric}`} checked={ramps[metric] === id}
                aria-label={t(RAMP_LABELS[id])} onChange={() => props.onSettingChange({ id: props.id, config: props.config.set('colorRamps', { ...ramps, [metric]: id }) })} />{rampNames[id]}</span>
              <span className='meteo-ramp-swatch' aria-hidden='true' style={{ background: colorRamp(metric,id).gradient }} />
            </Label>)}
          </div>
          <div className='w-100 d-flex justify-content-between mt-1'><small>{ramp.stops[0][0]} {metrics[metric].unit}</small><small>{ramp.stops.at(-1)![0]}+</small></div>
          <Label className='w-100 mt-3' for={`${uid}-transparency-${metric}`}>{t('meteoSettingTransparency')} ({100 - opacity[metric]} %)</Label>
          <Slider id={`${uid}-transparency-${metric}`} className='w-100' min={0} max={100} value={100 - opacity[metric]}
            aria-label={`${t('meteoSettingTransparency')} - ${t(metricLabels[metric])}`}
            onChange={event => props.onSettingChange({ id: props.id, config: props.config.set('layerOpacity', { ...opacity, [metric]: 100 - Number(event.target.value) }) })} />
        </SettingRow>;
      })}
    </SettingSection></React.Fragment>}
  </SettingsPanel>;
}

const SettingsPanel = styled('div')(({ theme }) => css`
  .meteo-ramp-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: ${theme.sys.spacing(2)}; width: 100%; }
  .meteo-ramp-card { display: flex; flex-direction: column; gap: ${theme.sys.spacing(2)}; margin: 0; padding: ${theme.sys.spacing(2)}; min-width: 0; border: 1px solid ${theme.sys.color.divider.primary}; border-radius: 4px; cursor: pointer; background: ${theme.sys.color.surface.paper}; }
  .meteo-ramp-card:hover { background: ${theme.sys.color.action.hover}; }
  .meteo-ramp-card[data-selected=true] { border-color: ${theme.sys.color.primary.main}; box-shadow: inset 0 0 0 1px ${theme.sys.color.primary.main}; }
  .meteo-ramp-card:focus-within { outline: 2px solid ${theme.sys.color.primary.main}; outline-offset: 2px; }
  .meteo-ramp-title { display: flex; align-items: center; gap: ${theme.sys.spacing(1)}; font-size: ${theme.sys.typography.label3.fontSize}; min-height: 24px; }
  .meteo-ramp-swatch { display: block; height: 14px; border-radius: 2px; }
`);
