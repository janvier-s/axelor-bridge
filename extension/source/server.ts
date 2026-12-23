import * as http from 'node:http';
import * as vscode from 'vscode';
import {type RawData, type WebSocket, WebSocketServer} from 'ws';
import {ui} from './axelor.js';
import {isAllowedOrigin, normaliseOrigin, wildcardForOrigin} from './origin.js';
import {type Subscriptions} from './vscode.js';

let server: http.Server | undefined;

/** Close code sent to clients whose page origin is not allowed (the userscript shows it as a diagnostic). */
export const ORIGIN_REJECTED = 4003;

const DEFAULT_ALLOWED_ORIGINS = ['http://localhost:8080'];
const MAX_PENDING_MESSAGES = 16;
const MAX_PENDING_BYTES = 2 * 1024 * 1024;
const allowButton = 'Autoriser';
const denyButton = 'Refuser';

/** In-flight approval prompts keyed by canonical origin, so simultaneous sockets trigger one prompt. */
const pendingApprovals = new Map<string, Promise<boolean>>();
/** Origins explicitly denied by the user during this session (cleared on server restart or config change). */
const deniedOrigins = new Set<string>();

export function clearDeniedOrigins(): void {
	deniedOrigins.clear();
}

function getAllowedOrigins(): string[] {
	return vscode.workspace.getConfiguration('axelorBridge').get<string[]>('allowedOrigins', DEFAULT_ALLOWED_ORIGINS);
}

async function addAllowedOrigin(entry: string): Promise<void> {
	const config = vscode.workspace.getConfiguration('axelorBridge');
	const existing = config.inspect<string[]>('allowedOrigins')?.globalValue ?? getAllowedOrigins();
	if (existing.includes(entry)) {
		return;
	}

	await config.update('allowedOrigins', [...existing, entry], vscode.ConfigurationTarget.Global);
}

async function askOriginApproval(origin: string): Promise<boolean> {
	const existing = pendingApprovals.get(origin);
	if (existing) {
		return existing;
	}

	const wildcard = wildcardForOrigin(origin);
	const wildcardButton = wildcard ? `Autoriser ${wildcard}` : undefined;
	const buttons = wildcardButton ? [allowButton, wildcardButton, denyButton] : [allowButton, denyButton];

	const decision = (async () => {
		const choice = await ui.showWarningMessage(
			`Axelor Bridge : autoriser ${origin} à se connecter ?`,
			...buttons,
		);
		if (choice === allowButton) {
			await addAllowedOrigin(origin);
			return true;
		}

		if (wildcard && choice === wildcardButton) {
			await addAllowedOrigin(wildcard);
			return true;
		}

		if (choice === denyButton) {
			deniedOrigins.add(origin);
		}

		return false;
	})().finally(() => {
		pendingApprovals.delete(origin);
	});

	pendingApprovals.set(origin, decision);
	return decision;
}

function byteLength(data: RawData): number {
	if (Buffer.isBuffer(data)) {
		return data.byteLength;
	}

	if (Array.isArray(data)) {
		return data.reduce((total, chunk) => total + chunk.byteLength, 0);
	}

	return data.byteLength;
}

function handleUnapprovedOrigin(
	socket: WebSocket,
	request: http.IncomingMessage,
	current: http.Server,
	onConnection: (socket: WebSocket, request: http.IncomingMessage) => void,
): void {
	const rawOrigin = request.headers.origin;
	const origin = normaliseOrigin(rawOrigin);
	if (!origin || deniedOrigins.has(origin)) {
		console.warn(`Axelor Bridge: rejected connection from origin ${rawOrigin ?? '(none)'}`);
		socket.close(ORIGIN_REJECTED, 'Origin not allowed; add it to axelorBridge.allowedOrigins');
		return;
	}

	const buffered: Array<{data: RawData; isBinary: boolean}> = [];
	let bufferedBytes = 0;
	let closed = false;

	const onClose = () => {
		closed = true;
	};

	const onMessage = (data: RawData, isBinary: boolean) => {
		bufferedBytes += byteLength(data);
		if (buffered.length >= MAX_PENDING_MESSAGES || bufferedBytes > MAX_PENDING_BYTES) {
			socket.close(ORIGIN_REJECTED, 'Origin not allowed; add it to axelorBridge.allowedOrigins');
			return;
		}

		buffered.push({data, isBinary});
	};

	socket.once('close', onClose);
	socket.on('message', onMessage);

	void askOriginApproval(origin).then((approved) => {
		socket.off('close', onClose);
		socket.off('message', onMessage);
		if (closed || socket.readyState !== socket.OPEN) {
			return;
		}

		if (server !== current) {
			socket.close();
			return;
		}

		if (!approved) {
			console.warn(`Axelor Bridge: rejected connection from origin ${origin}`);
			socket.close(ORIGIN_REJECTED, 'Origin not allowed; add it to axelorBridge.allowedOrigins');
			return;
		}

		onConnection(socket, request);
		for (const item of buffered) {
			socket.emit('message', item.data, item.isBinary);
		}
	}, (error: unknown) => {
		socket.off('close', onClose);
		socket.off('message', onMessage);
		console.error('Axelor Bridge: origin approval failed', error);
		if (!closed && socket.readyState === socket.OPEN) {
			socket.close(ORIGIN_REJECTED, 'Origin not allowed; add it to axelorBridge.allowedOrigins');
		}
	});
}

