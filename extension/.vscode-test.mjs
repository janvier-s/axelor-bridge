// Integration test config for `vscode-test` (@vscode/test-cli).
// Isolation: VS Code is downloaded into ./.vscode-test/ and runs with a throw-away user-data and
// extensions dir, so the user's own VS Code profile and extensions are never touched.
// The server port is 4101 (set in user settings before activation) so it never collides with a
// GhostText/Axelor Bridge instance already listening on the default 4001.
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {defineConfig} from '@vscode/test-cli';

export const testPort = 4101;

const root = mkdtempSync(join(tmpdir(), 'axelor-bridge-test-'));
const userData = join(root, 'user-data');
const workspace = join(root, 'workspace');
mkdirSync(join(userData, 'User'), {recursive: true});
mkdirSync(workspace, {recursive: true});
writeFileSync(
	join(userData, 'User', 'settings.json'),
	JSON.stringify({
		'axelorBridge.serverPort': testPort,
		'files.autoSave': 'off',
		'editor.formatOnSave': false,
		'workbench.startupEditor': 'none',
		'security.workspace.trust.enabled': false,
	}),
);

export default defineConfig({
	files: 'out/test/integration/**/*.test.js',
	workspaceFolder: workspace,
	launchArgs: [
		`--user-data-dir=${userData}`,
		`--extensions-dir=${join(root, 'extensions')}`,
		'--disable-extensions',
	],
	env: {AXELOR_BRIDGE_TEST_PORT: String(testPort), AXELOR_BRIDGE_TEST_USER_DATA: userData},
	mocha: {ui: 'tdd', timeout: 30_000},
});
