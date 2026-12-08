import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { writeWidgetTranslations } from './widget-translations.mjs';

const root=path.resolve(import.meta.dirname,'..');
const client=path.resolve(process.argv[2]??process.env.EXB_CLIENT??path.join(root,'.tmp/exb-1.17/ArcGISExperienceBuilder/client'));
const packageFile=path.join(client,'package.json');
const pkg=JSON.parse(await readFile(packageFile,'utf8'));
if(pkg.name!=='exb-client'||pkg.version!=='1.17.0')throw new Error('An Experience Builder Developer Edition 1.17 client directory is required.');
const extensions=path.join(client,'your-extensions');
const extensionManifest=path.join(extensions,'manifest.json');
await mkdir(extensions,{recursive:true});
try {
  await writeFile(extensionManifest, JSON.stringify({
    name: 'meteoswiss-extensions',
    type: 'exb-web-extension-repo',
    description: 'Local Experience Builder extensions',
  }, null, 2)+'\n', { flag: 'wx' });
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}
const destination=path.join(extensions,'widgets/meteo-swiss');
await writeWidgetTranslations(root);
await mkdir(destination,{recursive:true});
await cp(path.join(root,'widgets/meteo-swiss'),destination,{recursive:true});
for (const surface of ['runtime','setting']) await rm(path.join(destination,'src',surface,'translations/fr.ts'),{force:true});
const baseConfig=JSON.parse(await readFile(path.join(client,'tsconfig.json'),'utf8'));
await writeFile(path.join(client,'tsconfig.meteo.json'),JSON.stringify({extends:'./tsconfig.json',compilerOptions:{target:'ES2022',lib:['DOM','DOM.Iterable','ES2022'],paths:{...baseConfig.compilerOptions.paths,'arcgis-charts-components':['node_modules/@arcgis/charts-components']}},include:['your-extensions/widgets/meteo-swiss','types','jimu-core/lib/types'],exclude:['node_modules','**/*.js']},null,2)+'\n');
// Some 1.17 clients lack a tscheck script.
if(!pkg.scripts.tscheck){pkg.scripts.tscheck='tsc --noEmit -p tsconfig.meteo.json';await writeFile(packageFile,JSON.stringify(pkg,null,2)+'\n');}
console.log(`Staged native widget for ExB ${pkg.version}: ${destination}`);
console.log(`Run npm run tscheck, npm test -- --testPathPattern=meteo-swiss, and npm run build:prod from ${client}`);