function getPort() {
	return vscode.workspace.getConfiguration('axelorBridge').get('serverPort', 4001);
}

export async function peer(port: number, transfer: boolean): Promise<'other' | 'waiting' | 'released' | 'busy' | 'legacy'> {
	const url = 'http://' + HOST + ':' + port;
	try {
		const response = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(1000)});
		if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return 'other';
		const info = await response.json() as Record<string, unknown>;
		if (info.Axelor !== true || info.ProtocolVersion !== 1 || info.WebSocketPort !== port) return 'other';
		if (!transfer) return 'waiting';
		if (info.transfer !== true) return 'legacy';
		const reply = await fetch(url + '/transfer', {
			method: 'POST', headers: {'X-Axelor-Bridge': 'transfer'}, redirect: 'error', signal: AbortSignal.timeout(1500),
		});
		return reply.status === 204 ? 'released' : 'busy';
	} catch {
		return 'other';
	}
}

function pingResponder(response: http.ServerResponse) {
	response.writeHead(200, {
		'Content-Type': 'application/json',
		// The userscript fetches this from the Axelor page (another origin), unlike the GhostText browser
		// extension. `*` (not the allow-list) keeps the origin check on the WebSocket, so a refused origin
		// still gets the precise "origin rejected" diagnostic. The reply holds no secret.
		'Access-Control-Allow-Origin': '*',
	});
	response.end(
		JSON.stringify({
			// eslint-disable-next-line @typescript-eslint/naming-convention
			ProtocolVersion: 1,
			// eslint-disable-next-line @typescript-eslint/naming-convention
			WebSocketPort: getPort(),
			// eslint-disable-next-line @typescript-eslint/naming-convention
			Axelor: true,
			transfer: true,
		}),
	);
}

export class Eaddrinuse extends Error {
	constructor(readonly port: number) {
		super(`The port ${port} is already in use`);
	}
}

/** Only the local machine may connect: the browser page talks to 127.0.0.1. */
export const HOST = '127.0.0.1';

async function listen(server: http.Server) {
	const port = getPort();
	return new Promise((resolve, reject) => {
		server
			.listen(port, HOST)
			.once('listening', resolve)
			.once('error', (error) => {
				if ((error as any).code === 'EADDRINUSE') {
					reject(new Eaddrinuse(port));
				} else {
					reject(error);
				}
			});
	});
}

export async function startServer(
	subscriptions: Subscriptions,
	hasOpenFiles: () => boolean,
	onConnection: (socket: WebSocket, request: http.IncomingMessage) => void,
) {
	console.log('Axelor Bridge: Server starting');
	clearDeniedOrigins();
	server?.close();
	const current = http.createServer((request, response) => {
		if (request.url !== '/transfer' || request.method !== 'POST') {
			pingResponder(response);
			return;
		}

		// Browser pages cannot request a handover, even from an allowed Axelor origin.
		const headers = request.headers;
		if (headers.origin !== undefined || headers['x-axelor-bridge'] !== 'transfer') {
			response.writeHead(403).end();
			return;
		}

		if (current !== server || ws.clients.size || hasOpenFiles()) {
			response.writeHead(409).end();
			return;
		}

		stopServer();
		response.writeHead(204, {Connection: 'close'}).end();
	});
	server = current;

	try {
		await listen(current);
	} catch (error) {
		current.close();
		if (server !== current) return;
		server = undefined;
		void vscode.commands.executeCommand('setContext', 'axelorBridge.server', false);
		throw error;
	}

	const ws = new WebSocketServer({server: current});
	ws.on('connection', (socket, request) => {
		if (server !== current) {
			socket.close();
			return;
		}
		const {origin} = request.headers;
		if (!isAllowedOrigin(origin, getAllowedOrigins())) {
			handleUnapprovedOrigin(socket, request, current, onConnection);
			return;
		}

		onConnection(socket, request);
	});
	console.log(`Axelor Bridge: Server started on ${HOST}:${getPort()}`);

	void vscode.commands.executeCommand('setContext', 'axelorBridge.server', true);
	subscriptions.push({
		dispose() {
			current.close();
		},
	});
}

export function stopServer(): void {
	server?.close();
	server = undefined;
	console.log('Axelor Bridge: Server stopped');

	void vscode.commands.executeCommand('setContext', 'axelorBridge.server', false);
}
