/** @jsx React.createElement */
import { React, ReactRedux, appActions, getAppStore, type AllWidgetProps, type IMState } from 'jimu-core';
import { Alert, WidgetPlaceholder } from 'jimu-ui';
import { JimuMapViewComponent, type JimuMapView } from 'jimu-arcgis';
import type MapView from '@arcgis/core/views/MapView';
import type Graphic from '@arcgis/core/Graphic';
import type { IMConfig } from '../config';
import { ForecastStore, initialSnapshot } from '../shared/forecast-store';
import { WeatherMap } from './weather-map';
import { WeatherPanel } from './weather-panel';
import { WeatherPopup } from './weather-popup';
import { WeatherSpinner } from './weather-spinner';
import catalogues from './translations/catalogues';
import { LanguagePicker, LanguageSelectionContext, useWidgetLanguage, useWidgetText, type LanguageChoice } from '../shared/widget-language';
import widgetIcon from '../../icon.svg';
import { displayMode, enabledMetrics, normalizeDataUrl } from '../shared/config-validation';

export default function Widget(props: AllWidgetProps<IMConfig>) {
  const [visitorChoice, setVisitorChoice] = React.useState<LanguageChoice>();
  const showLanguageSwitcher = props.config.showLanguageSwitcher === true;
  React.useEffect(() => {
    if (!showLanguageSwitcher) setVisitorChoice(undefined);
  }, [showLanguageSwitcher]);
  const selection = showLanguageSwitcher
    ? { choice: visitorChoice ?? props.config.language ?? 'auto', onChange: setVisitorChoice }
    : undefined;
  return <LanguageSelectionContext.Provider value={selection}>
    <WidgetContent {...props} />
  </LanguageSelectionContext.Provider>;
}

