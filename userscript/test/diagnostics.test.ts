// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {diagnose, NotBridgeError} from '../src/diagnostics.js';
import {SocketClosedError, Session} from '../src/session.js';
import {editorElement, editorFixture, FakeWebSocket, installFetch, installMonaco, toolbarFixture, waitFor} from './fakes.js';

const PORT = 47_998;
const ctx = {port: PORT, origin: 'https://erp.example.com'};
const toastText = () => [...document.querySelectorAll('[data-axelor-bridge="toast"]')].map((toast) => toast.textContent).join('\n');

let session: Session | undefined;

beforeEach(() => {
	FakeWebSocket.instances = [];
	window.location.hash = '#/ds/action-meta-actions/edit/6552';
	vi.stubGlobal('WebSocket', FakeWebSocket);
});

afterEach(() => {
	session?.stop();
	session = undefined;
	document.body.innerHTML = '';
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function page() {
	installFetch(PORT, {id: 6552, version: 4, name: 'a', xml: 'x'.repeat(100)});
	installMonaco().add('inmemory://model/1', 'x'.repeat(100));
	document.body.append(toolbarFixture(['new', 'save', 'back', 'more']), editorFixture('inmemory://model/1'));
}

function pingFails() {
	const original = globalThis.fetch;
	vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
		if (String(input) === `http://127.0.0.1:${PORT}/`) {
			throw new TypeError('Failed to fetch');
		}

		return original(input, init);
	});
}

async function closeBeforeReply(code: number) {
	page();
	session = new Session(editorElement(), PORT);
	const started = session.start();
	await waitFor(() => FakeWebSocket.instances.length === 1);
	FakeWebSocket.instances[0].open();
	await started;
	FakeWebSocket.instances[0].onclose?.({code, reason: ''});
}

describe('diagnose', () => {
	it('session: close 4003 before first reply shows origin-rejected with origin', async () => {
		await closeBeforeReply(4003);
		expect(toastText()).toContain(`VS Code refused this page. Add ${window.location.origin} to axelorBridge.allowedOrigins.`);
	});

	it('session: close 1006 before first reply shows vscode-not-running', async () => {
		await closeBeforeReply(1006);
		expect(toastText()).toContain(`VS Code isn't reachable on port ${PORT}.`);
		expect(diagnose(new SocketClosedError(1000, ''), 'socket', ctx).code).toBe('vscode-not-running');
	});

	it('vscode-not-running: ping network error', () => {
		expect(diagnose(new TypeError('Failed to fetch'), 'ping', ctx)).toEqual({
			code: 'vscode-not-running',
			message: `VS Code isn't reachable on port ${PORT}. Is VS Code open with the Axelor Bridge extension?`,
		});
	});

	it('not-axelor-bridge: ping reply without Axelor: true', async () => {
		page();
		const original = globalThis.fetch;
		vi.stubGlobal('fetch', async (input: string, init?: RequestInit) =>
			String(input) === `http://127.0.0.1:${PORT}/`
				? new Response(JSON.stringify({ProtocolVersion: 1, WebSocketPort: PORT}))
				: original(input, init));
		session = new Session(editorElement(), PORT);
		await session.start();
		expect(toastText()).toContain(`Something else answers on port ${PORT} (maybe the official GhostText extension). Disable it or change axelorBridge.serverPort. Then set localStorage['axelorBridge.port'] to the same port on this site.`);
		expect(diagnose(new NotBridgeError('x'), 'ping', ctx)).toEqual({
			code: 'not-axelor-bridge',
			message: `Something else answers on port ${PORT} (maybe the official GhostText extension). Disable it or change axelorBridge.serverPort. Then set localStorage['axelorBridge.port'] to the same port on this site.`,
		});
	});

	it('origin-rejected: socket closed before first reply', () => {
		expect(diagnose(new SocketClosedError(4003, 'origin'), 'socket', ctx)).toEqual({
			code: 'origin-rejected',
			message: 'VS Code refused this page. Add https://erp.example.com to axelorBridge.allowedOrigins.',
		});
	});

	it('local-network-blocked: ping fails and permission is denied', async () => {
		page();
		pingFails();
		vi.stubGlobal('navigator', {permissions: {query: async () => ({state: 'denied'})}});
		session = new Session(editorElement(), PORT);
		await session.start();
		expect(toastText()).toContain('The browser blocked access to VS Code. Allow local network access for this site.');
	});

	it('monaco-missing: no editor API', async () => {
		expect(diagnose(new Error('x'), 'monaco', ctx).code).toBe('monaco-missing');
		expect(diagnose(new Error('x'), 'monaco', ctx).message).toBe('No code editor API found on this page.');
		page();
		delete (window as unknown as {monaco?: unknown}).monaco;
		session = new Session(editorElement(), PORT);
		await session.start();
		expect(toastText()).toContain('No code editor API found on this page.');
	});

	it('unsupported permission query is ignored (still vscode-not-running)', async () => {
		page();
		pingFails();
		vi.stubGlobal('navigator', {permissions: {query: async () => {
			throw new TypeError('unsupported');
		}}});
		session = new Session(editorElement(), PORT);
		await session.start();
		expect(toastText()).toContain(`VS Code isn't reachable on port ${PORT}.`);
	});
});
