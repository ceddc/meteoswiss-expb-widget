import { LEGACY_STOPS, colorRamp } from './color-ramps';
export type Metric = "wind" | "precipitation" | "temperature" | "snow";
export type GridValues = Array<number | null>;
export type AccumulationHours = 6 | 24;
export type PrecipitationHours = 1 | AccumulationHours;
export interface AccumulationGrid {
  run: string; hour: number; validTime: string; hours: AccumulationHours; precipitation: GridValues;
}
export interface Grid { west: number; south: number; east: number; north: number; width: number; height: number }
export interface Frame {
  run: string; hour: number; validTime: string;
  u: GridValues; v: GridValues; temperature: GridValues; precipitation: GridValues; snow: GridValues;
}
export interface Manifest {
  schemaVersion: number; source: string; model: string; run: string; generatedAt: string; member: string;
  grid: Grid; frames: Array<{ hour: number; validTime: string; path: string }>;
  pointTiles?: { size: number; path: string };
  precipitationAccumulations?: AccumulationHours[];
}
export interface Station { id: string; name: string; lon: number; lat: number; altitude: number; time: string; wind: number | null; direction: number | null; temperature: number | null; precipitation: number | null; gust: number | null }
export const metrics: Record<Metric, { label: string; title: string; unit: string; icon: string; context: string; stops: Array<[number, string]> }> = {
  wind: { label: "Vent", title: "Vent a 10 m", unit: "km/h", icon: "wind", context: "Vitesse et direction du flux", stops: LEGACY_STOPS.wind },
  precipitation: { label: "Pluie", title: "Precipitations sur 1 h", unit: "mm", icon: "rain", context: "Cumul pendant l'heure precedente", stops: LEGACY_STOPS.precipitation },
  temperature: { label: "Temperature", title: "Temperature a 2 m", unit: "°C", icon: "temperature", context: "Temperature de l'air", stops: LEGACY_STOPS.temperature },
  snow: { label: "Neige", title: "Hauteur de neige", unit: "cm", icon: "snow", context: "Epaisseur du manteau neigeux modelisee", stops: LEGACY_STOPS.snow }
};
export function finite(value: unknown): number | null {
  if (value === null || value === undefined || String(value).trim() === "" || String(value).trim() === "-") return null;
  const n = Number(value); return Number.isFinite(n) ? n : null;
}
export function speed(u: number | null, v: number | null): number | null { return u === null || v === null ? null : Math.hypot(u, v) * 3.6; }
// Meteorological direction describes where wind comes FROM. Vectors and particles move TO.
export function directionFrom(u: number, v: number): number { return (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360; }
export function compass(degrees: number, language = 'fr'): string {
  const east = language === 'de' || language === 'rm' ? 'O' : 'E';
  const west = language === 'de' || language === 'en' ? 'W' : language === 'rm' ? 'V' : 'O';
  const point = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][Math.round(degrees / 22.5) % 16];
  return point.replace(/[EW]/g, letter => letter === 'E' ? east : west);
}
export function indexAt(grid: Grid, lon: number, lat: number): number | null {
  if (lon < grid.west || lon >= grid.east || lat <= grid.south || lat > grid.north) return null;
  return Math.min(grid.height - 1, Math.floor((grid.north - lat) / (grid.north - grid.south) * grid.height)) * grid.width
    + Math.min(grid.width - 1, Math.floor((lon - grid.west) / (grid.east - grid.west) * grid.width));
}
export function showsOnRaster(metric: Metric, value: number): boolean {
  return !(metric === 'precipitation' && value < .05 || metric === 'snow' && value < .5);
}
export function valueAt(frame: Frame, metric: Metric, index: number): number | null { return metric === "wind" ? speed(frame.u[index], frame.v[index]) : frame[metric][index]; }
export function format(value: number | null, digits = 1, locale = "fr-CH"): string { return value === null || !Number.isFinite(value) ? "--" : new Intl.NumberFormat([locale, 'de-CH'], { maximumFractionDigits: digits }).format(value); }
const supportsRomanshDates = Intl.DateTimeFormat.supportedLocalesOf('rm-CH').length > 0;

export function swissDateTimeFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const numericFallback = locale === 'rm-CH' && !supportsRomanshDates;
  return new Intl.DateTimeFormat(numericFallback ? 'de-CH' : locale, {
    ...options,
    ...(numericFallback && options.month ? { day: '2-digit', month: '2-digit' } as const : {}),
    timeZone: 'Europe/Zurich'
  });
}

