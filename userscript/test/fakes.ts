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

/**
 * The dialog AOS 9.1.15 shows when Refresh is clicked on a dirty form, captured live (French UI, record
 * MetaAction/6552, 2026-12-19) with `outerHTML`. Axelor's `dialogs.confirmDirty` → `dialogs.confirm`.
 */
export const DISCARD_DIALOG_FR = '<div class="_dialog_1ekl3_1 _show_1ekl3_10 _modal-dialog_j8bqs_5723 _modal-dialog-scrollable_j8bqs_5748" tabindex="-1" role="dialog" aria-modal="true" data-testid="dialog:0"><div class="_modal-content_j8bqs_5752" tabindex="-1" data-testid="content"><div class="_modal-header_j8bqs_5802" data-testid="header"><div class="_d-flex_j8bqs_7649 _l-flex_j8bqs_12342 _l-align-items_j8bqs_12382 _gap-2_j8bqs_8586" style="--l-flex: 1; --l-align-items: center;"><h1 class="_title_fnlys_15 _modal-title_j8bqs_5820 _fs-5_j8bqs_8676">Question</h1></div><button class="_btn-close_j8bqs_5078" tabindex="0" aria-label="Close dialog" data-testid="close"></button></div><div class="_box_fnlys_25 _content_fnlys_19 _modal-body_j8bqs_5757" tabindex="-1" data-testid="body"><div>Les modifications en cours seront perdues. Voulez-vous vraiment continuer ?</div></div><div class="_modal-footer_j8bqs_5831" data-testid="footer"><button class="_btn_j8bqs_2551 _btn-secondary_j8bqs_3166" type="button" data-testid="btn-cancel">Annuler</button><button class="_btn_j8bqs_2551 _btn-primary_j8bqs_3149" type="button" data-testid="btn-confirm">Ok</button></div></div></div>';

/** Same dialog in an English UI: the source message of `dialogs.confirmDirty` in the AOS 9.1.15 bundle. */
export const DISCARD_DIALOG_EN = DISCARD_DIALOG_FR
	.replace('Les modifications en cours seront perdues. Voulez-vous vraiment continuer ?', 'Current changes will be lost. Do you really want to proceed?')
	.replace('>Annuler<', '>Cancel<');

/*
 * AOS 8.5.7 markup, captured live on maquette A (French UI, record MetaAction/2495, 2026-12-21), trimmed to
 * the classes and attributes the bridge relies on. No `data-testid` anywhere.
 */

/** A form tab on AOS 8.5.7: toolbar (icon-text buttons) and a code editor with no field name in the DOM. */
export function form857(uri: string, {icons = ['add', 'save', 'arrow_back', 'arrow_drop_down']} = {}) {
	const tab = document.createElement('div');
	tab.className = '_tabContent_jgeka_36';
	tab.innerHTML = `
		<div class="_container_1z3g3_1"><div class="_toolbar_1udu3_1"><div class="_bar_1azev_1">
			${icons.map((icon) => `<div class="_itemWrapper_1azev_60"><button class="_item_1azev_60 _btn_1ncgs_2551" type="button"><span class="_title_1azev_80"><span class="_icon_1azev_105 material-symbols-outlined">${icon}</span></span></button></div>`).join('')}
		</div></div></div>
		<div class="_formView_1l7xr_1"><div class="_gridItem_8aa3i_10"><div class="_container_1qzge_1"><div class="_content_1qzge_24"><section>
			<div class="_container_n3use_1" data-keybinding-context="1" data-mode-id="xml">
				<div class="monaco-editor no-user-select showUnused" role="code" data-uri="${uri}"></div>
			</div>
		</section></div></div></div></div>`;
	return tab;
}

/** The "more" (arrow_drop_down) menu on AOS 8.5.7, rendered in a popper at the end of `<body>`. */
export function moreMenu857() {
	const popper = document.createElement('div');
	popper.className = '_popper_1y664_1';
	popper.dataset.popperPlacement = 'bottom-start';
	popper.innerHTML = `<div class="_wrapper_1y664_14" role="menu"><div><div class="_dropdownMenu_15ouy_1 _dropdown-menu_1ncgs_2866 _show_1ncgs_3153">
		${['Rafraichir', 'Supprimer', 'Dupliquer'].map((label) => `<button class="_dropdown-item_1ncgs_3793 _menuItem_15ouy_70"><div><div><span class="_menuTitle_1azev_139">${label}</span></div></div></button>`).join('')}
	</div></div></div>`;
	return popper;
}

/** The "changes will be lost" dialog on AOS 8.5.7 (Refresh on a dirty form). */
export const DISCARD_DIALOG_857 = '<div class="_root_fnlys_1 _dialogRoot_1ekl3_1 _modal_1ncgs_5711" tabindex="-1" data-dialog="true"><div class="_dialog_1ekl3_1 _show_1ekl3_10 _modal-dialog_1ncgs_5745" tabindex="-1"><div class="_modal-content_1ncgs_5774" tabindex="-1"><div class="_modal-header_1ncgs_5824"><div class="_d-flex_1ncgs_7666"><h1 class="_title_fnlys_15 _modal-title_1ncgs_5839 _fs-5_1ncgs_8693">Question</h1></div><button class="_btn-close_1ncgs_5105" tabindex="0"></button></div><div class="_box_fnlys_25 _content_fnlys_19 _modal-body_1ncgs_5779" tabindex="-1"><div>Les modifications en cours seront perdues. Voulez-vous vraiment continuer ?</div></div><div class="_modal-footer_1ncgs_5850"><button class="_btn_1ncgs_2551 _btn-secondary_1ncgs_3192" type="button">Annuler</button><button class="_btn_1ncgs_2551 _btn-primary_1ncgs_3175" type="button">Ok</button></div></div></div></div>';

/** Parses one of the captured dialogs into an element (not attached). */
export function dialogFrom(html: string): HTMLElement {
	const template = document.createElement('template');
	template.innerHTML = html;
	return template.content.firstElementChild as HTMLElement;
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
