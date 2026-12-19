import * as fs from 'node:fs';
import {dirname} from 'node:path';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import process from 'node:process';
import * as vscode from 'vscode';
import {type WebSocket} from 'ws';
import {parseMessage, type Selection, type TextMessage} from '../../shared/protocol.js';
import {checkChange, eolOf} from '../../shared/rules.js';
import * as axelor from './axelor.js';
import * as codelens from './codelens.js';
import {History} from './history.js';
import {ghostTextRelPath, recordRelPath} from './naming.js';
import {browserText, documents, sendToBrowser, type Field} from './state.js';
import {Eaddrinuse, startServer, stopServer} from './server.js';
import {registerCommand, type Subscriptions} from './vscode.js';

export {sendToBrowser} from './state.js';

const exec = promisify(execFile);
let context: vscode.ExtensionContext;
let history: History;

/** Fields being opened, so two clients for the same record never open two editors. */
const opening = new Map<string, Promise<Field>>();

const osxFocus = `
	tell application "Visual Studio Code"
		activate
	end tell`;
function bringEditorToFront() {
	if (process.platform === 'darwin' && context.extensionMode !== vscode.ExtensionMode.Test) {
		void exec('osascript', ['-e', osxFocus]);
	}
}

/** `<globalStorage>/files` as a `file:` URI (globalStorageUri may use the `vscode-userdata:` scheme). */
function filesRoot(): vscode.Uri {
	return vscode.Uri.joinPath(vscode.Uri.file(context.globalStorageUri.fsPath), 'files');
}

function relPathFor(message: TextMessage): string {
	return message.axelor ? recordRelPath(message.axelor) : ghostTextRelPath(message.title ?? '', new Date());
}

/** View column of a tab already showing `uri`, so reopening never duplicates the tab in another group. */
function existingViewColumn(uri: vscode.Uri): vscode.ViewColumn | undefined {
	for (const group of vscode.window.tabGroups.all) {
		for (const tab of group.tabs) {
			if (tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === uri.toString()) {
				return group.viewColumn;
			}
		}
	}

	return undefined;
}

async function snapshot(field: Field, text: string, trigger: 'open' | 'before-destructive') {
	try {
		await history.snapshot(field.relPath, text, {
			trigger,
			version: field.meta?.version,
			origin: field.meta?.origin,
		});
	} catch (error) {
		console.error('Axelor Bridge: snapshot failed', error);
	}
}

/** Writes the browser text to the record's real file (unless it is already open) and shows it. */
async function openField(relPath: string, message: TextMessage): Promise<Field> {
	const uri = vscode.Uri.joinPath(filesRoot(), ...relPath.split('/'));
	const alreadyOpen = vscode.workspace.textDocuments.some((document) => document.uri.toString() === uri.toString());
	if (!alreadyOpen) {
		await fs.promises.mkdir(dirname(uri.fsPath), {recursive: true});
		await fs.promises.writeFile(uri.fsPath, message.text, 'utf8');
	}

	const document = await vscode.workspace.openTextDocument(uri);
	await vscode.window.showTextDocument(document, {
		viewColumn: existingViewColumn(uri) ?? vscode.ViewColumn.Active,
		preview: false,
	});
	bringEditorToFront();

	const field: Field = {
		uri: uri.toString(),
		relPath,
		document,
		sockets: new Set(),
		meta: message.axelor,
		lastBrowserText: message.text,
		lastSyncedText: message.text,
		browserEol: eolOf(message.text),
		applying: 0,
	};
	documents.set(field.uri, field);
	void snapshot(field, message.text, 'open');
	return field;
}

async function fieldFor(relPath: string, message: TextMessage): Promise<Field> {
	const existing = documents.byRelPath(relPath);
	if (existing) {
		return existing;
	}

	let pending = opening.get(relPath);
	if (!pending) {
		pending = openField(relPath, message).finally(() => {
			opening.delete(relPath);
		});
		opening.set(relPath, pending);
	}

	return pending;
}

function editorOf(document: vscode.TextDocument): vscode.TextEditor | undefined {
	return vscode.window.visibleTextEditors.find((editor) => editor.document === document);
}

