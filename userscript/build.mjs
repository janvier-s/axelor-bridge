// Builds the readable (non-minified) userscript with its metadata header.
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';

const here = new URL('.', import.meta.url);
const {version} = JSON.parse(await readFile(new URL('../package.json', here), 'utf8'));
if (!version) {
	throw new Error('The root package.json has no "version"');
}

const header = (await readFile(new URL('header.txt', here), 'utf8')).replace('{{version}}', version).trimEnd();

await build({
	entryPoints: [new URL('src/main.ts', here).pathname],
	bundle: true,
	format: 'iife',
	target: 'es2020',
	minify: false,
	charset: 'utf8',
	legalComments: 'inline',
	banner: {js: header},
	outfile: new URL('dist/axelor-vscode-bridge.user.js', here).pathname,
	logLevel: 'info',
});
