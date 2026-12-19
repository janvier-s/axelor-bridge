// Builds the extension and the integration tests, then runs them in a downloaded VS Code.
// On Linux without a display (plain CI/SSH) the suite is skipped instead of failing; run it under
// `xvfb-run -a npm run test:integration -w extension` there.
import {spawnSync} from 'node:child_process';
import process from 'node:process';

if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
	console.warn('Skipping VS Code integration tests: no display (use xvfb-run).');
	process.exit(0);
}

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const run = (args) => {
	const result = spawnSync(npx, args, {stdio: 'inherit', shell: process.platform === 'win32'});
	if (result.status !== 0) {
		process.exit(result.status ?? 1);
	}
};

run(['esbuild', 'source/extension.ts', '--bundle', '--platform=node', '--external:vscode', '--outfile=dist/extension.js']);
run([
	'esbuild',
	'test/integration/*.test.ts',
	'--bundle',
	'--platform=node',
	'--format=cjs',
	'--external:vscode',
	'--external:mocha',
	'--outdir=out/test/integration',
]);
run(['vscode-test']);