/**
 * Applies browser text to the file. Never empties a non-empty file; snapshots before large removals.
 * Returns false when the text was blocked (then `lastBrowserText` keeps its previous non-empty value).
 */
async function applyBrowserText(field: Field, text: string, selections: Selection[]): Promise<boolean> {
	const {document} = field;
	const current = document.getText();
	// VS Code converts line endings to the document's EOL: compare in the browser's line endings.
	const eol = eolOf(text);
	const same = browserText({...field, browserEol: eol}, current) === text;
	const decision = same ? 'apply' : checkChange(current, text);
	if (decision === 'block') {
		await snapshot(field, current, 'before-destructive');
		console.warn(`Axelor Bridge: ignored empty text from the browser for ${field.relPath}`);
		return false;
	}

	field.browserEol = eol;
	field.lastBrowserText = text;
	field.lastSyncedText = text;
	if (same) {
		return true;
	}

	if (decision === 'confirm') {
		await snapshot(field, current, 'before-destructive');
	}

	const edit = new vscode.WorkspaceEdit();
	edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), text);
	field.applying++;
	try {
		await vscode.workspace.applyEdit(edit);
		const editor = editorOf(document);
		if (editor) {
			editor.selections = selections.map(
				(selection) =>
					new vscode.Selection(document.positionAt(selection.start), document.positionAt(selection.end)),
			);
		}
	} finally {
		field.applying--;
	}

	// What VS Code made of the text (converted line endings) counts as synced, so it is not sent back.
	field.lastSyncedText = browserText(field);
	return true;
}

function openConnection(socket: WebSocket) {
	let field: Field | undefined;
	let queue = Promise.resolve();

	socket.on('close', () => {
		if (!field) {
			return;
		}

		field.sockets.delete(socket);
		// The entry may already belong to a newer connection for the same file.
		if (field.sockets.size === 0 && documents.get(field.uri) === field) {
			documents.delete(field.uri);
		}
	});

	const handle = async (raw: string) => {
		const message = parseMessage(raw);
		if (!message || socket.readyState !== socket.OPEN) {
			// Invalid payloads are ignored.
			return;
		}

		if ('type' in message) {
			// Typed Axelor messages only make sense once the record's file is open.
			if (field) {
				await axelor.handleTypedMessage(field, message);
			}

			return;
		}

		if (!field) {
			const opened = await fieldFor(relPathFor(message), message);
			if (socket.readyState !== socket.OPEN) {
				// The browser left while the file was opening: keep the editor, drop the connection.
				if (opened.sockets.size === 0 && documents.get(opened.uri) === opened) {
					documents.delete(opened.uri);
				}

				return;
			}

			field = opened;
		}

		if (!field.sockets.has(socket)) {
			field.sockets.add(socket);
			axelor.sendConfig(socket);
		}

		if (message.axelor) {
			// Text messages may carry an older form version than one already learned from a save/poll.
			const known = field.meta?.version ?? message.axelor.version;
			field.meta = {...message.axelor, version: Math.max(known, message.axelor.version)};
		}

		if (await applyBrowserText(field, message.text, message.selections)) {
			// Keep other browser tabs on the same record in sync (last writer wins).
			sendToBrowser(field.relPath, {text: message.text, selections: message.selections}, socket);
		}
	};

	// Listen for incoming messages on the WebSocket
	// Don't `await` anything before this or else it might come too late
	socket.on('message', (raw) => {
		// Process messages in order: each one may open the file or apply an edit.
		queue = queue.then(async () => handle(String(raw))).catch((error: unknown) => {
			console.error('Axelor Bridge: failed to handle message', error);
		});
	});
}

function mapEditorSelections(document: vscode.TextDocument, selections: readonly vscode.Selection[]) {
	return selections.map((selection) => ({
		start: document.offsetAt(selection.start),
		end: document.offsetAt(selection.end),
	}));
}

/**
 * Sends the document to the browser unless it is our own echo (including the async selection events
 * that follow a browser edit), unchanged since the last sync, or would wipe the browser's text.
 */
