import { indexAt, type Grid } from './weather';

/** Axis-aligned WGS84/WebMercator raster mapping, without SDK geometry per pixel.
 * Other spatial references still use the host projection engine. */
export function rasterIndices(grid: Grid, extent: { xmin: number; ymin: number; xmax: number; ymax: number }, webMercator: boolean): Array<number | null> {
  const degrees = 180 / Math.PI, radius = 6378137;
  const longitude = Array.from({ length: grid.width }, (_, x) => {
    const value = extent.xmin + (x + .5) * (extent.xmax - extent.xmin) / grid.width;
    return webMercator ? value / radius * degrees : value;
  });
  const latitude = Array.from({ length: grid.height }, (_, y) => {
    const value = extent.ymax - (y + .5) * (extent.ymax - extent.ymin) / grid.height;
    return webMercator ? (2 * Math.atan(Math.exp(value / radius)) - Math.PI / 2) * degrees : value;
  });
  const indices: Array<number | null> = new Array(grid.width * grid.height);
  for (let y = 0; y < grid.height; y++) for (let x = 0; x < grid.width; x++) indices[y * grid.width + x] = indexAt(grid, longitude[x], latitude[y]);
  return indices;
}
