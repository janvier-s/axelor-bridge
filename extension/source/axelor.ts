import * as vscode from 'vscode';
import {type WebSocket} from 'ws';
import type {ConfigMessage, ReloadedMessage, RemoteVersionMessage, SaveResultMessage, TypedMessage} from '../../shared/protocol.js';
import {checkChange, eolOf} from '../../shared/rules.js';
import type {History, HistoryEntry, SnapshotTrigger} from './history.js';
import {browserText, documents, sendToBrowser, type Field} from './state.js';
import {registerCommand, type Subscriptions} from './vscode.js';

/**
 * Every UI call that waits for a human goes through `ui`. The extension returns this object from
 * `activate()` in test mode, so integration tests replace these functions with stubs.
 */
export type Ui = {
	showWarningMessage(message: string, ...items: string[]): Thenable<string | undefined>;
	showModalWarning(message: string, ...items: string[]): Thenable<string | undefined>;
	showErrorMessage(message: string): Thenable<unknown>;
	showQuickPick<T extends vscode.QuickPickItem>(items: T[], options: vscode.QuickPickOptions): Thenable<T | undefined>;
	setStatusBarMessage(text: string): void;
};

export type TestApi = {ui: Ui};

export const ui: Ui = {
	showWarningMessage: (message, ...items) => vscode.window.showWarningMessage(message, ...items),
	showModalWarning: (message, ...items) => vscode.window.showWarningMessage(message, {modal: true}, ...items),
	showErrorMessage: (message) => vscode.window.showErrorMessage(message),
	showQuickPick: (items, options) => vscode.window.showQuickPick(items, options),
	setStatusBarMessage(text) {
		vscode.window.setStatusBarMessage(text, 5000);
	},
};

const showDiffButton = 'Afficher le diff';
const reloadButton = 'Recharger et appliquer';
const saveAnywayButton = 'Enregistrer';
export const snapshotScheme = 'axelor-bridge-snapshot';

type Deps = {
	history: History;
	/** Sends the document text to the browser if it changed since the last sync (never an emptied text). */
	syncLocalText(field: Field): void;
};

let deps: Deps;

/** In-memory texts (server versions) shown on the left of a diff, keyed by the `text` query. */
const texts = new Map<string, string>();
let nextTextId = 0;

function snapshotUri(relPath: string, query: string): vscode.Uri {
	return vscode.Uri.from({scheme: snapshotScheme, path: `/${relPath}`, query});
}

function textUri(relPath: string, text: string): vscode.Uri {
	const id = String(nextTextId++);
	texts.set(id, text);
	return snapshotUri(relPath, new URLSearchParams({text: id}).toString());
}

const snapshotProvider: vscode.TextDocumentContentProvider = {
	async provideTextDocumentContent(uri) {
		const query = new URLSearchParams(uri.query);
		const textId = query.get('text');
		if (textId !== null) {
			return texts.get(textId) ?? '';
		}

		const oid = query.get('oid');
		return oid ? deps.history.read(uri.path.slice(1), oid) : '';
	},
};

async function snapshot(field: Field, text: string, trigger: SnapshotTrigger, version = field.meta?.version) {
	try {
		await deps.history.snapshot(field.relPath, text, {trigger, version, origin: field.meta?.origin});
	} catch (error) {
		console.error('Axelor Bridge: snapshot failed', error);
	}
}

const fileName = (field: Field) => field.relPath.split('/').pop() ?? field.relPath;

async function showDiff(field: Field, left: vscode.Uri, title: string) {
	await vscode.commands.executeCommand('vscode.diff', left, field.document.uri, title, {preview: false});
}

async function showServerDiff(field: Field, serverText: string) {
	await showDiff(field, textUri(field.relPath, serverText), `${fileName(field)} (Axelor) ↔ VS Code`);
}

