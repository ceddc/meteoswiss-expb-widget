import { spawnSync } from 'node:child_process';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const client = path.resolve(process.env.EXB_CLIENT ?? path.join(root, '.tmp/exb-1.17/ArcGISExperienceBuilder/client'));
function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed (${result.status}).`);
}
run(process.execPath, [path.join(root, 'scripts/prepare-exb.mjs'), client], root);
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error('Run this helper using npm run build:widget or npm run test:widget.');
const npm = args => run(process.execPath, [npmCli, ...args], client);
npm(['run', 'tscheck']);
npm(['test', '--', '--runInBand', '--watch=false', '--testPathPattern=meteo-swiss']);
if (process.argv.includes('--test-only')) process.exit(0);
const compiled = path.join(client, 'dist-prod/widgets/meteo-swiss');
if (path.relative(client, compiled) !== path.join('dist-prod', 'widgets', 'meteo-swiss')) throw new Error('Invalid compiler output path');
await rm(compiled, { recursive: true, force: true });
npm(['run', 'build:prod']);

const artifacts = path.join(root, 'artifacts');
const out = path.join(artifacts, 'widgets/meteo-swiss');
// Replace only this script's generated widget output, after checking its target.
if (path.relative(artifacts, out) !== path.join('widgets', 'meteo-swiss')) throw new Error('Invalid output path');
await rm(out, { recursive: true, force: true });
await mkdir(path.dirname(out), { recursive: true });
await cp(compiled, out, { recursive: true });
for (const file of ['LICENSE', 'NOTICE']) {
  await cp(path.join(root, file), path.join(out, file));
}
for (const file of ['MeteoSwiss-palettes-LICENSE.txt', 'Matplotlib-palettes-LICENSE.txt']) {
  await cp(path.join(root, 'widgets/meteo-swiss', file), path.join(out, file));
}
await writeFile(path.join(out, 'BUILD.txt'), 'Built with ArcGIS Experience Builder Developer Edition 1.17.0 and Maps SDK for JavaScript 4.32.\n');
const require = createRequire(path.join(client, 'package.json'));
const JSZip = require('jszip');
const zip = new JSZip();
async function add(folder, prefix) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const absolute = path.join(folder, entry.name), name = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) await add(absolute, name);
    else zip.file(name, await readFile(absolute));
  }
}
await add(out, 'meteo-swiss');
const archive = path.join(artifacts, 'meteo-swiss-widget.zip');
await writeFile(archive, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
console.log(`Widget: ${out}\nZIP: ${archive}`);
