// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {textRevision} from '../../shared/rules.js';
import {Session} from '../src/session.js';
import {
	dialogFrom, DISCARD_DIALOG_EN, DISCARD_DIALOG_FR, editorElement, editorFixture, FakeWebSocket, flush, form857, installFetch, installMonaco,
	toolbarFixture, waitFor,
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

describe('Session on AOS 8.5.7 (no data-testid)', () => {
	function setup857(fields: Partial<FakeRecord> = {}) {
		window.location.hash = '#/ds/action-meta-actions/edit/2495';
		record = {id: 2495, version: 0, name: 'my-action', xml: LONG_TEXT, ...fields};
		const fetchMock = installFetch(PORT, record);
		monaco = installMonaco();
		model = monaco.add('inmemory://model/1', LONG_TEXT);
		document.body.append(form857('inmemory://model/1'));
		vi.stubGlobal('WebSocket', FakeWebSocket);
		return fetchMock;
	}

	it('finds the field by its text and connects', async () => {
		setup857();
		const socket = await connect();
		expect(session!.field).toBe('xml');
		expect(socket.messages()[0].axelor.field).toBe('xml');
	});

	it('refuses when no field holds the editor text', async () => {
		const fetchMock = setup857({xml: 'saved before the edit'});
		session = new Session(editorElement(), PORT);
		await session.start();
		expect(toastText()).toContain('Champ introuvable');
		expect(FakeWebSocket.instances).toHaveLength(0);
		expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('http://127.0.0.1'))).toBe(false);
	});

	it('refuses when several fields hold the editor text', async () => {
		setup857({name: LONG_TEXT});
		session = new Session(editorElement(), PORT);
		await session.start();
		expect(toastText()).toContain('Champ ambigu');
		expect(toastText()).toContain('name, xml');
		expect(FakeWebSocket.instances).toHaveLength(0);
	});
});

