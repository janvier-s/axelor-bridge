// Launches an ISOLATED VS Code (the @vscode/test-electron build in extension/.vscode-test) with the
// Axelor Bridge extension under development and the e2e driver (driver.cjs). Never touches the
// user's own VS Code profile or extensions. Run `npm run build` first.
//
//   E2E_ROOT=/tmp/axelor-e2e node scripts/e2e/launch.mjs
//
// E2E_ROOT keeps user data (settings, history) between launches, so "quit and relaunch" is realistic.
// Bridge port 4101 (never 4001), poll interval 5 s, control API on 127.0.0.1:4199.
import {existsSync, mkdirSync, readdirSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import process from 'node:process';
import {runTests} from '@vscode/test-electron';

const repo = resolve(import.meta.dirname, '../..');
const root = process.env.E2E_ROOT ?? '/tmp/axelor-e2e';
const userData = join(root, 'user-data');
const workspace = join(root, 'workspace');
mkdirSync(join(userData, 'User'), {recursive: true});
mkdirSync(workspace, {recursive: true});
const settings = join(userData, 'User', 'settings.json');
if (!existsSync(settings)) {
	writeFileSync(settings, JSON.stringify({
		'axelorBridge.serverPort': Number(process.env.E2E_BRIDGE_PORT ?? 4101),
		'axelorBridge.pollSeconds': 5,
		'files.autoSave': 'off',
		'editor.formatOnSave': false,
		'workbench.startupEditor': 'none',
		'security.workspace.trust.enabled': false,
	}, null, 1));
}

const testDir = join(repo, 'extension', '.vscode-test');
const build = readdirSync(testDir).find((name) => name.startsWith('vscode-'));
const vscodeExecutablePath = process.platform === 'darwin'
	? join(testDir, build, 'Visual Studio Code.app', 'Contents', 'MacOS', 'Code')
	: undefined;

await runTests({
	vscodeExecutablePath,
	extensionDevelopmentPath: join(repo, 'extension'),
	extensionTestsPath: join(repo, 'scripts', 'e2e', 'driver.cjs'),
	launchArgs: [workspace, `--user-data-dir=${userData}`, `--extensions-dir=${join(root, 'extensions')}`, '--disable-extensions'],
	extensionTestsEnv: {E2E_CONTROL_PORT: process.env.E2E_CONTROL_PORT ?? '4199'},
});
