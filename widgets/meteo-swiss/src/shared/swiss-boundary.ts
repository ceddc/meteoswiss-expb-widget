import { swissBoundaryRings } from './swiss-boundary-rings';
export { swissBoundaryRings } from './swiss-boundary-rings';

// National territory CH, swissBOUNDARIES3D 2026-01, © swisstopo.
// Generalised in LV95 with a topology-preserving 60 m tolerance, then converted to WGS84.
export function inSwitzerland(lon: number, lat: number): boolean {
  let inside = false;
  for (const ring of swissBoundaryRings) {
    for (let i = 1; i < ring.length; i++) {
      const [x0, y0] = ring[i - 1], [x1, y1] = ring[i];
      if ((y0 > lat) !== (y1 > lat) && lon < x0 + (lat - y0) * (x1 - x0) / (y1 - y0)) inside = !inside;
    }
  }
  return inside;
}
