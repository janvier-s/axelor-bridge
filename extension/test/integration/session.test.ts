import * as assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import process from 'node:process';
import * as vscode from 'vscode';
import WebSocket from 'ws';
import type {AxelorMeta} from '../../../shared/protocol.js';
import type {TestApi} from '../../source/axelor.js';
import {History} from '../../source/history.js';
import {recordRelPath} from '../../source/naming.js';

const port = Number(process.env.AXELOR_BRIDGE_TEST_PORT ?? 4101);
const allowedOrigin = 'http://localhost:8080';

const sleep = async (ms: number) => new Promise((resolve) => {
	setTimeout(resolve, ms);
});

async function waitFor<T>(what: string, probe: () => T | undefined, timeout = 10_000): Promise<T> {
	const end = Date.now() + timeout;
	while (Date.now() < end) {
		const value = probe();
		if (value !== undefined && value !== false) {
			return value;
		}

		// eslint-disable-next-line no-await-in-loop
		await sleep(50);
	}

	throw new Error(`Timed out waiting for ${what}`);
}

type Client = {
	socket: WebSocket;
	received: Array<Record<string, unknown>>;
	closed: Promise<void>;
	send(message: unknown): void;
};

async function connect(origin = allowedOrigin): Promise<Client> {
	const socket = new WebSocket(`ws://127.0.0.1:${port}`, {origin});
	const received: Array<Record<string, unknown>> = [];
	socket.on('message', (raw) => {
		received.push(JSON.parse(String(raw)) as Record<string, unknown>);
	});
	socket.on('error', () => {/* Surfaced through `closed` */});
	const closed = new Promise<void>((resolve) => {
		socket.once('close', () => {
			resolve();
		});
	});
	await new Promise<void>((resolve, reject) => {
		socket.once('open', resolve);
		socket.once('close', () => {
			reject(new Error('closed before open'));
		});
	});
	return {
		socket,
		received,
		closed,
		send(message) {
			socket.send(JSON.stringify(message));
		},
	};
}

let nextId = 1000;
function meta(): AxelorMeta {
	nextId++;
	return {
		origin: allowedOrigin,
		model: 'com.axelor.meta.db.MetaAction',
		id: nextId,
		field: 'xml',
		version: 1,
		language: 'xml',
		recordName: `action-test-${nextId}`,
	};
}

const textMessage = (text: string, axelor?: AxelorMeta) => ({
	title: 'Axelor',
	url: 'localhost',
	syntax: '',
	text,
	selections: [{start: 0, end: 0}],
	axelor,
});

/** Editor showing a bridged file whose name contains the record id (`<id>-<recordName>.<field>.<ext>`). */
function editorFor(axelor: AxelorMeta): vscode.TextEditor | undefined {
	return vscode.window.visibleTextEditors.find((editor) =>
		editor.document.uri.scheme === 'file'
		&& editor.document.uri.path.endsWith(`/${axelor.id}-${axelor.recordName}.${axelor.field}.xml`));
}

function tabsFor(uri: vscode.Uri): vscode.Tab[] {
	return vscode.window.tabGroups.all
		.flatMap((group) => group.tabs)
		.filter((tab) => tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === uri.toString());
}

const emptyTexts = (client: Client) => client.received.filter((message) => message.text === '');

const textsOf = (client: Client) => client.received.filter((message) => typeof message.text === 'string');

