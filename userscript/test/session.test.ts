// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {Session} from '../src/session.js';
import {
	editorElement, editorFixture, FakeWebSocket, flush, installFetch, installMonaco, toolbarFixture, waitFor,
	type FakeModel, type FakeRecord,
} from './fakes.js';

/** Never the real default port (4001): a running VS Code must not interfere with tests. */
const PORT = 47_999;
const LONG_TEXT = `<action-record name="x">${'a'.repeat(100)}</action-record>`;

let record: FakeRecord;
let monaco: ReturnType<typeof installMonaco>;
let model: FakeModel;
let session: Session | undefined;

function setup({readonly = false, toolbar = ['new', 'save', 'back', 'more']} = {}) {
	window.location.hash = '#/ds/action-meta-actions/edit/6552';
	record = {id: 6552, version: 4, name: 'my-action', xml: LONG_TEXT};
	installFetch(PORT, record);
	monaco = installMonaco();
	model = monaco.add('inmemory://model/1', LONG_TEXT);
	document.body.append(toolbarFixture(toolbar), editorFixture('inmemory://model/1', {readonly}));
	vi.stubGlobal('WebSocket', FakeWebSocket);
}

async function connect() {
	session = new Session(editorElement(), PORT);
	const started = session.start();
	await waitFor(() => FakeWebSocket.instances.length === 1);
	const socket = FakeWebSocket.instances[0];
	socket.open();
	await started;
	socket.receive({type: 'config', saveToAxelor: false, pollSeconds: 30});
	return socket;
}

const typed = (socket: FakeWebSocket, type: string) => socket.messages().filter((message) => message.type === type);
const toastText = () => [...document.querySelectorAll('[data-axelor-bridge="toast"]')].map((toast) => toast.textContent).join('\n');

beforeEach(() => {
	FakeWebSocket.instances = [];
});

