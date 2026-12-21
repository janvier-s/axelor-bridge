// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {PORT_KEY, startBridge} from '../src/bridge.js';
import {editorFixture, FakeWebSocket, form857, installFetch, installMonaco, toolbarFixture, waitFor} from './fakes.js';

/** Never the real default port (4001). */
const PORT = 47_998;
const TEXT = `<action-record name="x">${'a'.repeat(100)}</action-record>`;

let stop: (() => void) | undefined;

const sleep = async (ms: number) => new Promise((resolve) => {
	setTimeout(resolve, ms);
});
const bridgeButtons = () => [...document.querySelectorAll<HTMLButtonElement>('[data-axelor-bridge="button"]')];

beforeEach(() => {
	FakeWebSocket.instances = [];
	window.location.hash = '#/ds/action-meta-actions/edit/6552';
	// Node's own (file-less) `localStorage` global can shadow jsdom's: use an in-memory one.
	const storage = new Map<string, string>([[PORT_KEY, String(PORT)]]);
	vi.stubGlobal('localStorage', {getItem: (key: string) => storage.get(key) ?? null});
	installFetch(PORT, {id: 6552, version: 4, name: 'my-action', xml: TEXT});
	vi.stubGlobal('WebSocket', FakeWebSocket);
});

afterEach(() => {
	stop?.();
	stop = undefined;
	document.body.innerHTML = '';
	vi.unstubAllGlobals();
});

describe('startBridge', () => {
	it('adds one button and stops mutating the page once settled', async () => {
		const monaco = installMonaco();
		monaco.add('inmemory://model/1', TEXT);
		document.body.append(toolbarFixture(['new', 'save']), editorFixture('inmemory://model/1'));
		stop = startBridge();
		expect(bridgeButtons()).toHaveLength(1);
		await sleep(300);

		let mutations = 0;
		const counter = new MutationObserver((records) => {
			mutations += records.length;
		});
		counter.observe(document.body, {childList: true, subtree: true, attributes: true, characterData: true});
		await sleep(800);
		counter.disconnect();
		expect(mutations).toBe(0);
		expect(bridgeButtons()).toHaveLength(1);
	});

	it('the existing button still works after the editor is replaced in its container', async () => {
		const monaco = installMonaco();
		monaco.add('inmemory://model/1', TEXT);
		document.body.append(toolbarFixture(['new', 'save']), editorFixture('inmemory://model/1'));
		stop = startBridge();
		const [button] = bridgeButtons();

		// Axelor re-renders the editor inside the same container: new element, new model.
		monaco.add('inmemory://model/2', TEXT);
		const old = document.querySelector('.monaco-editor[data-uri]')!;
		const replacement = old.cloneNode() as HTMLElement;
		replacement.dataset.uri = 'inmemory://model/2';
		old.replaceWith(replacement);
		await sleep(300);
		expect(bridgeButtons()).toEqual([button]);

		button.click();
		await waitFor(() => FakeWebSocket.instances.length === 1);
		const socket = FakeWebSocket.instances[0];
		socket.open();
		await waitFor(() => button.dataset.state === 'connected');
		expect(socket.messages()[0].axelor).toMatchObject({id: 6552, field: 'xml'});

		button.click();
		await waitFor(() => button.dataset.state === 'idle');
		expect(socket.readyState).toBe(FakeWebSocket.CLOSED);
	});

	it('adds the button on AOS 8.5.7 (no data-testid) and resolves the field on click', async () => {
		const monaco = installMonaco();
		monaco.add('inmemory://model/1', TEXT);
		document.body.append(form857('inmemory://model/1'));
		stop = startBridge();
		const [button] = bridgeButtons();
		expect(button).toBeDefined();

		button.click();
		await waitFor(() => FakeWebSocket.instances.length === 1);
		const socket = FakeWebSocket.instances[0];
		socket.open();
		await waitFor(() => button.dataset.state === 'connected');
		expect(socket.messages()[0].axelor).toMatchObject({id: 6552, field: 'xml'});
	});
});