function WidgetContent(props: AllWidgetProps<IMConfig>) {
  const t = useWidgetText(catalogues);
  const language = useWidgetLanguage();
  const allowed = React.useMemo(() => enabledMetrics(props.config.enabledMetrics), [props.config.enabledMetrics]);
  const initialMetric = allowed.includes(props.config.initialMetric) ? props.config.initialMetric : allowed[0];
  const initialModel = props.config.initialModel === 'ch2' ? 'ch2' : 'ch1';
  const clipToSwitzerland = props.config.clipToSwitzerland !== false;
  const contents = displayMode(props.config.displayMode);
  const paletteConfig = React.useRef(props.config.colorRamps);
  paletteConfig.current = props.config.colorRamps;
  const opacityConfig = React.useRef(props.config.layerOpacity);
  opacityConfig.current = props.config.layerOpacity;
  const [active, setActive] = React.useState<JimuMapView>();
  const [snapshot, setSnapshot] = React.useState(() => initialSnapshot(initialMetric, initialModel, props.config.colorRamps, contents, props.config.layerOpacity));
  const [popupFeature, setPopupFeature] = React.useState<Graphic>();
  const popupContainer = React.useMemo(() => document.createElement('div'), [active?.view]);
  const [ready, setReady] = React.useState(false);
  const [popupView, setPopupView] = React.useState<MapView>();
  const [mapError, setMapError] = React.useState(false);
  const [mapTypeError, setMapTypeError] = React.useState(false);
  const store = React.useRef<ForecastStore>();
  const renderer = React.useRef<WeatherMap>();
  const mapId = props.useMapWidgetIds?.[0];
  const dataUrl = normalizeDataUrl(props.config.dataUrl);
  const inController = ReactRedux.useSelector((state: IMState) => Boolean(state.widgetsRuntimeInfo?.[props.id]?.controllerWidgetId));
  const owner = ReactRedux.useSelector((state: IMState) => mapId ? state.mapWidgetsInfo?.[mapId]?.autoControlWidgetId : undefined);

  const releaseControl = React.useCallback(() => {
    if (mapId && getAppStore().getState().mapWidgetsInfo?.[mapId]?.autoControlWidgetId === props.id) {
      getAppStore().dispatch(appActions.releaseAutoControlMapWidget(mapId));
    }
  }, [mapId, props.id]);

  React.useEffect(() => {
    setReady(false); setPopupView(undefined); setPopupFeature(undefined); setMapError(false); setMapTypeError(false);
    if (!active || !dataUrl || !mapId || active.mapWidgetId !== mapId) return;
    if (active.view.type !== '2d') { setMapTypeError(true); return; }
    let disposed = false, controller: ForecastStore | undefined, map: WeatherMap | undefined;
    const cache = () => { controller?.pause(); controller?.clearPoint(); releaseControl(); };
    const restore = () => { if (!disposed && controller) map?.update(controller.snapshot); };
    // Fetch while the host MapView initializes; data do not depend on basemap readiness.
    controller = new ForecastStore(dataUrl, initialMetric, next => {
      if (disposed) return;
      map?.update(next); setSnapshot(next);
    }, { initialModel, colorRamps: paletteConfig.current, displayMode: contents, layerOpacity: opacityConfig.current });
    store.current = controller;
    setSnapshot(controller.snapshot);
    void controller.loadModel(); void controller.refreshStations();
    void active.whenJimuMapViewLoaded().then(() => {
      if (disposed) return;
      const rememberFeature = (feature?: Graphic) => setPopupFeature(previous => {
        if (previous === feature) return previous;
        if (previous?.layer && previous.layer === feature?.layer &&
          (previous.attributes?.ObjectID !== undefined ? previous.attributes.ObjectID === feature.attributes?.ObjectID : previous.attributes?.meteoPoint === feature.attributes?.meteoPoint)) return previous;
        return feature;
      });
      map = new WeatherMap(active.view as MapView, {
        isActive: () => !disposed && !active.isCached() && !active.view.destroyed,
        clipToSwitzerland,
        popupContainer,
        onPopupDismiss: () => { if (controller?.snapshot.popupOpen) controller.dismissPopup(); },
        onPoint: (lon, lat, feature) => {
          rememberFeature(feature);
          if (controller && (!controller.snapshot.popupOpen || controller.snapshot.point?.lon !== lon || controller.snapshot.point?.lat !== lat)) void controller.selectPoint(lon, lat);
        },
        onStation: (station, feature) => {
          rememberFeature(feature);
          if (controller && (!controller.snapshot.popupOpen || controller.snapshot.station?.id !== station.id)) void controller.selectStation(station);
        },
        canSelectStation: () => { const control = getAppStore().getState().mapWidgetsInfo?.[mapId]?.autoControlWidgetId; return !control || control === props.id; },
        onError: () => { if (!disposed) setMapError(true); }
      });
      renderer.current = map;
      active.addCacheListener(cache); active.addRestoreListener(restore);
      map.update(controller!.snapshot);
      setPopupView(active.view as MapView); setReady(true);
    }).catch(() => { if (!disposed) { controller?.dispose(); setMapError(true); } });
    return () => {
      disposed = true;
      active.removeCacheListener(cache); active.removeRestoreListener(restore);
      releaseControl(); controller?.dispose(); map?.dispose();
      store.current = undefined; renderer.current = undefined;
    };
  }, [active, dataUrl, mapId, initialMetric, initialModel, contents, clipToSwitzerland, releaseControl, popupContainer]);

  React.useEffect(() => { renderer.current?.setLanguage(language); }, [language, ready]);
  React.useEffect(() => { store.current?.setColorRamps(props.config.colorRamps); }, [props.config.colorRamps, ready]);
  React.useEffect(() => { store.current?.setLayerOpacity(props.config.layerOpacity); }, [props.config.layerOpacity, ready]);

  React.useEffect(() => {
    if (ready && store.current && !allowed.includes(store.current.snapshot.metric)) store.current.setMetric(allowed[0]);
  }, [ready, allowed]);

  React.useEffect(() => {
    if (snapshot.inspecting && owner !== props.id) store.current?.setInspecting(false);
    if (!snapshot.inspecting) releaseControl();
  }, [owner, snapshot.inspecting, props.id, releaseControl]);

  React.useEffect(() => {
    if (!snapshot.inspecting) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { store.current?.setInspecting(false); releaseControl(); }
    };
    document.addEventListener('keydown', cancel);
    return () => document.removeEventListener('keydown', cancel);
  }, [snapshot.inspecting, releaseControl]);

  const inspect = () => {
    if (!store.current || !mapId || active?.isCached()) return;
    if (store.current.snapshot.inspecting) { store.current.setInspecting(false); releaseControl(); }
    else { getAppStore().dispatch(appActions.requestAutoControlMapWidget(mapId, props.id)); store.current.setInspecting(true); }
  };
  return <div className='jimu-widget h-100' lang={language}>
    {mapId && <JimuMapViewComponent useMapWidgetId={mapId} onActiveViewChange={setActive} />}
    {ready && popupView && popupView === active?.view && active.mapWidgetId === mapId && store.current && <WeatherPopup view={popupView} state={snapshot} clipToSwitzerland={clipToSwitzerland} initialStationTab={props.config.stationPopupTab} store={store.current} feature={popupFeature} container={popupContainer} />}
    {(!ready || !mapId || !dataUrl) && <div className='d-flex justify-content-end p-1'><LanguagePicker t={t} /></div>}
    {dataUrl === null && props.config.dataUrl != null ? <Alert type='warning' text={t('meteoConfigure')} /> :
      (!mapId || !dataUrl) ? <WidgetPlaceholder widgetId={props.id} icon={widgetIcon} iconSize='large' message={t('meteoConfigure')} /> :
      mapTypeError ? <Alert type='warning' text={t('meteoRequire2D')} /> :
      ready && store.current ? <WeatherPanel state={snapshot} inController={inController} store={store.current} enabledMetrics={allowed} mapError={mapError} onInspect={inspect} /> :
      mapError ? <Alert type='error' text={t('meteoMapError')} /> : <div className='p-3 d-flex align-items-center' style={{ gap: 8 }} role='status'><WeatherSpinner /><span>{t('meteoWaitingMap')}</span></div>}
  </div>;
}