afterEach(() => {
	session?.stop();
	session = undefined;
	// A fresh <body>: tests add click listeners to it, which must not leak into the next test.
	document.body.replaceWith(document.createElement('body'));
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('Session', () => {
	it('first message has axelor meta', async () => {
		setup();
		const socket = await connect();
		expect(socket.url).toBe(`ws://localhost:${PORT}`);
		const [first] = socket.messages();
		expect(first.text).toBe(LONG_TEXT);
		expect(first.selections).toEqual([]);
		expect(first.syntax).toBe('xml');
		expect(first.axelor).toEqual({
			origin: window.location.origin,
			model: 'com.axelor.meta.db.MetaAction',
			id: 6552,
			field: 'xml',
			version: 4,
			language: 'xml',
			recordName: 'my-action',
		});
	});

	it('uses the record id when the record has no name', async () => {
		setup();
		delete record.name;
		const socket = await connect();
		expect(socket.messages()[0].axelor.recordName).toBe('6552');
	});

	it('sends local edits but not its own flushes', async () => {
		setup();
		const socket = await connect();
		model.userEdit(`${LONG_TEXT}<!-- 1 -->`);
		model.userEdit(`${LONG_TEXT}<!-- 2 -->`);
		await waitFor(() => socket.sent.length === 2);
		expect(socket.messages()[1].text).toBe(`${LONG_TEXT}<!-- 2 -->`);

		socket.receive({text: `${LONG_TEXT}<!-- vscode -->`, selections: []});
		expect(model.getValue()).toBe(`${LONG_TEXT}<!-- vscode -->`);
		await flush();
		await new Promise((resolve) => {
			setTimeout(resolve, 80);
		});
		expect(socket.sent).toHaveLength(2);
	});

	it('blocks empty incoming text', async () => {
		setup();
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const socket = await connect();
		socket.receive({text: '   ', selections: []});
		expect(model.getValue()).toBe(LONG_TEXT);
		expect(warn).toHaveBeenCalled();
	});

	it('confirm declined keeps text and replies', async () => {
		setup();
		const confirm = vi.fn(() => false);
		vi.stubGlobal('confirm', confirm);
		const socket = await connect();
		socket.receive({text: 'short', selections: []});
		expect(confirm).toHaveBeenCalledOnce();
		expect(model.getValue()).toBe(LONG_TEXT);
		expect(typed(socket, 'confirmDeclined')).toEqual([{type: 'confirmDeclined'}]);
	});

	it('confirm accepted applies the shorter text', async () => {
		setup();
		vi.stubGlobal('confirm', vi.fn(() => true));
		const socket = await connect();
		socket.receive({text: 'short', selections: []});
		expect(model.getValue()).toBe('short');
		expect(typed(socket, 'confirmDeclined')).toEqual([]);
	});

	it('reattaches after model swap', async () => {
		setup();
		const socket = await connect();
		// Axelor re-renders the field: the editor element and its model are replaced.
		document.querySelector('[data-testid="field:xml"]')!.remove();
		const swapped = monaco.add('inmemory://model/2', LONG_TEXT);
		document.body.append(editorFixture('inmemory://model/2'));
		await waitFor(() => swapped.listenerCount === 1);
		expect(model.listenerCount).toBe(0);

		swapped.userEdit(`${LONG_TEXT}<!-- after swap -->`);
		await waitFor(() => socket.sent.length === 2);
		expect(FakeWebSocket.instances).toHaveLength(1);
		expect(socket.messages()[1].text).toBe(`${LONG_TEXT}<!-- after swap -->`);
		expect(socket.messages()[1].axelor.field).toBe('xml');

		socket.receive({text: `${LONG_TEXT}<!-- from vscode -->`, selections: []});
		expect(swapped.getValue()).toBe(`${LONG_TEXT}<!-- from vscode -->`);
	});

	it('read-only editor shows diagnostic', async () => {
		setup({readonly: true, toolbar: ['new', 'back', 'more']});
		const socket = await connect();
		socket.receive({text: `${LONG_TEXT}<!-- vscode -->`, selections: []});
		await waitFor(() => toastText() !== '');
		expect(toastText()).toMatch(/read-only/i);
		expect(model.getValue()).toBe(LONG_TEXT);
	});

	it('switches a read-only form to edit mode before applying', async () => {
		setup({readonly: true, toolbar: ['new', 'edit', 'back', 'more']});
		document.querySelector('[data-testid="item:edit"] button')!.addEventListener('click', () => {
			document.querySelector('[data-mode-id]')!.classList.remove('_readonly_mpwjn_22');
		});
		const socket = await connect();
		socket.receive({text: `${LONG_TEXT}<!-- vscode -->`, selections: []});
		await waitFor(() => model.getValue() === `${LONG_TEXT}<!-- vscode -->`);
		expect(toastText()).toBe('');
	});

	it('remote version triggers message', async () => {
		setup();
		const socket = await connect();
		record.version = 5;
		record.xml = `${LONG_TEXT}<!-- remote -->`;
		socket.receive({type: 'focus'});
		await waitFor(() => typed(socket, 'remoteVersion').length === 1);
		expect(typed(socket, 'remoteVersion')[0]).toEqual({
			type: 'remoteVersion',
			version: 5,
			updatedBy: 'Admin',
			updatedOn: '2026-12-19T10:00:00Z',
			serverText: `${LONG_TEXT}<!-- remote -->`,
		});

		// Same version again: nothing new.
		socket.receive({type: 'focus'});
		await flush(10);
		expect(typed(socket, 'remoteVersion')).toHaveLength(1);
	});

	it('save reports the new version', async () => {
		setup();
		document.querySelector('[data-testid="item:save"] button')!.addEventListener('click', () => {
			record.version = 5;
		});
		const socket = await connect();
		socket.receive({type: 'save'});
		await waitFor(() => typed(socket, 'saveResult').length === 1);
		expect(typed(socket, 'saveResult')[0]).toMatchObject({type: 'saveResult', ok: true, version: 5});
	});

	it('save reports a conflict with the server text', async () => {
		setup();
		document.querySelector('[data-testid="item:save"] button')!.addEventListener('click', () => {
			record.version = 6;
			record.xml = `${LONG_TEXT}<!-- theirs -->`;
			const dialog = document.createElement('div');
			dialog.setAttribute('role', 'dialog');
			dialog.dataset.testid = 'dialog:0';
			dialog.innerHTML = `<div data-testid="header"><h1>Modification concurrente détectée</h1></div>
				<div data-testid="footer"><button data-testid="btn-cancel">Annuler</button><button data-testid="btn-confirm">Ok</button></div>`;
			dialog.querySelector('[data-testid="btn-cancel"]')!.addEventListener('click', () => {
				dialog.remove();
			});
			document.body.append(dialog);
		});
		const socket = await connect();
		socket.receive({type: 'save'});
		await waitFor(() => typed(socket, 'saveResult').length === 1);
		expect(typed(socket, 'saveResult')[0]).toMatchObject({
			type: 'saveResult',
			ok: false,
			error: 'conflict',
			serverText: `${LONG_TEXT}<!-- theirs -->`,
		});
		expect(document.querySelector('[role="dialog"]')).toBeNull();
	});

	it('save with a late conflict dialog reports a conflict, not ok', async () => {
		setup();
		document.querySelector('[data-testid="item:save"] button')!.addEventListener('click', () => {
			// Someone else's save is already readable before Axelor shows its conflict dialog.
			record.version = 6;
			record.xml = `${LONG_TEXT}<!-- theirs -->`;
			setTimeout(() => {
				const dialog = document.createElement('div');
				dialog.setAttribute('role', 'dialog');
				dialog.dataset.testid = 'dialog:0';
				dialog.innerHTML = `<h1>Modification concurrente détectée</h1>
					<div data-testid="footer"><button data-testid="btn-cancel">Annuler</button></div>`;
				dialog.querySelector('[data-testid="btn-cancel"]')!.addEventListener('click', () => {
					dialog.remove();
				});
				document.body.append(dialog);
			}, 450);
		});
		const socket = await connect();
		socket.receive({type: 'save'});
		await waitFor(() => typed(socket, 'saveResult').length === 1);
		expect(typed(socket, 'saveResult')[0]).toMatchObject({
			type: 'saveResult',
			ok: false,
			error: 'conflict',
			serverText: `${LONG_TEXT}<!-- theirs -->`,
		});
	});

	it('reloadAndApply refreshes, applies the text and replies', async () => {
		setup();
		record.version = 7;
		record.xml = `${LONG_TEXT}<!-- server -->`;
		document.body.addEventListener('click', (event) => {
			const item = (event.target as HTMLElement).closest('[data-testid^="item:"]');
			if (item?.getAttribute('data-testid') === 'item:more') {
				const refresh = document.createElement('button');
				refresh.setAttribute('role', 'menuitem');
				refresh.dataset.testid = 'item:refresh';
				refresh.addEventListener('click', () => {
					model.setValue(record.xml);
				});
				document.body.append(refresh);
			}
		});
		const socket = await connect();
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}<!-- mine -->`});
		await waitFor(() => typed(socket, 'reloaded').length === 1);
		expect(model.getValue()).toBe(`${LONG_TEXT}<!-- mine -->`);
		expect(typed(socket, 'reloaded')[0]).toEqual({type: 'reloaded', version: 7, text: `${LONG_TEXT}<!-- mine -->`});
	});

	it('reloadAndApply does not wait out the timeout when Monaco converts the line endings', async () => {
		// Seen on AOS 9.1.15: a CRLF model stays CRLF when Axelor reloads an LF server text into it.
		setup();
		record.version = 7;
		record.xml = `${LONG_TEXT}\n<!-- server -->\n`;
		document.body.addEventListener('click', (event) => {
			const item = (event.target as HTMLElement).closest('[data-testid^="item:"]');
			if (item?.getAttribute('data-testid') === 'item:more') {
				const refresh = document.createElement('button');
				refresh.setAttribute('role', 'menuitem');
				refresh.dataset.testid = 'item:refresh';
				refresh.addEventListener('click', () => {
					model.userEdit(record.xml.replaceAll('\n', '\r\n'));
				});
				document.body.append(refresh);
			}
		});
		const socket = await connect();
		const started = Date.now();
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}\r\n<!-- mine -->\r\n`});
		await waitFor(() => typed(socket, 'reloaded').length === 1, 4000);
		expect(Date.now() - started).toBeLessThan(2000);
		expect(model.getValue()).toBe(`${LONG_TEXT}\r\n<!-- mine -->\r\n`);
	});

	it('reloadAndApply never sends the reloaded server text to VS Code (AOS refresh is not a flush)', async () => {
		// Seen on AOS 9.1.15: Refresh updates the Monaco model with an edit (isFlush false), not setValue.
		setup();
		record.version = 7;
		record.xml = `${LONG_TEXT}<!-- server -->`;
		document.body.addEventListener('click', (event) => {
			const item = (event.target as HTMLElement).closest('[data-testid^="item:"]');
			if (item?.getAttribute('data-testid') === 'item:more') {
				const refresh = document.createElement('button');
				refresh.setAttribute('role', 'menuitem');
				refresh.dataset.testid = 'item:refresh';
				refresh.addEventListener('click', () => {
					model.userEdit(record.xml);
				});
				document.body.append(refresh);
			}
		});
		const socket = await connect();
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}<!-- mine -->`});
		await waitFor(() => typed(socket, 'reloaded').length === 1);
		await new Promise((resolve) => {
			setTimeout(resolve, 80);
		});
		const texts = socket.messages().filter((message) => !message.type).map((message) => message.text);
		expect(texts).not.toContain(`${LONG_TEXT}<!-- server -->`);
		expect(model.getValue()).toBe(`${LONG_TEXT}<!-- mine -->`);
	});
});