export function localTime(iso: string, date = true, locale = "fr-CH"): string {
  return swissDateTimeFormat(locale, { ...(date ? { day: "2-digit", month: "short" } as const : {}), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}
export function color(metric: Metric, value: number, ramp?: string, precipitationHours: PrecipitationHours = 1): [number, number, number] {
  const stops = colorRamp(metric, ramp, precipitationHours).rgb;
  let a = stops[0], b = stops[stops.length - 1];
  for (let i=1; i<stops.length; i++) { if(value <= stops[i][0]) { a=stops[i-1]; b=stops[i]; break; } }
  const t=Math.max(0,Math.min(1,(value-a[0])/(b[0]-a[0])));
  return a[1].map((n,i)=>Math.round(n+(b[1][i]-n)*t)) as [number,number,number];
}
export function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(c==='"') { if(quoted && text[i+1]==='"') {cell+='"';i++;} else quoted=!quoted; }
    else if(c===';' && !quoted) {row.push(cell);cell="";}
    else if((c==='\n'||c==='\r') && !quoted) { if(c==='\r' && text[i+1]==='\n') i++; row.push(cell); if(row.some(x=>x.trim()))rows.push(row);row=[];cell=""; }
    else cell+=c;
  }
  row.push(cell); if(row.some(x=>x.trim())) rows.push(row);
  const headers=rows.shift()?.map(x=>x.replace(/^\uFEFF/, "").trim()) ?? [];
  return rows.map(cells=>Object.fromEntries(headers.map((h,i)=>[h,cells[i]?.trim() ?? ""])));
}
export async function fetchText(url: string, signal?: AbortSignal, encoding="utf-8"): Promise<string> {
  const response=await fetch(url,{signal}); if(!response.ok) throw new Error(`HTTP ${response.status}`);
  return new TextDecoder(encoding).decode(await response.arrayBuffer());
}
export async function loadStations(signal?: AbortSignal): Promise<Station[]> {
  const [metadata,current]=await Promise.all([
    fetchText("https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/ogd-smn_meta_stations.csv",signal,"windows-1252"),
    fetchText("https://data.geo.admin.ch/ch.meteoschweiz.messwerte-aktuell/VQHA80.csv",signal)
  ]);
  const locations=new Map(parseCsv(metadata).map(r=>[r.station_abbr,r]));
  return parseCsv(current).flatMap(r=>{
    const id=r["Station/Location"], m=locations.get(id), t=r.Date;
    if(!m || !/^\d{12}$/.test(t)) return [];
    const lon=finite(m.station_coordinates_wgs84_lon), lat=finite(m.station_coordinates_wgs84_lat);
    if(lon===null||lat===null) return [];
    return [{id,name:m.station_name,lon,lat,altitude:Number(m.station_height_masl),time:`${t.slice(0,4)}-${t.slice(4,6)}-${t.slice(6,8)}T${t.slice(8,10)}:${t.slice(10,12)}:00Z`,
      wind:finite(r.fu3010z0),direction:finite(r.dkl010z0),gust:finite(r.fu3010z1),temperature:finite(r.tre200s0),precipitation:finite(r.rre150z0)}];
  });
}
export async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response=await fetch(url,{signal,cache:"no-cache"}); if(!response.ok) throw new Error(`HTTP ${response.status}`); return response.json() as Promise<T>;
}
export function validateManifest(value: Manifest): void {
  if(value.schemaVersion!==1 || !value.frames?.length || !Number.isFinite(Date.parse(value.run))) throw new Error("Catalogue meteo invalide");
  const g=value.grid;
  if(!g || !Number.isInteger(g.width)||!Number.isInteger(g.height)||g.width<2||g.height<2||g.width*g.height>1_000_000||g.west>=g.east||g.south>=g.north) throw new Error("Grille meteo invalide");
  for(const f of value.frames) if(!/^[a-zA-Z0-9_-]+\/\d{3}\.json$/.test(f.path) || !Number.isFinite(Date.parse(f.validTime))) throw new Error("Echeance invalide");
  if(value.pointTiles && (!Number.isInteger(value.pointTiles.size) || value.pointTiles.size < 1 || value.pointTiles.size > 32 ||
    value.pointTiles.path !== `${value.frames[0].path.split('/')[0]}/points`)) throw new Error('Tuiles de prevision invalides');
  const windows = value.precipitationAccumulations;
  if (windows !== undefined && (!Array.isArray(windows) || new Set(windows).size !== windows.length ||
    windows.some(hours => hours !== 6 && hours !== 24 || !value.frames.some(frame => frame.hour >= hours)))) {
    throw new Error('Cumuls de precipitation invalides');
  }
}
export function accumulationPath(path: string, hours: AccumulationHours): string {
  return path.replace('/', `/precipitation-${hours}h/`);
}

export function validateAccumulation(grid: AccumulationGrid, manifest: Manifest, entry: Manifest['frames'][number], hours: AccumulationHours): void {
  if (grid.run !== manifest.run || grid.hour !== entry.hour || grid.validTime !== entry.validTime || grid.hours !== hours ||
    !Array.isArray(grid.precipitation) || grid.precipitation.length !== manifest.grid.width * manifest.grid.height ||
    grid.precipitation.some(value => value !== null && (!Number.isFinite(value) || value < 0))) {
    throw new Error('Grille de cumul invalide');
  }
}

export function validateFrame(frame: Frame, manifest: Manifest, hour: number): void {
  if(frame.run!==manifest.run || frame.hour!==hour || frame.validTime!==manifest.frames.find(f=>f.hour===hour)?.validTime) throw new Error("Echeance et modele incoherents");
  for(const key of ["u","v","temperature","precipitation","snow"] as const) {
    if(!Array.isArray(frame[key])||frame[key].length!==manifest.grid.width*manifest.grid.height || frame[key].some(v=>v!==null && (typeof v!=="number" || !Number.isFinite(v)))) throw new Error("Champ meteo invalide");
  }
}
