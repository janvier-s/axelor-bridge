import {vi} from 'vitest';

type ChangeListener = (event: {isFlush: boolean}) => void;

/** Minimal stand-in for a Monaco text model. */
export class FakeModel {
	private listeners = new Set<ChangeListener>();

	constructor(public uri: string, private value: string) {}

	getValue() {
		return this.value;
	}

	/** Programmatic replacement (Monaco reports it as a flush). */
	setValue(value: string) {
		this.value = value;
		this.emit(true);
	}

	/** Simulates the user typing in the browser editor. */
	userEdit(value: string) {
		this.value = value;
		this.emit(false);
	}

	onDidChangeContent(listener: ChangeListener) {
		this.listeners.add(listener);
		return {dispose: () => this.listeners.delete(listener)};
	}

	get listenerCount() {
		return this.listeners.size;
	}

	private emit(isFlush: boolean) {
		for (const listener of this.listeners) {
			listener({isFlush});
		}
	}
}

export function installMonaco() {
	const models = new Map<string, FakeModel>();
	const monaco = {
		editor: {
			getModel: (uri: unknown) => models.get(String(uri)) ?? null,
			getEditors: () => [],
		},
	};
	(window as any).monaco = monaco;
	return {
		models,
		add(uri: string, text: string) {
			const model = new FakeModel(uri, text);
			models.set(uri, model);
			return model;
		},
	};
}

/** Fake browser WebSocket driven by the test. */
export class FakeWebSocket {
	static readonly CONNECTING = 0;
	static readonly OPEN = 1;
	static readonly CLOSING = 2;
	static readonly CLOSED = 3;
	static instances: FakeWebSocket[] = [];

	readyState = FakeWebSocket.CONNECTING;
	sent: string[] = [];
	onopen: ((event: unknown) => void) | null = null;
	onmessage: ((event: {data: string}) => void) | null = null;
	onclose: ((event: {code: number; reason: string}) => void) | null = null;
	onerror: ((event: unknown) => void) | null = null;

	constructor(public url: string) {
		FakeWebSocket.instances.push(this);
	}

	send(data: string) {
		this.sent.push(data);
	}

	close() {
		if (this.readyState === FakeWebSocket.CLOSED) {
			return;
		}

		this.readyState = FakeWebSocket.CLOSED;
		this.onclose?.({code: 1000, reason: ''});
	}

	// Test helpers
	open() {
		this.readyState = FakeWebSocket.OPEN;
		this.onopen?.({});
	}

	receive(message: unknown) {
		this.onmessage?.({data: JSON.stringify(message)});
	}

	messages(): any[] {
		return this.sent.map((raw) => JSON.parse(raw));
	}
}

export type FakeRecord = {
	id: number;
	version: number;
	name?: string;
	xml: string;
	updatedBy?: {fullName: string};
	updatedOn?: string;
};

/** Routes `fetch` calls: extension ping, model lookup and record reads. */
export function installFetch(port: number, record: FakeRecord) {
	const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
		const url = String(input);
		const json = (body: unknown) => new Response(JSON.stringify(body), {status: 200, headers: {'Content-Type': 'application/json'}});
		if (url === `http://127.0.0.1:${port}/`) {
			return json({ProtocolVersion: 1, WebSocketPort: port, Axelor: true});
		}

		if (url.endsWith('/ws/action') && init?.method === 'POST') {
			return json({status: 0, data: [{view: {model: 'com.axelor.meta.db.MetaAction'}}]});
		}

		if (url.includes('/ws/rest/com.axelor.meta.db.MetaAction/')) {
			return json({
				status: 0,
				data: [{updatedBy: {fullName: 'Admin'}, updatedOn: '2026-12-19T10:00:00Z', ...record}],
			});
		}

		throw new TypeError(`unexpected fetch ${url}`);
	});
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
}

/** The DOM chain verified on AOS 9.1.15 around a code editor. */
export function editorFixture(uri: string, {field = 'xml', language = 'xml', readonly = false} = {}) {
	const wrapper = document.createElement('div');
	wrapper.className = '_container_1q1k6_1';
	wrapper.dataset.testid = `field:${field}`;
	wrapper.innerHTML = `
		<div class="_content_1q1k6_24"><div><section>
			<div class="_container_mpwjn_1${readonly ? ' _readonly_mpwjn_22' : ''}" data-keybinding-context="1" data-mode-id="${language}">
				<div class="monaco-editor no-user-select mac vs-dark" role="code" data-uri="${uri}"></div>
			</div>
		</section></div></div>`;
	return wrapper;
}

export function editorElement(root: ParentNode = document): HTMLElement {
	return root.querySelector('.monaco-editor[data-uri]')!;
}

/** Toolbar as rendered by AOS 9.1.15 (`item:<name>` wrapper around a `data-testid="button"`). */
export function toolbarFixture(items: string[]) {
	const bar = document.createElement('div');
	bar.className = 'toolbar';
	for (const name of items) {
		const wrapper = document.createElement('div');
		wrapper.dataset.testid = `item:${name}`;
		const button = document.createElement('button');
		button.dataset.testid = 'button';
		button.type = 'button';
		button.innerHTML = `<span><span class="material-symbols-outlined">${name}</span></span>`;
		wrapper.append(button);
		bar.append(wrapper);
	}

	return bar;
}

export async function flush(times = 5) {
	for (let i = 0; i < times; i++) {
		// eslint-disable-next-line no-await-in-loop
		await new Promise((resolve) => {
			setTimeout(resolve, 0);
		});
	}
}

export async function waitFor(check: () => boolean, timeout = 2000) {
	const start = Date.now();
	while (!check()) {
		if (Date.now() - start > timeout) {
			throw new Error('waitFor timed out');
		}

		// eslint-disable-next-line no-await-in-loop
		await new Promise((resolve) => {
			setTimeout(resolve, 5);
		});
	}
}
