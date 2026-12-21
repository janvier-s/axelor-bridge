/**
 * Access to the Axelor page: code editors, the current record and the form toolbar.
 *
 * Selectors and names below were verified on AOS 9.1.15 (record MetaAction/6552, French UI):
 * - Toolbar items are wrapped in `data-testid="item:<name>"` (locale-independent); the button inside
 *   has `data-testid="button"` and a Material icon name as its text.
 *   Read mode: new/add, edit/edit, back/arrow_back, attachment/attach_file, more/arrow_drop_down, ...
 *   Edit mode: `edit` is replaced by save/save. Same editor model URI in both modes and after a save.
 * - "Refresh" is not a toolbar button: it is the menu item `item:refresh` ("Rafraichir") inside the
 *   `item:more` dropdown, rendered only while that menu is open.
 * - Dialogs: `[role="dialog"][data-testid="dialog:<n>"]` with `[data-testid="btn-cancel"]` and
 *   `[data-testid="btn-confirm"]`. A stale save shows "Modification concurrente détectée" (title) and
 *   "L'enregistrement a été mis à jour ou supprimé par une autre transaction." Refreshing a dirty form
 *   asks "Les modifications en cours seront perdues. Voulez-vous vraiment continuer ?" first.
 */

import {sameText} from '../../shared/rules.js';

// verified on AOS 9.1.15
export const TOOLBAR_ITEM = (name: string) => `[data-testid="item:${name}"]`;
export const TOOLBAR_BUTTON = 'button[data-testid="button"]';
export const TOOLBAR_ICONS = {edit: 'edit', save: 'save', more: 'arrow_drop_down'} as const;
export const MORE_MENU_ITEM = 'more';
export const DIALOG = '[role="dialog"][data-testid^="dialog:"]';
export const DIALOG_CANCEL = '[data-testid="btn-cancel"]';
export const DIALOG_CONFIRM = '[data-testid="btn-confirm"]';
/** Text of the stale-save dialog (French UI) and the server's cause class / English wording as fallbacks. */
export const CONFLICT_PATTERN = /modification concurrente|optimisticlock|concurren/i;
/**
 * Text of the "discard changes?" question shown when refreshing a dirty form: French as verified on
 * AOS 9.1.15, English as in Axelor's source messages ("Current changes will be lost. Do you really want to proceed?").
 */
export const DISCARD_CHANGES_PATTERN = /modifications en cours seront perdues|changes will be lost/i;
export const EDITOR = '.monaco-editor[data-uri]';
export const FIELD_WRAPPER = '[data-testid^="field:"]';
export const READONLY_CLASS = '_readonly_';

/*
 * AOS 8.5.7 renders no `data-testid` (maquette A, MetaAction/2495, 2026-12-21). Fallbacks, used only when the
 * selectors above find nothing:
 * - Toolbar buttons: `button` inside the `_toolbar_…` container, text = Material icon name (save, arrow_drop_down).
 * - Refresh: a `button` labelled "Rafraichir" in the `[data-popper-placement] [role="menu"]` opened by arrow_drop_down.
 *   Closed menus can stay in the DOM: only an item that appeared after opening the menu counts.
 * - Dialogs: `[data-dialog="true"]`, body `._modal-body_…`, footer buttons `_btn-secondary_…` (Annuler) and
 *   `_btn-primary_…` (Ok).
 * - Field name: absent from the DOM; resolved by matching the editor text against the record (`matchField`).
 * - Read-only: no class on the editor container; read from the Monaco editor's `readOnly` option.
 */
// verified on AOS 8.5.7
const TOOLBAR_BUTTON_857 = '[class*="_toolbar_"] button';
const TOOLBAR_ROOT_ICONS = new Set(['edit', 'save', 'arrow_drop_down']);
const MENU_REFRESH_ITEM_857 = '[data-popper-placement] [role="menu"] button';
const MENU_REFRESH_LABEL = /^(rafra[iî]chir|actualiser|refresh)$/i;
const DIALOG_857 = '[data-dialog="true"]';
const DIALOG_BODY_857 = '[class*="modal-body"]';
const DIALOG_BUTTONS_857 = {confirm: '[class*="modal-footer"] button[class*="btn-primary"]', cancel: '[class*="modal-footer"] button[class*="btn-secondary"]'};

export type EditorInfo = {uri: string; field: string; language: string; readonly: boolean};