function formatTime(iso: string): string {
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

/** Sends `reloadAndApply` and tells the user that the Axelor form is reloaded (its unsaved edits are lost). */
function sendReloadAndApply(field: Field, text: string) {
	sendToBrowser(field.relPath, {type: 'reloadAndApply', text});
	ui.setStatusBarMessage('$(sync) Rechargement du formulaire Axelor ; ses modifications non enregistrées sont remplacées par ce fichier.');
}

/** Asks the browser to reload the record and re-apply `text`; never sends a text that would empty the editor. */
function reloadAndApply(field: Field, text: string) {
	if (checkChange(field.lastBrowserText, text) === 'block') {
		void ui.showErrorMessage('Axelor Bridge : le texte est vide ; rien n\'a été envoyé à Axelor.');
		return;
	}

	field.revertedPending = false;
	sendReloadAndApply(field, text);
}

async function offerReload(field: Field, message: string, ...extra: string[]) {
	const choice = await ui.showWarningMessage(message, ...extra, reloadButton);
	if (choice === reloadButton) {
		reloadAndApply(field, browserText(field));
	}

	return choice;
}

async function onRemoteVersion(field: Field, message: RemoteVersionMessage) {
	const known = field.meta?.version ?? 0;
	if (message.version <= known) {
		return;
	}

	noteVersion(field, message.version);
	await snapshot(field, message.serverText, 'remote-save', message.version);
	// Not awaited: a pending notification must never hold up the next message from the browser.
	void offerReload(field, `${message.updatedBy} a enregistré cette fiche le ${formatTime(message.updatedOn)}`, showDiffButton)
		.then(async (choice) => {
			if (choice === showDiffButton) {
				await showServerDiff(field, message.serverText);
			}
		});
}

async function onSaveResult(field: Field, message: SaveResultMessage) {
	if (message.ok) {
		noteVersion(field, message.version);
		await snapshot(field, message.serverText ?? field.document.getText(), 'axelor-save', message.version);
		ui.setStatusBarMessage(`$(check) Enregistré dans Axelor${message.version === undefined ? '' : ` (v${message.version})`}`);
		return;
	}

	if (message.error === 'conflict') {
		if (message.serverText !== undefined) {
			await showServerDiff(field, message.serverText);
		}

		void offerReload(field, 'Axelor Bridge : quelqu\'un d\'autre a enregistré cette fiche. Fusionnez vos modifications, puis rechargez et appliquez.');
		return;
	}

	const reason = message.message ?? (message.error === 'readonly' ? 'la fiche est en lecture seule' : 'erreur inconnue');
	void ui.showErrorMessage(`Axelor Bridge : échec de l\'enregistrement dans Axelor : ${reason}`);
}

/**
 * The file was reverted from disk (File: Revert, or "Don't save" on close): that text is never sent.
 * It counts as synced so the following selection events do not send it either; the user may push it.
 */
export function onReverted(field: Field) {
	field.lastSyncedText = browserText(field);
	field.revertedPending = true;
	void (async () => {
		// The browser's text is about to be overwritten by the next edit: keep it first.
		if (field.lastBrowserText.length > 0) {
			await snapshot(field, field.lastBrowserText, 'before-destructive');
		}

		await offerReload(field, 'Axelor Bridge : fichier restauré depuis le disque ; le texte du navigateur a été sauvegardé dans l\'historique. La prochaine modification demandera confirmation avant de le remplacer. Utilisez « Recharger et appliquer » pour l\'envoyer volontairement.');
	})();
}

/** Asks before the first send after a revert; true means send. Keeps the pending flag when declined. */
export async function confirmAfterRevert(field: Field): Promise<boolean> {
	const sendButton = 'Envoyer';
	const choice = await ui.showModalWarning('Le fichier a été restauré depuis le disque : envoyer ce texte à Axelor remplacera le texte non enregistré du navigateur. Continuer ?', sendButton, 'Annuler');
	if (choice === sendButton) {
		field.revertedPending = false;
		return true;
	}

	return false;
}

/** Records a version reported by the browser; the known version never goes backwards. */
export function noteVersion(field: Field, version: number | undefined) {
	if (version !== undefined && field.meta) {
		field.meta.version = Math.max(field.meta.version, version);
	}
}

/** The browser reloaded the record: its text is now the authoritative baseline. Local edits are kept. */
function onReloaded(field: Field, message: ReloadedMessage) {
	noteVersion(field, message.version);
	if (checkChange(field.lastBrowserText, message.text) !== 'block') {
		field.browserEol = eolOf(message.text);
		field.lastBrowserText = message.text;
		field.lastSyncedText = message.text;
	}
}

/** Handles a typed message from the browser for `field`. */
export async function handleTypedMessage(field: Field, message: TypedMessage) {
	switch (message.type) {
		case 'remoteVersion': {
			await onRemoteVersion(field, message);
			break;
		}

		case 'saveResult': {
			await onSaveResult(field, message);
			break;
		}

		case 'reloaded': {
			onReloaded(field, message);
			break;
		}

		case 'confirmDeclined': {
			// The browser kept its text: VS Code is no longer in sync with it. Nothing is resent
			// automatically (that would re-prompt in a loop); the next local edit or save syncs again.
			field.lastSyncedText = field.lastBrowserText;
			void offerReload(field, 'Axelor a conservé son texte ; ce fichier diffère désormais du navigateur. Utilisez « Recharger et appliquer » pour l\'envoyer, ou modifiez-le pour continuer.');
			break;
		}

		default: {
			// VS Code -> browser types are ignored if echoed.
			break;
		}
	}
}

export function configMessage(): ConfigMessage {
	const config = vscode.workspace.getConfiguration('axelorBridge');
	return {
		type: 'config',
		saveToAxelor: config.get<boolean>('saveToAxelor', false),
		pollSeconds: config.get<number>('pollSeconds', 30),
	};
}

export function sendConfig(socket: WebSocket) {
	if (socket.readyState === socket.OPEN) {
		socket.send(JSON.stringify(configMessage()));
	}
}

function broadcastConfig() {
	const message = configMessage();
	for (const field of documents.values()) {
		sendToBrowser(field.relPath, message);
	}
}

/** Documents whose pending save was started by the user (Cmd+S), not by auto-save. */
const manualSaves = new Set<string>();

function onWillSave(event: vscode.TextDocumentWillSaveEvent) {
	const uri = event.document.uri.toString();
	if (event.reason === vscode.TextDocumentSaveReason.Manual) {
		manualSaves.add(uri);
	} else {
		manualSaves.delete(uri);
	}
}

/**
 * Manual file save: with `saveToAxelor` on, also asks the browser to save the record.
 * Off, or an auto-save: sends nothing.
 */
async function onDidSave(document: vscode.TextDocument) {
	const uri = document.uri.toString();
	const manual = manualSaves.delete(uri);
	const field = documents.get(uri);
	if (!manual || !field || !configMessage().saveToAxelor) {
		return;
	}

	const text = browserText(field);
	const decision = checkChange(field.lastBrowserText, text);
	if (decision === 'block') {
		void ui.showErrorMessage('Axelor Bridge : le texte est vide ; il n\'a pas été enregistré dans Axelor.');
		return;
	}

	if (decision === 'confirm') {
		const choice = await ui.showModalWarning('Cela supprime plus de la moitié du code. Enregistrer quand même dans Axelor ?', saveAnywayButton);
		if (choice !== saveAnywayButton) {
			return;
		}
	}

	deps.syncLocalText(field);
	sendToBrowser(field.relPath, {type: 'save'});
}

function onActiveEditor(editor: vscode.TextEditor | undefined) {
	const field = editor && documents.get(editor.document.uri.toString());
	if (field) {
		sendToBrowser(field.relPath, {type: 'focus'});
	}
}

/** Coming back to VS Code: the browser checks the record version, like when switching editors. */
function onWindowState(state: vscode.WindowState) {
	if (state.focused) {
		onActiveEditor(vscode.window.activeTextEditor);
	}
}

/** Diff texts are only needed while their document is open. */
function onDocumentClose(document: vscode.TextDocument) {
	if (document.uri.scheme === snapshotScheme) {
		const id = new URLSearchParams(document.uri.query).get('text');
		if (id !== null) {
			texts.delete(id);
		}
	}
}

function activeField(): Field | undefined {
	const uri = vscode.window.activeTextEditor?.document.uri.toString();
	const field = uri ? documents.get(uri) : undefined;
	if (!field) {
		void ui.showErrorMessage('Axelor Bridge : l\'éditeur actif n\'est pas connecté à Axelor.');
	}

	return field;
}

type EntryItem = vscode.QuickPickItem & {entry: HistoryEntry};

async function pickSnapshot(field: Field, placeHolder: string): Promise<HistoryEntry | undefined> {
	const entries = await deps.history.list(field.relPath);
	if (entries.length === 0) {
		void ui.showErrorMessage('Axelor Bridge : aucun historique pour cette fiche pour l\'instant.');
		return undefined;
	}

	const items: EntryItem[] = entries.map((entry) => ({
		label: entry.message,
		description: entry.date.toLocaleString(),
		entry,
	}));
	return (await ui.showQuickPick(items, {placeHolder}))?.entry;
}

/** Replaces the whole document without echoing the change to the browser. */
async function replaceDocument(field: Field, text: string) {
	const {document} = field;
	if (browserText(field) === text) {
		return;
	}

	const edit = new vscode.WorkspaceEdit();
	edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), text);
	field.applying++;
	try {
		await vscode.workspace.applyEdit(edit);
	} finally {
		field.applying--;
	}
}