describe('Session', () => {
	it('keeps the history path but sends the XML container as syntax', async () => {
		setup();
		record.xml = '<action-script><script language="js"><![CDATA[const x = 1]]></script></action-script>';
		model.setValue(record.xml);
		const [first] = (await connect()).messages();
		expect(first.axelor).toMatchObject({language: 'javascript'});
		expect(first.syntax).toBe('xml');
	});
	it('answers on the connected socket without applying edits', async () => {
		setup();
		const socket = await connect();
		expect(socket.messages()[0].assistance).toBe(true);
		socket.receive({type: 'assist', id: 1, op: 'complete', revision: textRevision(LONG_TEXT), line: 1, column: 1});
		await waitFor(() => typed(socket, 'assisted').length === 1);
		expect(typed(socket, 'assisted')[0].id).toBe(1);
		expect(model.getValue()).toBe(LONG_TEXT);
	});
	it('first message has axelor meta', async () => {
		setup();
		const socket = await connect();
		expect(socket.url).toBe(`ws://127.0.0.1:${PORT}`);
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
		await flush();
		expect(model.getValue()).toBe(`${LONG_TEXT}<!-- vscode -->`);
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
		await flush();
		expect(model.getValue()).toBe(LONG_TEXT);
		expect(warn).toHaveBeenCalled();
	});

	it('confirm declined keeps text and replies', async () => {
		setup();
		const confirm = vi.fn(() => false);
		vi.stubGlobal('confirm', confirm);
		const socket = await connect();
		socket.receive({text: 'short', selections: []});
		await flush();
		expect(confirm).toHaveBeenCalledOnce();
		expect(model.getValue()).toBe(LONG_TEXT);
		expect(typed(socket, 'confirmDeclined')).toEqual([{type: 'confirmDeclined'}]);
	});

	it('confirm accepted applies the shorter text', async () => {
		setup();
		vi.stubGlobal('confirm', vi.fn(() => true));
		const socket = await connect();
		socket.receive({text: 'short', selections: []});
		await flush();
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
		await flush();
		expect(swapped.getValue()).toBe(`${LONG_TEXT}<!-- from vscode -->`);
	});

	it('read-only editor shows diagnostic', async () => {
		setup({readonly: true, toolbar: ['new', 'back', 'more']});
		const socket = await connect();
		socket.receive({text: `${LONG_TEXT}<!-- vscode -->`, selections: []});
		await waitFor(() => toastText() !== '');
		expect(toastText()).toMatch(/lecture seule/i);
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

	it('reloadAndApply clicks the button inside a wrapper item:refresh (wide toolbar)', async () => {
		setup();
		record.version = 7;
		record.xml = `${LONG_TEXT}<!-- server -->`;
		const wrapper = document.createElement('div');
		wrapper.dataset.testid = 'item:refresh';
		wrapper.setAttribute('role', 'group');
		const inner = document.createElement('button');
		inner.dataset.testid = 'button';
		inner.addEventListener('click', () => {
			model.setValue(record.xml);
		});
		wrapper.append(inner);
		document.body.append(wrapper);
		const socket = await connect();
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}<!-- mine -->`});
		await waitFor(() => typed(socket, 'reloaded').length === 1);
		expect(model.getValue()).toBe(`${LONG_TEXT}<!-- mine -->`);
	});

	it('reloadAndApply clicks Refresh of its own form, not of another open tab', async () => {
		setup();
		record.version = 7;
		record.xml = `${LONG_TEXT}<!-- server -->`;
		const other = document.createElement('section');
		const decoy = document.createElement('button');
		decoy.dataset.testid = 'item:refresh';
		const decoyClicked = vi.fn();
		decoy.addEventListener('click', decoyClicked);
		other.append(decoy);
		const own = document.createElement('div');
		const refresh = document.createElement('button');
		refresh.dataset.testid = 'item:refresh';
		refresh.addEventListener('click', () => {
			model.setValue(record.xml);
		});
		own.append(refresh);
		const editor = document.querySelector('.monaco-editor[data-uri]')!;
		editor.before(own);
		own.append(editor);
		document.body.prepend(other);
		const socket = await connect();
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}<!-- mine -->`});
		await waitFor(() => typed(socket, 'reloaded').length === 1);
		expect(decoyClicked).not.toHaveBeenCalled();
		expect(model.getValue()).toBe(`${LONG_TEXT}<!-- mine -->`);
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

	// ---- Final review fixes ------------------------------------------------------------------

	/** Opening the "more" menu renders a Refresh item; clicking it runs `onRefresh`. */
	function onRefresh(onClick: () => void) {
		document.body.addEventListener('click', (event) => {
			const item = (event.target as HTMLElement).closest('[data-testid^="item:"]');
			if (item?.getAttribute('data-testid') === 'item:more' && !document.querySelector('[data-testid="item:refresh"]')) {
				const refresh = document.createElement('button');
				refresh.setAttribute('role', 'menuitem');
				refresh.dataset.testid = 'item:refresh';
				refresh.addEventListener('click', onClick);
				document.body.append(refresh);
			}
		});
	}

	function showDialog(text: string, onConfirm: () => void) {
		const dialog = document.createElement('div');
		dialog.setAttribute('role', 'dialog');
		dialog.dataset.testid = 'dialog:1';
		dialog.innerHTML = `<div data-testid="body">${text}</div>
			<div data-testid="footer"><button data-testid="btn-cancel">Annuler</button><button data-testid="btn-confirm">Ok</button></div>`;
		dialog.querySelector('[data-testid="btn-confirm"]')!.addEventListener('click', () => {
			dialog.remove();
			onConfirm();
		});
		document.body.append(dialog);
		return dialog;
	}

	const setReloadTimeout = (ms: number) => {
		(session as unknown as {reloadTimeout: number}).reloadTimeout = ms;
	};

	it('reloadAndApply confirms the "changes will be lost" dialog', async () => {
		setup();
		record.version = 7;
		record.xml = `${LONG_TEXT}<!-- server -->`;
		onRefresh(() => {
			showDialog('Les modifications en cours seront perdues. Voulez-vous vraiment continuer ?', () => {
				model.setValue(record.xml);
			});
		});
		const socket = await connect();
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}<!-- mine -->`});
		await waitFor(() => typed(socket, 'reloaded').length === 1);
		expect(model.getValue()).toBe(`${LONG_TEXT}<!-- mine -->`);
	});

	it('reloadAndApply never clicks an unrelated confirm dialog', async () => {
		setup();
		record.version = 7;
		record.xml = `${LONG_TEXT}<!-- server -->`;
		const confirmed = vi.fn();
		onRefresh(() => {
			showDialog('Voulez-vous vraiment supprimer cet enregistrement ?', confirmed);
		});
		const socket = await connect();
		setReloadTimeout(300);
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}<!-- mine -->`});
		await waitFor(() => toastText() !== '');
		await new Promise((resolve) => {
			setTimeout(resolve, 100);
		});
		expect(confirmed).not.toHaveBeenCalled();
		expect(document.querySelector('[role="dialog"]')).not.toBeNull();
		expect(typed(socket, 'reloaded')).toEqual([]);
		expect(model.getValue()).toBe(LONG_TEXT);
	});

	it('reloadAndApply stops (no version raise, no text) when Axelor does not reload in time', async () => {
		setup();
		onRefresh(() => undefined);
		const socket = await connect();
		record.version = 7;
		record.xml = `${LONG_TEXT}<!-- server -->`;
		setReloadTimeout(200);
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}<!-- mine -->`});
		await waitFor(() => toastText() !== '');
		expect(typed(socket, 'reloaded')).toEqual([]);
		expect(model.getValue()).toBe(LONG_TEXT);
		model.userEdit(`${LONG_TEXT}<!-- typed -->`);
		await waitFor(() => socket.messages().some((message) => message.text === `${LONG_TEXT}<!-- typed -->`));
		expect(socket.messages().at(-1).axelor.version).toBe(4);
	});

	// ---- Reload & apply on a dirty form (user report, MetaAction/6552) ------------------------

	/**
	 * Refresh on a dirty form as AOS 9.1.15 does it (bundle + live capture): `confirmDirty` shows the
	 * real dialog; Ok resolves it through `setTimeout(…, 100)`, then Axelor fetches the record and
	 * edits the Monaco model. `reloadDelay` stands for that chain, which background-window timer
	 * throttling stretches to seconds. `okWorks: false` leaves the dialog open.
	 */
	function axelorRefreshOnDirtyForm(serverText: () => string, options: {html?: string; showDelay?: number; reloadDelay?: number; okWorks?: boolean; dirty?: boolean} = {}) {
		onRefresh(() => {
			const {html = DISCARD_DIALOG_FR, showDelay = 0, reloadDelay = 100, okWorks = true, dirty = true} = options;
			if (!dirty) {
				// A clean form reloads without asking.
				setTimeout(() => {
					model.userEdit(serverText());
				}, reloadDelay);
				return;
			}

			setTimeout(() => {
				const dialog = dialogFrom(html);
				dialog.querySelector('[data-testid="btn-confirm"]')!.addEventListener('click', () => {
					if (!okWorks || !dialog.isConnected) {
						return;
					}

					setTimeout(() => {
						dialog.remove();
					}, 50);
					setTimeout(() => {
						model.userEdit(serverText());
					}, reloadDelay);
				});
				document.body.append(dialog);
			}, showDelay);
		});
	}

	let visibility: DocumentVisibilityState = 'visible';
	const setVisibility = (state: DocumentVisibilityState) => {
		visibility = state;
		Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => visibility});
	};

	afterEach(() => {
		delete (document as {visibilityState?: unknown}).visibilityState;
	});

	it('reloadAndApply on a dirty form in a background window waits for the throttled reload, then applies', async () => {
		// The user's sequence: VS Code typing made the form dirty, another user saved a newer version, then
		// "Recharger et appliquer" was clicked in VS Code while the Axelor window was hidden behind it.
		setup();
		model.setValue(`${LONG_TEXT}<!-- typed in VS Code -->`);
		record.version = 8;
		record.xml = `${LONG_TEXT} <!-- their space -->`;
		axelorRefreshOnDirtyForm(() => record.xml, {reloadDelay: 600});
		const socket = await connect();
		setReloadTimeout(200);
		setVisibility('hidden');
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}<!-- typed in VS Code -->`});
		await waitFor(() => typed(socket, 'reloaded').length === 1 || toastText() !== '', 4000);
		expect(toastText()).toBe('');
		expect(model.getValue()).toBe(`${LONG_TEXT}<!-- typed in VS Code -->`);
		expect(typed(socket, 'reloaded')[0]).toEqual({type: 'reloaded', version: 8, text: `${LONG_TEXT}<!-- typed in VS Code -->`});
		expect(document.querySelector('[role="dialog"]')).toBeNull();
	});

	it('reloadAndApply on a dirty form restarts its wait once the "changes will be lost" dialog is confirmed', async () => {
		setup();
		model.setValue(`${LONG_TEXT}<!-- typed in VS Code -->`);
		record.version = 8;
		record.xml = `${LONG_TEXT} <!-- their space -->`;
		axelorRefreshOnDirtyForm(() => record.xml, {html: DISCARD_DIALOG_EN, showDelay: 200, reloadDelay: 200});
		const socket = await connect();
		setReloadTimeout(300);
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}<!-- mine -->`});
		await waitFor(() => typed(socket, 'reloaded').length === 1 || toastText() !== '', 4000);
		expect(toastText()).toBe('');
		expect(model.getValue()).toBe(`${LONG_TEXT}<!-- mine -->`);
		expect(typed(socket, 'reloaded')[0].version).toBe(8);
	});

	it('reloadAndApply names the "changes will be lost" dialog when Axelor leaves it open', async () => {
		setup();
		model.setValue(`${LONG_TEXT}<!-- typed in VS Code -->`);
		record.version = 8;
		record.xml = `${LONG_TEXT} <!-- their space -->`;
		axelorRefreshOnDirtyForm(() => record.xml, {okWorks: false});
		const socket = await connect();
		setReloadTimeout(200);
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}<!-- mine -->`});
		await waitFor(() => toastText() !== '', 4000);
		expect(toastText()).toContain('Les modifications en cours seront perdues');
		expect(toastText()).toContain('est restée ouverte');
		expect(toastText()).not.toContain('n\'a pas fini de recharger');
		expect(typed(socket, 'reloaded')).toEqual([]);
		expect(model.getValue()).toBe(`${LONG_TEXT}<!-- typed in VS Code -->`);
	});

	// ---- Second user report: the toast, then no warning for the next save (debug 2) --------------

	/** The user's flow up to the first warning: VS Code typing made the form dirty, then another user saved v8. */
	async function dirtyFormWithRemoteSave() {
		setup();
		const socket = await connect();
		model.userEdit(`${LONG_TEXT}<!-- typed in VS Code -->`);
		record.version = 8;
		record.xml = `${LONG_TEXT} <!-- their space -->`;
		socket.receive({type: 'focus'});
		await waitFor(() => typed(socket, 'remoteVersion').length === 1);
		return socket;
	}

	const sleepMs = async (ms: number) => new Promise((resolve) => {
		setTimeout(resolve, ms);
	});

	it('reloadAndApply: another save while the hidden window reloads → VS Code is warned of the newer version', async () => {
		const socket = await dirtyFormWithRemoteSave();
		// Axelor's throttled reload lands after the other user saved again (v9): the form shows v9, not v8.
		const axelor = {reloadDelay: 600, dirty: true};
		axelorRefreshOnDirtyForm(() => record.xml, axelor);
		setReloadTimeout(300);
		setVisibility('hidden');
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}<!-- typed in VS Code -->`});
		await sleepMs(200);
		record.version = 9;
		record.xml = `${LONG_TEXT}  <!-- their second space -->`;
		await sleepMs(700);
		setVisibility('visible');
		await waitFor(() => typed(socket, 'remoteVersion').length === 2 || toastText() !== '', 4000);
		expect(toastText()).not.toContain('n\'a pas fini de recharger');
		expect(typed(socket, 'remoteVersion')[1]).toMatchObject({type: 'remoteVersion', version: 9, serverText: record.xml});
		expect(typed(socket, 'reloaded')).toEqual([]);
		// Never overwrite the newer save behind the user's back: the form keeps v9 until they choose again.
		expect(model.getValue()).toBe(record.xml);
		expect(socket.messages().some((message) => message.text === record.xml)).toBe(false);

		// Second "Recharger et appliquer" (form clean, v9): applied.
		Object.assign(axelor, {reloadDelay: 50, dirty: false});
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}<!-- typed in VS Code -->`});
		await waitFor(() => typed(socket, 'reloaded').length === 1, 4000);
		expect(typed(socket, 'reloaded')[0]).toEqual({type: 'reloaded', version: 9, text: `${LONG_TEXT}<!-- typed in VS Code -->`});
		await sleepMs(100);
		expect(model.getValue()).toBe(`${LONG_TEXT}<!-- typed in VS Code -->`);
	});

	it('after a timed-out reload, a later save by someone else still warns VS Code (no stuck state)', async () => {
		const socket = await dirtyFormWithRemoteSave();
		// Axelor reloads only after the bridge gave up (heavily throttled window).
		axelorRefreshOnDirtyForm(() => record.xml, {reloadDelay: 800});
		setReloadTimeout(200);
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}<!-- typed in VS Code -->`});
		await waitFor(() => toastText() !== '', 4000);
		expect(toastText()).toContain('[raison : délai]');
		await sleepMs(900);
		// The late reload is Axelor's text, not an edit to send to VS Code.
		expect(model.getValue()).toBe(`${LONG_TEXT} <!-- their space -->`);
		expect(socket.messages().some((message) => message.text === `${LONG_TEXT} <!-- their space -->`)).toBe(false);

		// The other user saves again: the form text equals the server text only because Axelor reloaded it,
		// so this is a remote version (VS Code warns), not a save made in this form.
		record.version = 9;
		record.xml = `${LONG_TEXT} <!-- their space -->`;
		socket.receive({type: 'focus'});
		await waitFor(() => typed(socket, 'remoteVersion').length === 2 || typed(socket, 'saveResult').length > 0);
		expect(typed(socket, 'saveResult')).toEqual([]);
		expect(typed(socket, 'remoteVersion')[1]).toMatchObject({version: 9});

		record.version = 10;
		record.xml = `${LONG_TEXT}   <!-- third -->`;
		socket.receive({type: 'focus'});
		await waitFor(() => typed(socket, 'remoteVersion').length === 3);
		expect(typed(socket, 'remoteVersion')[2]).toMatchObject({version: 10});
	});

	it('reloadAndApply failure toasts carry a reason code', async () => {
		setup();
		onRefresh(() => undefined);
		const socket = await connect();
		record.version = 7;
		record.xml = `${LONG_TEXT}<!-- server -->`;
		setReloadTimeout(200);
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}<!-- mine -->`});
		await waitFor(() => toastText() !== '');
		expect(toastText()).toContain('[raison : délai]');
	});

	it('reloadAndApply logs its steps with the bridge prefix', async () => {
		const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
		setup();
		onRefresh(() => undefined);
		const socket = await connect();
		record.version = 7;
		record.xml = `${LONG_TEXT}<!-- server -->`;
		setReloadTimeout(200);
		socket.receive({type: 'reloadAndApply', text: `${LONG_TEXT}<!-- mine -->`});
		await waitFor(() => toastText() !== '');
		const lines = info.mock.calls.filter((call) => call[0] === '[Axelor ↔ VS Code]').map((call) => call.slice(1).join(' '));
		expect(lines.some((line) => line.startsWith('reloadAndApply received'))).toBe(true);
		expect(lines.some((line) => line.startsWith('refresh clicked'))).toBe(true);
		expect(lines.some((line) => line.startsWith('give up: délai'))).toBe(true);
		expect(lines.join('\n')).not.toContain('<!-- mine -->');
	});

	it('reloadAndApply asks before applying a text that removes more than half of the code', async () => {
		setup();
		record.version = 7;
		record.xml = `${LONG_TEXT}<!-- server -->`;
		const confirm = vi.fn(() => false);
		vi.stubGlobal('confirm', confirm);
		onRefresh(() => {
			model.setValue(record.xml);
		});
		const socket = await connect();
		socket.receive({type: 'reloadAndApply', text: 'short'});
		await waitFor(() => typed(socket, 'confirmDeclined').length === 1);
		expect(confirm).toHaveBeenCalledOnce();
		expect(model.getValue()).toBe(record.xml);
		expect(typed(socket, 'reloaded')).toEqual([{type: 'reloaded', version: 7, text: record.xml}]);
	});

	it('a re-render while switching to edit mode applies the text once (no setValue(undefined))', async () => {
		setup({readonly: true, toolbar: ['new', 'edit', 'back', 'more']});
		let swapped: FakeModel | undefined;
		document.querySelector('[data-testid="item:edit"] button')!.addEventListener('click', () => {
			// Axelor re-renders the field in edit mode: new editor element and model.
			document.querySelector('[data-testid="field:xml"]')!.remove();
			swapped = monaco.add('inmemory://model/2', LONG_TEXT);
			document.body.append(editorFixture('inmemory://model/2'));
		});
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const socket = await connect();
		socket.receive({text: `${LONG_TEXT}<!-- vscode -->`, selections: []});
		await waitFor(() => swapped?.getValue() === `${LONG_TEXT}<!-- vscode -->`);
		await new Promise((resolve) => {
			setTimeout(resolve, 200);
		});
		expect(swapped!.getValue()).toBe(`${LONG_TEXT}<!-- vscode -->`);
		expect(error).not.toHaveBeenCalled();
	});

	it('save never overtakes a text still waiting for edit mode', async () => {
		setup({readonly: true, toolbar: ['new', 'edit', 'save', 'back', 'more']});
		document.querySelector('[data-testid="item:edit"] button')!.addEventListener('click', () => {
			setTimeout(() => {
				document.querySelector('[data-mode-id]')!.classList.remove('_readonly_mpwjn_22');
			}, 100);
		});
		let savedText: string | undefined;
		document.querySelector('[data-testid="item:save"] button')!.addEventListener('click', () => {
			savedText = model.getValue();
			record.version = 5;
			record.xml = model.getValue();
		});
		const socket = await connect();
		socket.receive({text: `${LONG_TEXT}<!-- vscode -->`, selections: []});
		socket.receive({type: 'save'});
		await waitFor(() => typed(socket, 'saveResult').length === 1);
		expect(savedText).toBe(`${LONG_TEXT}<!-- vscode -->`);
		expect(typed(socket, 'saveResult')[0]).toMatchObject({ok: true, version: 5});
	});

	it('a save made in the Axelor form is reported as a save (line endings ignored), not a remote version', async () => {
		setup();
		const socket = await connect();
		model.userEdit(`${LONG_TEXT}\r\n<!-- typed -->\r\n`);
		record.version = 5;
		record.xml = `${LONG_TEXT}\n<!-- typed -->\n`;
		socket.receive({type: 'focus'});
		await waitFor(() => typed(socket, 'saveResult').length === 1);
		expect(typed(socket, 'saveResult')[0]).toEqual({type: 'saveResult', ok: true, version: 5, serverText: record.xml});
		expect(typed(socket, 'remoteVersion')).toEqual([]);
	});

	it('save recognises its own text when Monaco holds other line endings', async () => {
		setup();
		const socket = await connect();
		model.userEdit(`${LONG_TEXT}\r\n<!-- crlf -->\r\n`);
		document.querySelector('[data-testid="item:save"] button')!.addEventListener('click', () => {
			record.version = 5;
			record.xml = `${LONG_TEXT}\n<!-- crlf -->\n`;
		});
		socket.receive({type: 'save'});
		await waitFor(() => typed(socket, 'saveResult').length === 1);
		expect(typed(socket, 'saveResult')[0]).toMatchObject({ok: true, version: 5});
	});
});
