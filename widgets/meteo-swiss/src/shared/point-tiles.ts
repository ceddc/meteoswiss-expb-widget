import { type Grid, type Manifest } from './weather';
import { sampleValues, type PointValues, type PointForecastHour } from './point-forecast';

const fields = ['u', 'v', 'temperature', 'precipitation', 'snow'] as const;
const missing = -2147483648;
export interface PointTile extends Record<keyof PointValues, number[]> {
  schemaVersion: number; scale: number; run: string; grid: Grid;
  x: number; y: number; width: number; height: number;
  frames: Array<{ hour: number; validTime: string }>;
}
export function pointTileRequest(manifest: Manifest, cell: number) {
  const spec = manifest.pointTiles;
  if (!spec) return undefined;
  const column = cell % manifest.grid.width, row = Math.floor(cell / manifest.grid.width);
  const x = Math.floor(column / spec.size) * spec.size, y = Math.floor(row / spec.size) * spec.size;
  return { path: `${spec.path}/${x / spec.size}-${y / spec.size}.json`, x, y,
    width: Math.min(spec.size, manifest.grid.width - x), height: Math.min(spec.size, manifest.grid.height - y) };
}
export function validatePointTile(tile: PointTile, manifest: Manifest, request: NonNullable<ReturnType<typeof pointTileRequest>>): void {
  if (tile.schemaVersion !== 1 || tile.scale !== 100 || tile.run !== manifest.run ||
    tile.x !== request.x || tile.y !== request.y || tile.width !== request.width || tile.height !== request.height ||
    !tile.grid || (['west', 'south', 'east', 'north', 'width', 'height'] as const).some(key => tile.grid[key] !== manifest.grid[key]) ||
    tile.frames?.length !== manifest.frames.length || tile.frames.some((frame, i) => frame.hour !== manifest.frames[i].hour || frame.validTime !== manifest.frames[i].validTime)) throw new Error('Tuile et calcul incoherents');
  const length = tile.width * tile.height * tile.frames.length;
  for (const field of fields) if (!Array.isArray(tile[field]) || tile[field].length !== length || tile[field].some(value => !Number.isInteger(value) || value < missing || value > 2147483647)) throw new Error('Champ de tuile invalide');
}
export function samplePointTile(tile: PointTile, manifest: Manifest, cell: number, indices: number[]): PointForecastHour[] {
  const local = (Math.floor(cell / manifest.grid.width) - tile.y) * tile.width + cell % manifest.grid.width - tile.x;
  return indices.map(index => {
    const offset = local * tile.frames.length + index;
    const values = Object.fromEntries(fields.map(field => [field, tile[field][offset] === missing ? null : tile[field][offset] / tile.scale])) as unknown as PointValues;
    return sampleValues(manifest, index, values);
  });
}
