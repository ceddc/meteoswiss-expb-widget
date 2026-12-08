import type { Metric } from './weather';

export type StationPopupTab = 'observations' | 'forecast';
export function stationPopupTab(value?: string): StationPopupTab { return value === 'forecast' ? 'forecast' : 'observations'; }

export type DisplayMode = 'both' | 'stations' | 'forecast';
export function displayMode(value?: string): DisplayMode { return value === 'stations' || value === 'forecast' ? value : 'both'; }

export const ALL_METRICS: readonly Metric[] = ['wind', 'precipitation', 'temperature', 'snow'];
export type LayerOpacityConfig = Partial<Record<Metric, number>>;
/** Stored as opacity; UI presents the complementary transparency percentage. */
export function normalizeLayerOpacity(value?: LayerOpacityConfig): Record<Metric, number> {
  return Object.fromEntries(ALL_METRICS.map(metric => {
    const opacity = value?.[metric];
    return [metric, typeof opacity === 'number' && Number.isFinite(opacity) ? Math.min(100, Math.max(0, opacity)) : 45];
  })) as Record<Metric, number>;
}
/** Older saved widgets retain all four layers. Reject empty/unknown-only lists. */
export function enabledMetrics(value?: Pick<readonly Metric[], 'includes'>): Metric[] {
  const selected = value ? ALL_METRICS.filter(metric => value.includes(metric)) : [...ALL_METRICS];
  return selected.length ? selected : [...ALL_METRICS];
}

/** Validate the configured static data origin without touching saved settings. */
export function normalizeDataUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (!value.trim()) return '';
  try {
    const url = new URL(value.trim());
    if (url.username || url.password || url.search || url.hash) return null;
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) return null;
    return url.href.endsWith('/') ? url.href : `${url.href}/`;
  } catch { return null; }
}
