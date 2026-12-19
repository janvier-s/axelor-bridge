import {configDefaults, defineConfig} from 'vitest/config';

// `npx vitest run` from the root runs unit tests only; the VS Code integration suite
// (extension/test/integration) runs inside VS Code via `npm run test:integration -w extension`.
export default defineConfig({
	test: {
		exclude: [...configDefaults.exclude, '**/test/integration/**', '**/.vscode-test/**', '**/out/**'],
	},
});
