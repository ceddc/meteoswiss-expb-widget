import { inSwitzerland } from '../src/shared/swiss-boundary';
import { rasterIndices } from '../src/shared/raster-sampling';

test('WGS84 sampling retains all north-to-south cells including zero at the northwest', () => {
  const grid = { west: 6, south: 45, east: 8, north: 47, width: 5, height: 4 };
  expect(rasterIndices(grid, { xmin: 6, ymin: 45, xmax: 8, ymax: 47 }, false)).toEqual(Array.from({ length: 20 }, (_, i) => i));
});
test('WebMercator samples geographic rows nonlinearly and preserves the north/south orientation', () => {
  const grid = { west: -10, south: 0, east: 10, north: 80, width: 2, height: 4 };
  const projectY = (latitude: number) => 6378137 * Math.log(Math.tan(Math.PI / 4 + latitude * Math.PI / 360));
  const indices = rasterIndices(grid, { xmin: -10 / 180 * Math.PI * 6378137, xmax: 10 / 180 * Math.PI * 6378137, ymin: projectY(0), ymax: projectY(80) }, true);
  expect(indices).toEqual([0,1,0,1,2,3,6,7]);
});

test('the Swiss display boundary includes Geneva and Bern and excludes Liechtenstein and both foreign enclaves', () => {
  for (const [lon, lat] of [[6.143, 46.205], [7.447, 46.948]]) expect(inSwitzerland(lon, lat)).toBe(true);
  for (const [lon, lat] of [[9.52, 47.14], [8.687, 47.696], [8.971, 45.969], [6.129, 45.9]]) expect(inSwitzerland(lon, lat)).toBe(false);
});
