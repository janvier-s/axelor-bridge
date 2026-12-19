export type DiagnosticCode =
	| 'vscode-not-running' | 'not-axelor-bridge' | 'origin-rejected' | 'local-network-blocked' | 'monaco-missing';

/** Close code the extension uses when it rejects the page's origin. */
export const ORIGIN_REJECTED_CODE = 4003;

export type DiagnoseStage = 'ping' | 'socket' | 'monaco';

/** Ping answered, but not by the Axelor Bridge extension. */
export class NotBridgeError extends Error {}

/** Ping failed and the browser's local-network permission is denied. */
export class LocalNetworkBlockedError extends Error {}

/** The page has no Monaco editor API. */
export class MonacoMissingError extends Error {
	constructor() {
		super('No code editor API found on this page.');
	}
}

export type DiagnoseContext = {port?: number; origin?: string};

/** Maps a failure at a connection stage to a stable code and an actionable English message. */
export function diagnose(
	error: unknown,
	stage: DiagnoseStage,
	{port = 4001, origin = window.location.origin}: DiagnoseContext = {},
): {code: DiagnosticCode; message: string} {
	if (stage === 'monaco' || error instanceof MonacoMissingError) {
		return {code: 'monaco-missing', message: 'No code editor API found on this page.'};
	}

	if (stage === 'socket' && (error as {code?: number} | undefined)?.code !== ORIGIN_REJECTED_CODE) {
		return {code: 'vscode-not-running', message: notRunning(port)};
	}

	if (stage === 'socket') {
		return {code: 'origin-rejected', message: `VS Code refused this page. Add ${origin} to axelorBridge.allowedOrigins.`};
	}

	if (error instanceof LocalNetworkBlockedError) {
		return {code: 'local-network-blocked', message: 'The browser blocked access to VS Code. Allow local network access for this site.'};
	}

	if (error instanceof NotBridgeError || error instanceof SyntaxError) {
		return {
			code: 'not-axelor-bridge',
			message: `Something else answers on port ${port} (maybe the official GhostText extension). Disable it or change axelorBridge.serverPort. Then set localStorage['axelorBridge.port'] to the same port on this site.`,
		};
	}

	return {code: 'vscode-not-running', message: notRunning(port)};
}

const notRunning = (port: number) => `VS Code isn't reachable on port ${port}. Is VS Code open with the Axelor Bridge extension?`;

/** True when the browser reports the local-network permission as denied (unsupported/throws: false). */
export async function localNetworkDenied(): Promise<boolean> {
	try {
		const status = await navigator.permissions.query({name: 'local-network-access' as PermissionName});
		return status.state === 'denied';
	} catch {
		return false;
	}
}