function sendLocalText(field: Field, editor: vscode.TextEditor | undefined) {
	if (field.applying > 0 || field.document.isClosed) {
		return;
	}

	const text = browserText(field);
	if (text === field.lastSyncedText || checkChange(field.lastBrowserText, text) === 'block') {
		return;
	}

	const selections = editor ? mapEditorSelections(field.document, editor.selections) : [];
	field.lastSyncedText = text;
	sendToBrowser(field.relPath, {text, selections});
}

function onDisconnectCommand(uriString: string | undefined = vscode.window.activeTextEditor?.document.uri.toString()) {
	if (uriString) {
		documents.delete(uriString);
	}
}

/** Closing the last tab of a bridged file disconnects it. Nothing is sent to the browser. */
function onTabsChange(event: vscode.TabChangeEvent) {
	for (const tab of event.closed) {
		if (!(tab.input instanceof vscode.TabInputText)) {
			continue;
		}

		const uri = tab.input.uri.toString();
		if (documents.has(uri) && existingViewColumn(tab.input.uri) === undefined) {
			documents.delete(uri);
		}
	}
}

function onDocumentClose(closedDocument: vscode.TextDocument) {
	// A language-mode change also closes/reopens the document while its tab stays: keep the connection then.
	// https://github.com/fregante/GhostText-for-VSCode/issues/2
	if (existingViewColumn(closedDocument.uri) === undefined) {
		documents.delete(closedDocument.uri.toString());
	}
}

function onLocalSelection(event: vscode.TextEditorSelectionChangeEvent) {
	const field = documents.get(event.textEditor.document.uri.toString());
	if (field) {
		sendLocalText(field, event.textEditor);
	}
}

async function onConfigurationChange(event: vscode.ConfigurationChangeEvent) {
	if (event.affectsConfiguration('axelorBridge.serverPort')) {
		await startServer(context.subscriptions, openConnection);
	}
}

function onLocalEdit(event: vscode.TextDocumentChangeEvent) {
	if (event.contentChanges.length === 0) {
		return;
	}

	const field = documents.get(event.document.uri.toString());
	if (field) {
		sendLocalText(field, editorOf(event.document));
	}
}

function registerListeners(subscriptions: Subscriptions) {
	const setup = [null, subscriptions] as const;

	codelens.activate(subscriptions);
	axelor.activate(subscriptions, {
		history,
		syncLocalText(field) {
			sendLocalText(field, editorOf(field.document));
		},
	});
	// Watch for changes to the HTTP port option
	// This event is already debounced
	vscode.workspace.onDidChangeConfiguration(onConfigurationChange, ...setup);
	vscode.workspace.onDidCloseTextDocument(onDocumentClose, ...setup);
	vscode.window.tabGroups.onDidChangeTabs(onTabsChange, ...setup);
	vscode.window.onDidChangeTextEditorSelection(onLocalSelection, ...setup);
	vscode.workspace.onDidChangeTextDocument(onLocalEdit, ...setup);
	registerCommand('axelorBridge.disconnect', onDisconnectCommand, subscriptions);
	registerCommand('axelorBridge.stopServer', stopServer, subscriptions);
	registerCommand(
		'axelorBridge.startServer',
		async () => {
			await startServer(subscriptions, openConnection);
		},
		subscriptions,
	);
}

export async function activate(_context: vscode.ExtensionContext): Promise<axelor.TestApi | undefined> {
	// Set global
	context = _context;
	const {subscriptions} = context;
	history = new History(vscode.Uri.joinPath(context.globalStorageUri, 'history').fsPath);

	// Listen to commands before starting the server
	registerListeners(subscriptions);

	subscriptions.push({
		dispose() {
			documents.clear();
		},
	});

	try {
		await startServer(subscriptions, openConnection);
	} catch (error: unknown) {
		if (!(error instanceof Eaddrinuse)) {
			throw error;
		}
	}

	// Integration tests stub the UI (modals, QuickPicks) through this object.
	return context.extensionMode === vscode.ExtensionMode.Test ? {ui: axelor.ui} : undefined;
}