export type RecordData = {version: number; updatedBy: string; updatedOn: string; text: string; name: string};

export type ToolbarIcon = 'save' | 'refresh' | 'edit';

export function findEditors(root: ParentNode): HTMLElement[] {
	return [...root.querySelectorAll<HTMLElement>(EDITOR)];
}

/**
 * The editor's field, language and read-only state. `field` is `''` when the page does not name it
 * (AOS 8.5.7): the session then resolves it with `matchField`.
 */
export function editorInfo(element: HTMLElement): EditorInfo | undefined {
	const uri = element.dataset.uri;
	const wrapper = element.closest(FIELD_WRAPPER);
	const container = element.closest('[data-mode-id]') ?? element.querySelector('[data-mode-id]');
	if (!uri || (!wrapper && !container)) {
		return undefined;
	}

	const field = wrapper ? wrapper.getAttribute('data-testid')!.slice('field:'.length) : '';
	const language = container?.getAttribute('data-mode-id') ?? 'plaintext';
	const readonly = (container?.className ?? '').includes(READONLY_CLASS) || monacoReadonly(element);
	return {uri, field, language, readonly};
}

type MonacoEditorLike = {getDomNode(): HTMLElement | null; getOption(id: number): unknown};
type MonacoLike = {editor?: {getEditors?(): MonacoEditorLike[]; EditorOption?: {readOnly?: number}}};

function monacoReadonly(element: HTMLElement): boolean {
	const api = (window as unknown as {monaco?: MonacoLike}).monaco?.editor;
	const option = api?.EditorOption?.readOnly;
	if (option === undefined) {
		return false;
	}

	const editor = api?.getEditors?.().find((candidate) => candidate.getDomNode() === element);
	return editor?.getOption(option) === true;
}

/** Names of the record's string fields whose value is `text` (line endings ignored). An empty text matches nothing. */
export function matchField(record: Record<string, unknown>, text: string): string[] {
	if (text.trim() === '') {
		return [];
	}

	return Object.keys(record).filter((key) => {
		const value = record[key];
		return typeof value === 'string' && sameText(value, text);
	});
}

/** `#/ds/<action>/edit/<id>` → action and record id; any other view → undefined. */
const SCRIPT_LANGUAGES: Record<string, string> = {groovy: 'groovy', js: 'javascript', javascript: 'javascript', sql: 'sql'};

/** An action-script's XML declares its real language (`<script language="groovy">`): prefer it over Monaco's `xml`. */
export function detectLanguage(text: string, monacoLanguage: string): string {
	if (monacoLanguage !== 'xml' && monacoLanguage !== 'axelor-action-xml') {
		return monacoLanguage;
	}

	const declared = /<script\b[^>]*\blanguage\s*=\s*["']([\w-]+)["']/i.exec(text)?.[1]?.toLowerCase();
	return (declared && SCRIPT_LANGUAGES[declared]) || monacoLanguage;
}

export function parseHash(hash: string): {action: string; id: number} | undefined {
	const match = /^#\/ds\/([^/]+)\/edit\/(\d+)(?:[/?]|$)/.exec(hash);
	return match ? {action: decodeURIComponent(match[1]), id: Number(match[2])} : undefined;
}

function csrfToken(): string | undefined {
	const cookie = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith('CSRF-TOKEN='));
	return cookie ? decodeURIComponent(cookie.slice('CSRF-TOKEN='.length)) : undefined;
}

function jsonHeaders(): Record<string, string> {
	const headers: Record<string, string> = {'Content-Type': 'application/json', Accept: 'application/json'};
	const token = csrfToken();
	if (token) {
		headers['X-CSRF-Token'] = token;
	}

	return headers;
}

async function readJson(response: Response): Promise<any> {
	if (!response.ok) {
		throw new Error(`Axelor a répondu HTTP ${response.status}`);
	}

	const body = await response.json();
	if (body?.status !== 0) {
		throw new Error(`Erreur Axelor : ${body?.data?.message ?? JSON.stringify(body?.data ?? body)}`);
	}

	return body;
}

const models = new Map<string, Promise<string>>();

