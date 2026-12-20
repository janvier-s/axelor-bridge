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
		super('Aucune API d\'éditeur de code trouvée sur cette page.');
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
		return {code: 'monaco-missing', message: 'Aucune API d\'éditeur de code trouvée sur cette page.'};
	}

	if (stage === 'socket' && (error as {code?: number} | undefined)?.code !== ORIGIN_REJECTED_CODE) {
		return {code: 'vscode-not-running', message: notRunning(port)};
	}

	if (stage === 'socket') {
		return {code: 'origin-rejected', message: `VS Code a refusé cette page. Ajoutez ${origin} à axelorBridge.allowedOrigins.`};
	}

	if (error instanceof LocalNetworkBlockedError) {
		return {code: 'local-network-blocked', message: 'Le navigateur a bloqué l\'accès à VS Code. Autorisez l\'accès au réseau local pour ce site.'};
	}

	if (error instanceof NotBridgeError || error instanceof SyntaxError) {
		return {
			code: 'not-axelor-bridge',
			message: `Autre chose répond sur le port ${port} (peut-être l'extension officielle GhostText). Désactivez-la ou modifiez axelorBridge.serverPort. Puis définissez localStorage['axelorBridge.port'] sur le même port pour ce site.`,
		};
	}

	return {code: 'vscode-not-running', message: notRunning(port)};
}

const notRunning = (port: number) => `VS Code est injoignable sur le port ${port}.\nVS Code est-il ouvert avec l'extension Axelor Bridge ?`;

/** True when the browser reports the local-network permission as denied (unsupported/throws: false). */
export async function localNetworkDenied(): Promise<boolean> {
	try {
		const status = await navigator.permissions.query({name: 'local-network-access' as PermissionName});
		return status.state === 'denied';
	} catch {
		return false;
	}
}
