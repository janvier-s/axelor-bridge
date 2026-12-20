import * as http from 'node:http';
import * as vscode from 'vscode';
import {type WebSocket, WebSocketServer} from 'ws';
import {isAllowedOrigin} from './origin.js';
import {type Subscriptions} from './vscode.js';

let server: http.Server | undefined;

/** Close code sent to clients whose page origin is not allowed (the userscript shows it as a diagnostic). */
export const ORIGIN_REJECTED = 4003;

function getAllowedOrigins(): string[] {
	return vscode.workspace.getConfiguration('axelorBridge').get<string[]>('allowedOrigins', ['http://localhost:8080', 'https://*.aos.pok.biz', 'https://*.aos.pok.mobi', 'https://aos.pok.biz', 'https://aos.pok.mobi']);
}

function getPort() {
	return vscode.workspace.getConfiguration('axelorBridge').get('serverPort', 4001);
}

async function pingResponder(_: unknown, response: http.ServerResponse) {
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
	onConnection: (socket: WebSocket, request: http.IncomingMessage) => void,
) {
	console.log('Axelor Bridge: Server starting');
	server?.close();
	server = http.createServer(pingResponder);

	try {
		await listen(server);
	} catch (error) {
		server.close();
		server = undefined;
		void vscode.commands.executeCommand('setContext', 'axelorBridge.server', false);
		throw error;
	}

	const ws = new WebSocketServer({server});
	ws.on('connection', (socket, request) => {
		const {origin} = request.headers;
		if (!isAllowedOrigin(origin, getAllowedOrigins())) {
			console.warn(`Axelor Bridge: rejected connection from origin ${origin ?? '(none)'}`);
			socket.close(ORIGIN_REJECTED, 'Origin not allowed; add it to axelorBridge.allowedOrigins');
			return;
		}

		onConnection(socket, request);
	});
	console.log(`Axelor Bridge: Server started on ${HOST}:${getPort()}`);

	void vscode.commands.executeCommand('setContext', 'axelorBridge.server', true);
	subscriptions.push({
		dispose() {
			server?.close();
		},
	});
}

export function stopServer(): void {
	server?.close();
	server = undefined;
	console.log('Axelor Bridge: Server stopped');

	void vscode.commands.executeCommand('setContext', 'axelorBridge.server', false);
}