/** Model (entity class) behind a form action, e.g. `action-meta-actions` → `com.axelor.meta.db.MetaAction`. */
export async function resolveModel(action: string): Promise<string> {
	let pending = models.get(action);
	if (!pending) {
		pending = (async () => {
			const response = await fetch('/ws/action', {
				method: 'POST',
				credentials: 'same-origin',
				headers: jsonHeaders(),
				// The `model` parameter must be present; any value works.
				body: JSON.stringify({action, model: 'com.axelor.meta.db.MetaAction', data: {context: {}}}),
			});
			const body = await readJson(response);
			const model = body.data?.[0]?.view?.model;
			if (typeof model !== 'string') {
				throw new TypeError(`Aucun modèle trouvé pour l\'action ${action}`);
			}

			return model;
		})();
		models.set(action, pending);
		pending.catch(() => models.delete(action));
	}

	return pending;
}

export async function fetchRecordFields(model: string, id: number): Promise<Record<string, any>> {
	const response = await fetch(`/ws/rest/${model}/${id}`, {credentials: 'same-origin', headers: jsonHeaders()});
	const body = await readJson(response);
	const record = body.data?.[0];
	if (!record) {
		throw new Error(`Fiche ${model}/${id} introuvable`);
	}

	return record;
}

export async function fetchRecord(model: string, id: number, field: string): Promise<RecordData> {
	const record = await fetchRecordFields(model, id);
	const text = record[field];
	return {
		version: Number(record.version ?? 0),
		updatedBy: String(record.updatedBy?.fullName ?? record.updatedBy?.code ?? ''),
		updatedOn: String(record.updatedOn ?? ''),
		text: typeof text === 'string' ? text : '',
		name: typeof record.name === 'string' && record.name !== '' ? record.name : String(id),
	};
}

const TOOLBAR_ANY = ['more', 'refresh', 'save', 'edit'].map((name) => TOOLBAR_ITEM(name)).join(',');

/**
 * The toolbar that belongs to `editor`'s form: the nearest ancestor that holds a form toolbar. Axelor keeps
 * every open tab in the DOM, each with its own `item:refresh` / `item:save`: the first one in the page
 * is usually another tab's (clicking it refreshed a Contract list instead of the form).
 */
export function toolbarRoot(editor: Element | undefined): ParentNode {
	for (let node = editor?.parentElement; node; node = node.parentElement) {
		if (node.querySelector(TOOLBAR_ANY) || iconButtons(node).some((button) => TOOLBAR_ROOT_ICONS.has(button.textContent?.trim() ?? ''))) {
			return node;
		}
	}

	return document;
}

/** Toolbar buttons labelled with a Material icon name: `data-testid="button"` (9.1.15) or inside the toolbar (8.5.7). */
function iconButtons(root: ParentNode): HTMLElement[] {
	return [...root.querySelectorAll<HTMLElement>(`${TOOLBAR_BUTTON}, ${TOOLBAR_BUTTON_857}`)];
}

/** The form toolbar's button for `name` (`save`, `edit`, `more`), or undefined when the form has none. */
export function toolbarButton(name: string, root: ParentNode): HTMLElement | undefined {
	const item = root.querySelector<HTMLElement>(TOOLBAR_ITEM(name));
	if (item) {
		return item.matches('button') ? item : item.querySelector<HTMLElement>('button') ?? item;
	}

	// Fallback: a toolbar button labelled with the Material icon name.
	const icon = TOOLBAR_ICONS[name as keyof typeof TOOLBAR_ICONS] ?? name;
	return iconButtons(root).find((button) => button.textContent?.trim() === icon);
}

/** Menu entries already in the page before the "more" menu was opened (closed menus can stay in the DOM). */
let staleMenuItems = new Set<HTMLElement>();

function menuRefreshItems(): HTMLElement[] {
	return [...document.querySelectorAll<HTMLElement>(MENU_REFRESH_ITEM_857)].filter((item) => MENU_REFRESH_LABEL.test(item.textContent?.trim() ?? ''));
}

function refreshItem(root: ParentNode): HTMLElement | undefined {
	return root.querySelector<HTMLElement>(TOOLBAR_ITEM('refresh'))
		?? document.querySelector<HTMLElement>('[data-popper-placement] ' + TOOLBAR_ITEM('refresh'))
		?? menuRefreshItems().find((item) => !staleMenuItems.has(item));
}

/** A wide toolbar renders `item:refresh` as a wrapper `div` around the real button: click the button. */
function innerButton(item: HTMLElement | null | undefined): HTMLElement | undefined {
	if (!item) {
		return undefined;
	}

	return item.matches('button') ? item : item.querySelector<HTMLElement>('button') ?? item;
}