async function onShowHistory() {
	const field = activeField();
	const entry = field && await pickSnapshot(field, 'Choisissez un instantané à comparer au texte actuel');
	if (field && entry) {
		const left = snapshotUri(field.relPath, new URLSearchParams({oid: entry.oid}).toString());
		await showDiff(field, left, `${fileName(field)} (${entry.date.toLocaleString()}) ↔ actuel`);
	}
}

async function onRestoreSnapshot() {
	const field = activeField();
	const entry = field && await pickSnapshot(field, 'Choisissez un instantané à envoyer à l\'éditeur Axelor');
	if (!field || !entry) {
		return;
	}

	const text = browserText(field, await deps.history.read(field.relPath, entry.oid));
	if (checkChange(field.lastBrowserText, text) === 'block') {
		void ui.showErrorMessage('Axelor Bridge : cet instantané est vide ; rien n\'a été envoyé à Axelor.');
		return;
	}

	// Keep the current text too, so restoring never loses local work.
	await snapshot(field, field.document.getText(), 'before-destructive');
	await snapshot(field, text, 'restore');
	// The file shows the restored text too, so the next edit or save never sends the old text back.
	await replaceDocument(field, text);
	field.lastBrowserText = text;
	field.lastSyncedText = text;
	sendReloadAndApply(field, text);
}

