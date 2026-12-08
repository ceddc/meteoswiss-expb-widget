import type { ImmutableObject } from "jimu-core";
import type { Metric } from "./shared/weather";
import type { Model } from './shared/forecast-store';
import type { ColorRampConfig } from './shared/color-ramps';
import type { DisplayMode, LayerOpacityConfig, StationPopupTab } from './shared/config-validation';
import type { LanguageChoice } from './shared/widget-language';
export interface Config { clipToSwitzerland?: boolean; language?: LanguageChoice; showLanguageSwitcher?: boolean; stationPopupTab?: StationPopupTab; dataUrl: string; initialMetric: Metric; enabledMetrics?: Metric[]; initialModel?: Model; colorRamps?: ColorRampConfig; displayMode?: DisplayMode; layerOpacity?: LayerOpacityConfig }
export type IMConfig = ImmutableObject<Config>;
