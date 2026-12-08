import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && !['ch1', 'ch2'].includes(args[0]))) {
  throw new Error('Usage: npm run data:refresh -- [ch1|ch2]');
}

const virtualEnv = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
const candidates = process.env.METEO_PYTHON
  ? [process.env.METEO_PYTHON]
  : [path.join(root, virtualEnv), 'python3', 'python'];
const python = candidates.find(command => spawnSync(command, [
  '-c',
  'import sys; assert sys.version_info >= (3, 11); import eccodes, numpy, scipy',
], { stdio: 'ignore' }).status === 0);
if (!python) {
  throw new Error('Python 3.11+ with ecCodes, NumPy and SciPy is required. Set METEO_PYTHON or install scripts/requirements.txt in .venv.');
}

for (const model of args.length ? args : ['ch1', 'ch2']) {
  await new Promise((resolve, reject) => {
    const job = spawn(python, ['scripts/prepare_forecast.py', '--model', model], {
      cwd: root,
      stdio: 'inherit',
    });
    job.once('error', reject);
    job.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`Forecast preparation failed for ${model} (${signal ?? code}).`));
    });
  });
}
