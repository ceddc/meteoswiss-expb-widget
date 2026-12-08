import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const directory = process.argv[2] ?? 'public/data';
const readJson = async file => JSON.parse(await readFile(path.join(directory, file), 'utf8'));
const fields = ['u', 'v', 'temperature', 'precipitation', 'snow'];
const missing = -2147483648;

for (const [model, frameCount] of [['ch1', 34], ['ch2', 121]]) {
  const manifest = await readJson(`${model}.json`);
  const { grid, frames, pointTiles, run } = manifest;
  const start = Date.parse(run);
  const folder = frames[0].path.split('/')[0];
  assert.equal(manifest.source, 'MeteoSwiss');
  assert.ok(Number.isFinite(start));
  assert.equal(frames.length, frameCount);
  assert.match(folder, new RegExp(`^icon-${model}-\\d{8}T\\d{4}Z$`));
  assert.equal(pointTiles.path, `${folder}/points`);
  assert.equal(pointTiles.size, 8);

  const sampleHours = [0, Math.floor(frameCount / 2), frameCount - 1];
  const samples = new Map();
  const windows = manifest.precipitationAccumulations;
  if (windows !== undefined) assert.deepEqual(windows, [6, 24]);
  const precipitationHistory = [];
  const times = frames.map(({ hour, validTime }) => ({ hour, validTime }));
  for (const [hour, entry] of frames.entries()) {
    assert.equal(entry.hour, hour);
    assert.equal(Date.parse(entry.validTime), start + hour * 3_600_000);
    assert.equal(entry.path, `${folder}/${String(hour).padStart(3, '0')}.json`);
    const frame = await readJson(entry.path);
    assert.equal(frame.run, run);
    assert.equal(frame.hour, hour);
    assert.equal(frame.validTime, entry.validTime);
    for (const field of fields) {
      assert.equal(frame[field].length, grid.width * grid.height);
      assert.ok(frame[field].every(value => value === null || Number.isFinite(value)));
    }
    if (sampleHours.includes(hour)) samples.set(hour, frame);
    if (!windows || hour === 0) continue;
    precipitationHistory.push(frame.precipitation);
    if (precipitationHistory.length > 24) precipitationHistory.shift();
    for (const hours of windows) {
      if (hour < hours) continue;
      const total = await readJson(`${folder}/precipitation-${hours}h/${String(hour).padStart(3, '0')}.json`);
      assert.deepEqual([total.run, total.hour, total.validTime, total.hours], [run, hour, entry.validTime, hours]);
      assert.equal(total.precipitation.length, grid.width * grid.height);
      const history = precipitationHistory.slice(-hours);
      for (const [cell, sum] of total.precipitation.entries()) {
        let expected = 0;
        for (const hourly of history) {
          if (hourly[cell] === null) { expected = null; break; }
          expected += Math.round(hourly[cell] * 100);
        }
        assert.equal(sum, expected === null ? null : expected / 100);
      }
    }
  }

  let tileCount = 0;
  for (let y = 0; y < grid.height; y += 8) {
    for (let x = 0; x < grid.width; x += 8) {
      const tile = await readJson(`${pointTiles.path}/${x / 8}-${y / 8}.json`);
      const width = Math.min(8, grid.width - x);
      const height = Math.min(8, grid.height - y);
      assert.deepEqual([tile.run, tile.x, tile.y, tile.width, tile.height, tile.scale], [run, x, y, width, height, 100]);
      assert.deepEqual(tile.grid, grid);
      assert.deepEqual(tile.frames, times);
      for (const field of fields) {
        assert.equal(tile[field].length, width * height * frameCount);
        assert.ok(tile[field].every(Number.isInteger));
        for (const cell of [0, width * height - 1]) {
          const gridIndex = (y + Math.floor(cell / width)) * grid.width + x + cell % width;
          for (const [hour, frame] of samples) {
            const value = frame[field][gridIndex];
            const expected = value === null ? missing : Math.round(value * 100) || 0;
            assert.equal(tile[field][cell * frameCount + hour], expected);
          }
        }
      }
      tileCount++;
    }
  }
  console.log(`${model}: ${run}, ${frameCount} hourly grids and ${tileCount} point tiles${windows ? ' and 6 h / 24 h accumulations' : ''} validated`);
}
