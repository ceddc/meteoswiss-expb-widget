import { pointTileRequest, samplePointTile, validatePointTile, type PointTile } from '../src/shared/point-tiles';
import { validateManifest, type Manifest } from '../src/shared/weather';

test('edge tiles preserve the partial last column and exact zero/null/scaled values', () => {
  const run = '2026-10-17T00:00:00Z';
  const manifest = { schemaVersion: 1, run, grid: { west: 0, east: 3, south: 0, north: 2, width: 3, height: 2 }, pointTiles: { size: 2, path: 'run/points' },
    frames: [0,1].map(hour => ({ hour, validTime: new Date(Date.parse(run) + hour * 3600000).toISOString(), path: `run/00${hour}.json` })) } as Manifest;
  const request = pointTileRequest(manifest, 5)!;
  expect(request).toMatchObject({ x: 2, y: 0, width: 1, height: 2, path: 'run/points/1-0.json' });
  const tile: PointTile = { schemaVersion: 1, run, scale: 100, grid: manifest.grid, x: 2, y: 0, width: 1, height: 2, frames: manifest.frames,
    u: [0,0,300,0], v: [0,0,400,0], temperature: [0,0,-1234,0], precipitation: [0,0,-2147483648,12], snow: [0,0,0,123456] };
  validateManifest(manifest); validatePointTile(tile, manifest, request);
  expect(samplePointTile(tile, manifest, 5, [0,1])).toEqual([
    expect.objectContaining({ wind: 18, temperature: -12.34, precipitation: null, snow: 0 }),
    expect.objectContaining({ wind: 0, direction: null, precipitation: .12, snow: 1234.56 })
  ]);
  expect(() => validatePointTile({ ...tile, grid: { ...tile.grid, north: 4 } }, manifest, request)).toThrow();
  expect(() => validatePointTile({ ...tile, u: [1] }, manifest, request)).toThrow();
  expect(() => validatePointTile({ ...tile, u: [0,0,NaN,0] }, manifest, request)).toThrow();
  expect(() => validateManifest({ ...manifest, pointTiles: { size: 2, path: '../points' } })).toThrow();
});
