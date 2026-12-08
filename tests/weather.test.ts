import test from "node:test";
import assert from "node:assert/strict";
import type { Frame, Manifest } from "../widgets/meteo-swiss/src/shared/weather.ts";
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
// Shared code now imports the palette module. Resolve TypeScript imports as the
// real browser bundles do, while keeping this lightweight Node test runner.
const bundle = await build({ entryPoints: [fileURLToPath(new URL('../widgets/meteo-swiss/src/shared/weather.ts', import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm' });
const { finite, speed, directionFrom, compass, indexAt, valueAt, parseCsv, loadStations, color, validateFrame, validateManifest } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

test("missing station measurements remain null; zero is a real measurement",()=>{
  for(const v of ["", " ", "-",null,undefined,"NaN"])assert.equal(finite(v),null);
  assert.equal(finite("0.00"),0);assert.equal(finite("-5.2"),-5.2);
});
test("wind magnitude converts m/s to km/h; direction is meteorological FROM",()=>{
  assert.equal(speed(3,4),18);assert.equal(speed(null,0),null);
  assert.equal(directionFrom(0,-10),0);assert.equal(directionFrom(-10,0),90);
  assert.equal(directionFrom(0,10),180);assert.equal(directionFrom(10,0),270);
  assert.equal(compass(359),"N");assert.equal(compass(225),"SO");
  assert.equal(compass(225, "en"), "SW"); assert.equal(compass(292.5, "en"), "WNW");
});
const grid={west:6,east:8,south:45,north:47,width:2,height:2};
const frame:Frame={run:"2026-10-16T09:00:00Z",hour:1,validTime:"2026-10-16T10:00:00Z",u:[0,3,null,0],v:[-10,4,null,0],temperature:[1,2,3,null],precipitation:[0,.5,null,4],snow:[null,0,10,100]};
const manifest:Manifest={schemaVersion:1,source:"MeteoSwiss",model:"ICON-CH1-EPS",run:frame.run,generatedAt:frame.run,member:"control",grid,frames:[{hour:1,validTime:frame.validTime,path:"icon-ch1-20261016T0900Z/001.json"}]};
test("raster cells are north-to-south and out-of-domain points have no value",()=>{
  assert.equal(indexAt(grid,6.5,46.5),0);assert.equal(indexAt(grid,7.5,45.5),3);
  for(const [lon,lat] of [[5.99,46],[8,46],[7,45],[7,47.01]])assert.equal(indexAt(grid,lon,lat),null);
  assert.equal(valueAt(frame,"wind",1),18);assert.equal(valueAt(frame,"snow",0),null);assert.equal(valueAt(frame,"precipitation",0),0);
});
test("CSV parser preserves quoted semicolons, newlines, escaped quotes and BOM",()=>{
  assert.deepEqual(parseCsv('\uFEFFid;name;value\r\nABC;"Station; \"\"A\"\"\r\nNord";0\r\n'),[{id:"ABC",name:'Station; "A"\r\nNord',value:"0"}]);
});
test("manifest and field validation reject mixed model runs, truncated grids and unsafe paths",()=>{
  validateManifest(manifest);validateFrame(frame,manifest,1);
  assert.throws(()=>validateFrame({...frame,run:"2026-10-16T06:00:00Z"},manifest,1));
  assert.throws(()=>validateFrame({...frame,snow:[0]},manifest,1));
  assert.throws(()=>validateFrame({...frame,u:[Infinity,0,0,0]},manifest,1));
  assert.throws(()=>validateManifest({...manifest,frames:[{...manifest.frames[0],path:"../../secrets.json"}]}));
});
test("colour scale clamps extremes to the legend endpoints",()=>{
  assert.deepEqual(color("wind",-50),color("wind",0));assert.deepEqual(color("wind",500),color("wind",100));
});

test("SwissMetNet joins St-Prex and Pully and preserves measured values and missing fields", async context => {
  const metadata = [
    'station_abbr;station_name;station_coordinates_wgs84_lon;station_coordinates_wgs84_lat;station_height_masl',
    'PRE;St-Prex;6.46;46.48;425',
    'PUY;Pully;6.67;46.51;456'
  ].join('\n');
  const snapshot = [
    'Station/Location;Date;tre200s0;rre150z0;fu3010z0;dkl010z0;fu3010z1',
    'PRE;202612061010;-;-;21.20;2.00;32.40',
    'PUY;202612061010;2.80;0.00;4.70;81.00;12.20'
  ].join('\n');
  context.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('ogd-smn_meta_stations.csv')) return new Response(metadata);
    assert.ok(url.endsWith('VQHA80.csv'));
    return new Response(snapshot);
  });
  const [pre, puy] = await loadStations();
  assert.deepEqual(pre, { id: 'PRE', name: 'St-Prex', lon: 6.46, lat: 46.48, altitude: 425,
    time: '2026-12-06T10:10:00Z', temperature: null, precipitation: null, wind: 21.2, direction: 2, gust: 32.4 });
  assert.deepEqual(puy, { id: 'PUY', name: 'Pully', lon: 6.67, lat: 46.51, altitude: 456,
    time: pre.time, temperature: 2.8, precipitation: 0, wind: 4.7, direction: 81, gust: 12.2 });
});