suite('session', () => {
	let extensionId = '';
	let api: TestApi;

	suiteSetup(async () => {
		const extension = vscode.extensions.all.find((ext) => (ext.packageJSON as {name?: string}).name === 'axelor-bridge');
		assert.ok(extension, 'extension under test is loaded');
		extensionId = extension.id;
		api = await extension.activate() as TestApi;
		assert.equal(vscode.workspace.getConfiguration('axelorBridge').get('serverPort'), port);
	});

	teardown(async () => {
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
	});

	test('save keeps connection', async () => {
		const client = await connect();
		const axelor = meta();
		client.send(textMessage('<action>hello</action>', axelor));
		const editor = await waitFor('editor', () => editorFor(axelor));
		await waitFor('text', () => editor.document.getText() === '<action>hello</action>');
		assert.equal(editor.document.uri.scheme, 'file');

		await vscode.window.showTextDocument(editor.document);
		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(editor.document.getText().length), '\n<!-- local -->');
		});
		await waitFor('local edit sent', () => client.received.some((message) => message.text === '<action>hello</action>\n<!-- local -->'));

		await vscode.commands.executeCommand('workbench.action.files.save');
		await sleep(1000);

		assert.deepEqual(emptyTexts(client), []);
		assert.equal(client.socket.readyState, WebSocket.OPEN);
		assert.equal(editor.document.isDirty, false);
		assert.equal(readFileSync(editor.document.uri.fsPath, 'utf8'), editor.document.getText());
		client.socket.close();
	});

	test('close sends nothing', async () => {
		const client = await connect();
		const axelor = meta();
		client.send(textMessage('<action>close me</action>', axelor));
		const editor = await waitFor('editor', () => editorFor(axelor));
		await waitFor('text', () => editor.document.getText() === '<action>close me</action>');
		// The `config` sent on connect may arrive after the text is applied; it is not part of closing.
		await waitFor('config', () => client.received.some((message) => message.type === 'config'));
		const before = client.received.length;

		await vscode.window.showTextDocument(editor.document);
		await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
		await Promise.race([
			client.closed,
			sleep(5000).then(() => {
				throw new Error('socket was not closed after closing the editor');
			}),
		]);

		assert.deepEqual(emptyTexts(client), []);
		assert.equal(client.received.length, before, 'nothing is sent on close');
	});

	test('second client for same path reuses document', async () => {
		const axelor = meta();
		const first = await connect();
		const second = await connect();
		first.send(textMessage('<action>one</action>', axelor));
		second.send(textMessage('<action>two</action>', axelor));

		const editor = await waitFor('editor', () => editorFor(axelor));
		await waitFor('last writer wins', () => editor.document.getText() === '<action>two</action>');
		await sleep(300);
		assert.equal(tabsFor(editor.document.uri).length, 1, 'one open editor');
		assert.equal(first.socket.readyState, WebSocket.OPEN);
		assert.equal(second.socket.readyState, WebSocket.OPEN);
		await waitFor('first client gets the other client\'s text', () => first.received.some((message) => message.text === '<action>two</action>'));
		first.socket.close();
		second.socket.close();
	});

	test('empty browser text never wipes a non-empty file', async () => {
		const client = await connect();
		const axelor = meta();
		client.send(textMessage('<action>keep</action>', axelor));
		const editor = await waitFor('editor', () => editorFor(axelor));
		await waitFor('text', () => editor.document.getText() === '<action>keep</action>');

		client.send(textMessage('', axelor));
		await sleep(500);
		assert.equal(editor.document.getText(), '<action>keep</action>');
		client.socket.close();
	});

	test('large removal snapshots before-destructive first', async () => {
		const userData = process.env.AXELOR_BRIDGE_TEST_USER_DATA;
		assert.ok(userData, 'user data dir is known');
		const client = await connect();
		const axelor = meta();
		const long = `<action>${'x'.repeat(200)}</action>`;
		client.send(textMessage(long, axelor));
		const editor = await waitFor('editor', () => editorFor(axelor));
		await waitFor('text', () => editor.document.getText() === long);
		// Local work not yet in Axelor: this is what the snapshot must keep.
		const edited = long + (editor.document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n') + '<!-- local work -->';
		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(long.length), '\n<!-- local work -->');
		});

		client.send(textMessage('<action/>', axelor));
		await waitFor('short text applied', () => editor.document.getText() === '<action/>');

		const storage = join(userData, 'User', 'globalStorage', extensionId.toLowerCase());
		const history = new History(join(storage, 'history'));
		const relPath = recordRelPath(axelor);
		// The extension awaits the snapshot before applying the shorter text, so it exists by now.
		const entries = await history.list(relPath);
		assert.ok(entries.some((entry) => entry.message.startsWith('before-destructive')), 'before-destructive snapshot');
		assert.equal(await history.read(relPath, entries[0]!.oid), edited);
		client.socket.close();
	});

	test('browser text is never echoed back', async () => {
		const client = await connect();
		const axelor = meta();
		client.send(textMessage('<action>A</action>', axelor));
		client.send({...textMessage('<action>AB</action>', axelor), selections: [{start: 10, end: 10}]});
		const editor = await waitFor('editor', () => editorFor(axelor));
		await waitFor('B applied', () => editor.document.getText() === '<action>AB</action>');
		await sleep(1000);
		assert.deepEqual(textsOf(client), [], 'no text echoed to the sender');

		await vscode.window.showTextDocument(editor.document);
		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(0), '<!-- mine -->');
		});
		await waitFor('local edit sent', () => textsOf(client).some((message) => message.text === '<!-- mine --><action>AB</action>'));
		client.socket.close();
	});

	test('blocked empty browser text keeps the last non-empty browser text', async () => {
		const client = await connect();
		const axelor = meta();
		client.send(textMessage('<action>keep</action>', axelor));
		const editor = await waitFor('editor', () => editorFor(axelor));
		await waitFor('text', () => editor.document.getText() === '<action>keep</action>');

		client.send(textMessage('', axelor));
		await sleep(500);
		assert.equal(editor.document.getText(), '<action>keep</action>');

		// The browser's last accepted text is still non-empty, so emptying the file locally must not be sent.
		await vscode.window.showTextDocument(editor.document);
		await editor.edit((builder) => {
			builder.delete(new vscode.Range(editor.document.positionAt(0), editor.document.positionAt(editor.document.getText().length)));
		});
		await sleep(1000);
		assert.deepEqual(emptyTexts(client), []);
		await vscode.commands.executeCommand('workbench.action.files.revert');
		client.socket.close();
	});

	test('ping identifies the Axelor bridge and keeps GhostText fields', async () => {
		const response = await fetch(`http://127.0.0.1:${port}/`);
		const body = await response.json() as Record<string, unknown>;
		assert.equal(body.Axelor, true);
		assert.equal(body.ProtocolVersion, 1);
		assert.equal(body.WebSocketPort, port);
	});

	test('ping is readable by the page (CORS), so the userscript can fetch it cross-origin', async () => {
		const response = await fetch(`http://127.0.0.1:${port}/`, {headers: {Origin: allowedOrigin}});
		assert.equal(response.headers.get('access-control-allow-origin'), '*');
	});

	test('listens on the IPv4 loopback address only', async () => {
		const ok = await fetch(`http://127.0.0.1:${port}/`);
		assert.equal(ok.status, 200);
		await assert.rejects(fetch(`http://[::1]:${port}/`), 'not reachable over IPv6 / other interfaces');
	});

	test('rejects unknown origin', async () => {
		const originalWarn = api.ui.showWarningMessage;
		api.ui.showWarningMessage = async () => undefined;
		try {
			const socket = new WebSocket(`ws://127.0.0.1:${port}`, {origin: 'https://evil.com'});
			socket.on('error', () => {/* Expected when the server refuses */});
			await Promise.race([
				new Promise<void>((resolve) => {
					socket.once('close', () => {
						resolve();
					});
				}),
				sleep(5000).then(() => {
					throw new Error('socket from unknown origin was not closed');
				}),
			]);
			assert.equal(socket.readyState, WebSocket.CLOSED);
		} finally {
			api.ui.showWarningMessage = originalWarn;
		}
	});
});