function onReloadAndApply() {
	const field = activeField();
	if (field) {
		reloadAndApply(field, browserText(field));
	}
}

export function activate(subscriptions: Subscriptions, dependencies: Deps) {
	deps = dependencies;
	const setup = [null, subscriptions] as const;
	subscriptions.push(vscode.workspace.registerTextDocumentContentProvider(snapshotScheme, snapshotProvider));
	vscode.workspace.onWillSaveTextDocument(onWillSave, ...setup);
	vscode.workspace.onDidSaveTextDocument(onDidSave, ...setup);
	vscode.window.onDidChangeActiveTextEditor(onActiveEditor, ...setup);
	vscode.window.onDidChangeWindowState(onWindowState, ...setup);
	vscode.workspace.onDidCloseTextDocument(onDocumentClose, ...setup);
	vscode.workspace.onDidChangeConfiguration((event) => {
		if (event.affectsConfiguration('axelorBridge.saveToAxelor') || event.affectsConfiguration('axelorBridge.pollSeconds')) {
			broadcastConfig();
		}
	}, ...setup);
	registerCommand('axelorBridge.showHistory', onShowHistory, subscriptions);
	registerCommand('axelorBridge.restoreSnapshot', onRestoreSnapshot, subscriptions);
	registerCommand('axelorBridge.reloadAndApply', onReloadAndApply, subscriptions);
}
