// Builds the Chrome (Manifest V3) extension into dist/.
import {cp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const here = new URL('.', import.meta.url);
const path = file => fileURLToPath(new URL(file, here));
const {version} = JSON.parse(await readFile(new URL('../package.json', here), 'utf8'));

await rm(path('dist'), {recursive: true, force: true});
await mkdir(path('dist'), {recursive: true});

const common = {bundle: true, format: 'iife', target: 'chrome110', charset: 'utf8', minify: false, logLevel: 'info'};
await build({
	...common,
	entryPoints: [path('src/content.ts')],
	outfile: path('dist/content.js'),
	define: {__BUILD_ID__: JSON.stringify(`${version} ${new Date().toISOString()}`)},
});
await build({...common, entryPoints: [path('src/background.ts')], outfile: path('dist/background.js')});

const manifest = (await readFile(new URL('manifest.json', here), 'utf8')).replace('{{version}}', version);
await writeFile(path('dist/manifest.json'), manifest);
await cp(path('icons'), path('dist/icons'), {recursive: true});
