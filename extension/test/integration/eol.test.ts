import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type {AxelorMeta} from '../../../shared/protocol.js';
import {connect, editorFor, meta, sleep, textMessage, waitFor, type Client} from './helpers.js';

/** Own id range: the bridged files of other suites live in the same storage. */
let nextId = 9000;
function eolMeta(): AxelorMeta {
	nextId++;
	return {...meta(), id: nextId, recordName: `action-eol-${nextId}`};
}

const textsOf = (client: Client) => client.received.filter((message) => typeof message.text === 'string' && !message.type);

const CRLF = '<action-script name="x">\r\n  <script/>\r\n</action-script>';
const LF = CRLF.replaceAll('\r\n', '\n');

suite('line endings', () => {
	suiteSetup(async () => {
		const extension = vscode.extensions.all.find((ext) => (ext.packageJSON as {name?: string}).name === 'axelor-bridge');
		assert.ok(extension);
		await extension.activate();
	});

	teardown(async () => {
		await vscode.commands.executeCommand('workbench.action.files.revert');
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
	});

	async function open(text: string, axelor = eolMeta()) {
		const client = await connect();
		client.send(textMessage(text, axelor));
		const editor = await waitFor('editor', () => editorFor(axelor));
		await waitFor('text', () => editor.document.getText().replaceAll('\r\n', '\n') === text.replaceAll('\r\n', '\n'));
		await vscode.window.showTextDocument(editor.document);
		return {client, axelor, editor};
	}

	async function insertAtEnd(editor: vscode.TextEditor, text: string) {
		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(editor.document.getText().length), text);
		});
	}

	test('CRLF text into an LF document: nothing is sent back on connect', async () => {
		// The record's file is already open with LF (an earlier session), then the browser sends CRLF.
		const first = await open(LF);
		assert.equal(first.editor.document.eol, vscode.EndOfLine.LF);
		first.client.socket.close();
		await sleep(300);

		const {client, editor} = await open(CRLF, first.axelor);
		assert.equal(editor.document.eol, vscode.EndOfLine.LF, 'VS Code keeps the document EOL');
		// Moving the cursor triggers the same path as the selection events that follow an apply.
		editor.selection = new vscode.Selection(1, 1, 1, 1);
		await sleep(800);
		assert.deepEqual(textsOf(client), [], 'the converted text is not echoed');

		await insertAtEnd(editor, '\n<!-- local -->');
		const sent = await waitFor('local edit sent', () => textsOf(client)[0]);
		assert.equal(sent.text, `${CRLF}\r\n<!-- local -->`, 'sent with the browser\'s CRLF');
		client.socket.close();
	});

	test('CRLF record in a fresh file: nothing sent back, edits keep CRLF', async () => {
		const {client, editor} = await open(CRLF);
		editor.selection = new vscode.Selection(1, 1, 1, 1);
		await sleep(800);
		assert.deepEqual(textsOf(client), []);

		await insertAtEnd(editor, '\n<!-- local -->');
		const sent = await waitFor('local edit sent', () => textsOf(client)[0]);
		assert.equal(sent.text, `${CRLF}\r\n<!-- local -->`);
		client.socket.close();
	});

	test('LF record is unchanged', async () => {
		const {client, editor} = await open(LF);
		editor.selection = new vscode.Selection(1, 1, 1, 1);
		await sleep(800);
		assert.deepEqual(textsOf(client), []);

		await insertAtEnd(editor, '\n<!-- local -->');
		const sent = await waitFor('local edit sent', () => textsOf(client)[0]);
		assert.equal(sent.text, `${LF}\n<!-- local -->`);
		client.socket.close();
	});
});