/**
 * Clicks a form toolbar action. `refresh` lives in the "more" menu: when the menu item is not rendered
 * yet, this opens the menu and returns false if the item still is not there (see `clickToolbarAsync`).
 */
export function clickToolbar(icon: ToolbarIcon, root: ParentNode = document): boolean {
	if (icon === 'refresh') {
		let item = root.querySelector<HTMLElement>(TOOLBAR_ITEM('refresh')) ?? undefined;
		if (!item) {
			staleMenuItems = new Set(menuRefreshItems());
			toolbarButton(MORE_MENU_ITEM, root)?.click();
			item = refreshItem(root);
		}

		innerButton(item)?.click();
		return Boolean(item);
	}

	const button = toolbarButton(icon, root);
	button?.click();
	return Boolean(button);
}

/** Like `clickToolbar`, but gives a menu that renders asynchronously (React) time to appear. */
export async function clickToolbarAsync(icon: ToolbarIcon, root: ParentNode = document, timeout = 1000): Promise<boolean> {
	if (clickToolbar(icon, root)) {
		return true;
	}

	if (icon !== 'refresh') {
		return false;
	}

	const item = await waitFor(() => refreshItem(root), timeout);
	innerButton(item)?.click();
	return Boolean(item);
}

export function openDialogs(): HTMLElement[] {
	const dialogs = [...document.querySelectorAll<HTMLElement>(DIALOG)];
	return dialogs.length > 0 ? dialogs : [...document.querySelectorAll<HTMLElement>(DIALOG_857)];
}

/** A dialog's Ok (`confirm`) or Annuler (`cancel`) button. */
export function dialogButton(dialog: HTMLElement, kind: 'confirm' | 'cancel'): HTMLElement | undefined {
	return dialog.querySelector<HTMLElement>(kind === 'confirm' ? DIALOG_CONFIRM : DIALOG_CANCEL)
		?? dialog.querySelector<HTMLElement>(DIALOG_BUTTONS_857[kind]) ?? undefined;
}

export function isConflictDialog(dialog: HTMLElement): boolean {
	return CONFLICT_PATTERN.test(dialog.textContent ?? '');
}

export function isDiscardChangesDialog(dialog: HTMLElement): boolean {
	return DISCARD_CHANGES_PATTERN.test(dialog.textContent ?? '');
}

/** Visible text of a dialog's question (its body), for diagnostics. */
export function dialogText(dialog: HTMLElement): string {
	const body = dialog.querySelector('[data-testid="body"]') ?? dialog.querySelector(DIALOG_BODY_857) ?? dialog;
	return (body.textContent ?? '').replaceAll(/\s+/g, ' ').trim().slice(0, 120);
}

/**
 * Like `waitFor`, but `timeout` only counts while the page is visible, and `check` may call `restart()`
 * after progress. Chrome throttles timers in hidden windows (1 per second, later 1 per minute): every
 * step of Axelor's Refresh (dialog close, reload) then takes seconds, so a wall-clock timeout fires
 * while Axelor is still working. `maxWait` bounds the total wall-clock wait anyway.
 */
export async function waitForVisible<T>(
	check: (restart: () => void) => T | undefined, timeout: number, {interval = 50, maxWait = 5 * 60_000} = {},
): Promise<T | undefined> {
	const start = Date.now();
	let remaining = timeout;
	let last = start;
	const restart = () => {
		remaining = timeout;
		last = Date.now();
	};

	for (;;) {
		const value = check(restart);
		if (value !== undefined) {
			return value;
		}

		const now = Date.now();
		if (document.visibilityState !== 'hidden') {
			remaining -= now - last;
		}

		last = now;
		if (remaining <= 0 || now - start >= maxWait) {
			return undefined;
		}

		// eslint-disable-next-line no-await-in-loop
		await new Promise((resolve) => {
			setTimeout(resolve, interval);
		});
	}
}

/** Polls `check` until it returns a value or the timeout elapses (then resolves undefined). */
export async function waitFor<T>(check: () => T | undefined, timeout: number, interval = 50): Promise<T | undefined> {
	const deadline = Date.now() + timeout;
	for (;;) {
		const value = check();
		if (value !== undefined) {
			return value;
		}

		if (Date.now() >= deadline) {
			return undefined;
		}

		// eslint-disable-next-line no-await-in-loop
		await new Promise((resolve) => {
			setTimeout(resolve, interval);
		});
	}
}
