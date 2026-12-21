// Builds the readable (non-minified) userscript with its metadata header.
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const here = new URL('.', import.meta.url);
const {version} = JSON.parse(await readFile(new URL('../package.json', here), 'utf8'));
if (!version) {
	throw new Error('The root package.json has no "version"');
}

const header = (await readFile(new URL('header.txt', here), 'utf8')).replace('{{version}}', version).trimEnd();

for (const [entry, name, banner] of [
	['main.ts', 'axelor-vscode-bridge', header],
	['editor.js', 'axelor-codeeditor', (await readFile(new URL('editor-header.txt', here), 'utf8')).trimEnd()],
]) {
	await build({
		entryPoints: [fileURLToPath(new URL('src/' + entry, here))],
		bundle: true,
		format: 'iife',
		target: 'es2020',
		minify: false,
		charset: 'utf8',
		legalComments: 'inline',
		banner: {js: banner},
		// Printed once at load (`[Axelor ↔ VS Code] build …`): tells which build a user really runs.
		define: {__BUILD_ID__: JSON.stringify(`${version} ${new Date().toISOString()}`)},
		outfile: fileURLToPath(new URL('dist/' + name + '.user.js', here)),
		logLevel: 'info',
	});
}
