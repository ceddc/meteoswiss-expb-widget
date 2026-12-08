import { color } from './weather';
import { RAMP_OPTIONS, type ColorRampId } from './color-ramps';

// Five-km/h paint bands bound canvas draw calls and share the raster/legend ramp.
const paints = Object.fromEntries(RAMP_OPTIONS.wind.map(id => [id, Array.from({ length: 21 }, (_, band) => `rgb(${color('wind', band * 5, id).join(',')})`)]));
export const WIND_SPEED_COLORS = paints.meteo;
export function windSpeedColors(id?: ColorRampId): string[] { return paints[id ?? 'meteo'] ?? paints.meteo; }
export function windSpeedBand(speedMps: number): number { return Math.max(0, Math.min(20, Math.round(speedMps * 3.6 / 5))); }

// Visual pixels per 33 ms. Projection supplies direction, never the speed:
// the same wind remains recognisably slow/fast at every map zoom level.
export function windTravelPixels(speedMps: number): number { return Math.max(.18, Math.min(6, speedMps * .25)); }
export function windArrowLength(speedMps: number): number { return Math.min(28, 10 + speedMps * .8); }

interface ScreenPoint { x: number; y: number }

/** Clip the projected grid to the screen before computing its area in square pixels. */
export function visibleWindArea(corners: ScreenPoint[], width: number, height: number): number {
  function clip(points: ScreenPoint[], distanceToEdge: (point: ScreenPoint) => number): ScreenPoint[] {
    const result: ScreenPoint[] = [];
    let previous = points[points.length - 1];
    for (const current of points) {
      const from = distanceToEdge(previous), to = distanceToEdge(current);
      if ((from < 0) !== (to < 0)) {
        const t = from / (from - to);
        result.push({ x: previous.x + t * (current.x - previous.x), y: previous.y + t * (current.y - previous.y) });
      }
      if (to >= 0) result.push(current);
      previous = current;
    }
    return result;
  }

  let visible = clip(corners, p => p.x);
  visible = clip(visible, p => width - p.x);
  visible = clip(visible, p => p.y);
  visible = clip(visible, p => height - p.y);
  let twiceArea = 0;
  for (let i = 0; i < visible.length; i++) {
    const a = visible[i], b = visible[(i + 1) % visible.length];
    twiceArea += a.x * b.y - a.y * b.x;
  }
  return Math.abs(twiceArea) / 2;
}
