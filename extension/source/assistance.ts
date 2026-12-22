import * as vscode from 'vscode';
import type {WebSocket} from 'ws';
import type {Assist, Assisted, AssistanceQuery} from '../../shared/protocol.js';
import {textRevision} from '../../shared/rules.js';
import {documents, type Field} from './state.js';
import {ui} from './axelor.js';
import {declaration} from './definition.js';
import type {Subscriptions} from './vscode.js';

const capable = new WeakSet<WebSocket>();
let sequence = 0;
const pending = new Map<number, {socket: WebSocket; finish(result?: Assisted): void}>();

export function enableAssistance(socket: WebSocket) {
	capable.add(socket);
}

export function forget(socket: WebSocket) {
	capable.delete(socket);
	for (const entry of pending.values()) if (entry.socket === socket) entry.finish();
}

export function receive(socket: WebSocket, result: Assisted) {
	const entry = pending.get(result.id);
	if (entry?.socket === socket) entry.finish(result);
}

function connection(field: Field) {
	return [...field.sockets].find(socket => capable.has(socket) && socket.readyState === socket.OPEN);
}

function request(field: Field, socket: WebSocket, query: AssistanceQuery, token?: vscode.CancellationToken): Promise<Assisted | undefined> {
	const id = ++sequence;
	const {document} = field;
	const version = document.version;
	const current = () => documents.get(field.uri) === field && field.sockets.has(socket)
		&& socket.readyState === socket.OPEN && document.version === version && !token?.isCancellationRequested;
	if (!current()) return Promise.resolve(undefined);
	return new Promise(resolve => {
		const finish = (result?: Assisted) => {
			pending.delete(id);
			clearTimeout(timer);
			cancel?.dispose();
			resolve(current() ? result : undefined);
		};
		const timer = setTimeout(finish, 15000);
		const cancel = token?.onCancellationRequested(() => finish());
		pending.set(id, {socket, finish});
		socket.send(JSON.stringify({type: 'assist', id, ...query} satisfies Assist));
	});
}

function atCursor(doc: vscode.TextDocument, pos: vscode.Position, token: vscode.CancellationToken, op: 'complete' | 'hover') {
	const field = documents.get(doc.uri.toString());
	const socket = field && connection(field);
	if (!field?.meta || !socket) return;
	return request(field, socket, {op, revision: textRevision(doc.getText()), line: pos.line + 1, column: pos.character + 1}, token);
}

async function preview() {
	const doc = vscode.window.activeTextEditor?.document;
	const field = doc && documents.get(doc.uri.toString());
	const socket = field && connection(field);
	if (!field?.meta || !socket) {
		void ui.showWarningMessage('Ouvrez un fichier relié à Axelor avec le script du pont à jour.');
		return;
	}

	const load = async (query: AssistanceQuery) => {
		const reply = await request(field, socket, query);
		if (!reply || reply.failed) {
			void ui.showWarningMessage('Aperçu indisponible. Vérifiez la connexion et les droits dans Axelor.');
			return;
		}

		// Copy only text, never browser-supplied QuickPick actions or buttons.
		return reply.items.map(({label, detail}) => ({label, detail}));
	};
	const models = await load({op: 'models'});
	if (!models) return;
	const model = (await ui.showQuickPick(models, {placeHolder: 'Choisissez un modèle Axelor'}))?.label;
	if (!model) return;
	const fields = await load({op: 'fields', model});
	if (!fields) return;
	const id = {label: 'Identifiant seul', detail: undefined};
	const selected = await ui.showQuickPick([id, ...fields], {placeHolder: 'Choisissez une colonne pour lire jusqu’à 10 lignes'});
	if (!selected) return;
	const key = selected === id ? '' : selected.label;
	const rows = await load({op: 'preview', model, key});
	if (!rows) return;
	if (!rows.length) {
		ui.setStatusBarMessage('Aucun enregistrement accessible.');
		return;
	}

	await ui.showQuickPick(rows.slice(0, 10), {title: model + ' · id' + (key ? ' · ' + key : ''), placeHolder: 'Aperçu en lecture seule'});
}

export function activate(subscriptions: Subscriptions, root: vscode.Uri) {
	subscriptions.push(vscode.commands.registerCommand('axelorBridge.preview', preview));
	const selector = [
		{scheme: 'file', pattern: new vscode.RelativePattern(root, '**/*.{xml,groovy}')},
		{scheme: 'file', language: 'axelor-xml', pattern: new vscode.RelativePattern(root, '**/*')},
	];
	subscriptions.push(vscode.languages.registerCompletionItemProvider(selector, {
		async provideCompletionItems(doc, pos, token) {
			const result = await atCursor(doc, pos, token, 'complete');
			if (!result) return;
			const items: vscode.CompletionItem[] = [];
			for (const data of result.items) {
				const {start, end} = data;
				if (start === undefined || end === undefined || start > pos.character || end < pos.character || end > doc.lineAt(pos).text.length) continue;
				const kind = vscode.CompletionItemKind[data.kind as keyof typeof vscode.CompletionItemKind];
				const item = new vscode.CompletionItem(data.label, typeof kind === 'number' ? kind : vscode.CompletionItemKind.Text);
				item.range = new vscode.Range(pos.line, start, pos.line, end);
				item.detail = data.detail;
				item.documentation = data.documentation;
				item.filterText = data.filterText;
				item.insertText = data.snippet ? new vscode.SnippetString(data.insertText) : data.insertText;
				if (data.suggest) item.command = {command: 'editor.action.triggerSuggest', title: 'Proposer la suite'};
				items.push(item);
			}

			return new vscode.CompletionList(items, result.incomplete);
		},
	}, '.', '$', '<', '(', '_', '"', "'", '-', ',', ':'));
	subscriptions.push(vscode.languages.registerHoverProvider(selector, {
		async provideHover(doc, pos, token) {
			const result = await atCursor(doc, pos, token, 'hover');
			if (result?.items.length) return new vscode.Hover(result.items.map(item => new vscode.MarkdownString().appendText(item.label.replaceAll('`', ''))));
		},
	}));
	subscriptions.push(vscode.languages.registerDefinitionProvider(selector, {
		provideDefinition(doc, pos) {
			if (!documents.get(doc.uri.toString())?.meta) return;
			const range = doc.getWordRangeAtPosition(pos, /[A-Za-z_]\w*/);
			if (!range) return;
			const word = doc.getText(range);
			const offset = declaration(doc.getText(new vscode.Range(new vscode.Position(0, 0), range.start)), word);
			if (offset !== undefined) return new vscode.Location(doc.uri, new vscode.Range(doc.positionAt(offset), doc.positionAt(offset + word.length)));
		},
	}));
}
