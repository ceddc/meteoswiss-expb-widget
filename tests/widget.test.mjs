import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('official ExB package uses host SDK modules and includes runtime/settings/locales', async () => {
  const root = 'artifacts/widgets/meteo-swiss';
  const manifest = JSON.parse(await readFile(`${root}/manifest.json`, 'utf8'));
  assert.equal(manifest.exbVersion, '1.17.0');
  assert.deepEqual(manifest.translatedLocales, ['fr', 'de', 'it', 'rm', 'en']);
  assert.ok(manifest.dependency.includes('jimu-arcgis'));
  for (const surface of ['runtime', 'setting']) {
    const code = await readFile(`${root}/dist/${surface}/${surface === 'runtime' ? 'widget' : 'setting'}.js`, 'utf8');
    let dependencies;
    vm.runInNewContext(code, { System: { register(deps) { dependencies = deps; } } });
    assert.ok(dependencies.length > 0);
    assert.ok(dependencies.every(id => /^(jimu-|esri\/|calcite-components$)/.test(id)));
    assert.ok(!code.includes('@arcgis/core'));
    if (surface === 'runtime') {
      assert.ok(!dependencies.some(id => id.startsWith('jimu-for-builder')));
      assert.ok(!dependencies.includes('esri/geometry/projection'), 'Maps SDK 5.0 removed the legacy projection module');
      assert.ok(dependencies.includes('calcite-components'));
    }
    let reference;
    const snow = { fr: 'Hauteur de neige', de: 'Schneehöhe', it: 'Altezza della neve', rm: 'Autezza da la naiv', en: 'Snow depth' };
    for (const language of manifest.translatedLocales) {
      const locale = await readFile(`${root}/dist/${surface}/translations/${language}.js`, 'utf8');
      let translated;
      vm.runInNewContext(locale, { System: { register(_, declare) { declare(values => { translated = values; }).execute(); } } });
      reference ??= translated;
      assert.equal(translated[surface === 'runtime' ? 'meteoSnow' : 'meteoSettingSnow'], snow[language]);
      assert.deepEqual(Object.keys(translated).sort(), Object.keys(reference).sort());
      for (const [key, value] of Object.entries(translated)) {
        assert.ok(value.trim(), key);
        assert.deepEqual((value.match(/\{\w+\}/g) ?? []).sort(), (reference[key].match(/\{\w+\}/g) ?? []).sort(), key);
      }
    }
  }
  const config = JSON.parse(await readFile(`${root}/config.json`, 'utf8'));
  assert.equal(manifest.license, 'MIT');
  for (const file of ['LICENSE', 'NOTICE', 'widgets/meteo-swiss/MeteoSwiss-palettes-LICENSE.txt', 'widgets/meteo-swiss/Matplotlib-palettes-LICENSE.txt']) {
    assert.equal(await readFile(root + '/' + file.split('/').at(-1), 'utf8'), await readFile(file, 'utf8'));
  }
  assert.equal(config.initialMetric, 'wind');
  assert.equal(config.initialModel, 'ch1');
  assert.equal(config.displayMode, 'both');
  assert.deepEqual(config.colorRamps, {wind:'swiss',precipitation:'swiss',temperature:'swiss',snow:'swiss'});
  assert.deepEqual(config.layerOpacity, {wind:45,precipitation:45,temperature:45,snow:45});
  assert.equal(config.dataUrl, 'https://ceddc.github.io/meteoswiss-expb-widget/');
  assert.deepEqual(config.enabledMetrics, ['wind', 'precipitation', 'temperature', 'snow']);
});
