import * as assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import * as http from 'node:http';
import * as net from 'node:net';
import {join} from 'node:path';
import process from 'node:process';
import * as vscode from 'vscode';
import WebSocket from 'ws';
import type {TestApi, Ui} from '../../source/axelor.js';
import {History} from '../../source/history.js';
import {recordRelPath} from '../../source/naming.js';
import {connect, editorFor, meta, port, sleep, textMessage, typed, waitFor} from './helpers.js';

/**
 * UI that would block or need a human (warnings, modals, QuickPicks) goes through the `ui` object the
 * extension returns from `activate()` in test mode; each test swaps in stubs and records the calls.
 */
suite('axelor', () => {
	let api: TestApi;
	let original: Ui;
	let calls: Array<{kind: string; message: string; items: string[]}>;
	let storage = '';

	suiteSetup(async () => {
		const extension = vscode.extensions.all.find((ext) => (ext.packageJSON as {name?: string}).name === 'axelor-bridge');
		assert.ok(extension, 'extension under test is loaded');
		api = await extension.activate() as TestApi;
		assert.ok(api?.ui, 'extension exposes its UI hooks in test mode');
		original = {...api.ui};
		const userData = process.env.AXELOR_BRIDGE_TEST_USER_DATA;
		assert.ok(userData, 'user data dir is known');
		storage = join(userData, 'User', 'globalStorage', extension.id.toLowerCase());
	});

	setup(() => {
		calls = [];
		api.ui.showWarningMessage = async (message, ...items) => {
			calls.push({kind: 'warning', message, items});
			return undefined;
		};

		api.ui.showModalWarning = async (message, ...items) => {
			calls.push({kind: 'modal', message, items});
			return undefined;
		};

		api.ui.showErrorMessage = async (message) => {
			calls.push({kind: 'error', message, items: []});
			return undefined;
		};
	});

	teardown(async () => {
		Object.assign(api.ui, original);
		await vscode.workspace.getConfiguration('axelorBridge').update('saveToAxelor', undefined, vscode.ConfigurationTarget.Global);
		await vscode.workspace.getConfiguration('axelorBridge').update('allowedOrigins', undefined, vscode.ConfigurationTarget.Global);
		await vscode.workspace.getConfiguration('files').update('autoSave', undefined, vscode.ConfigurationTarget.Global);
		await vscode.workspace.getConfiguration('files').update('autoSaveDelay', undefined, vscode.ConfigurationTarget.Global);
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
	});

	async function open(text: string) {
		const client = await connect();
		const axelor = meta();
		client.send(textMessage(text, axelor));
		const editor = await waitFor('editor', () => editorFor(axelor));
		await waitFor('text', () => editor.document.getText() === text);
		await vscode.window.showTextDocument(editor.document);
		return {client, axelor, editor};
	}

	test('XML syntax selects the embedded languages only for bridged files', async () => {
		const client = await connect();
		try {
			const axelor = {...meta(), language: 'javascript'};
			const text = '<script language="js"><![CDATA[const x = 1;]]></script>\n<domain><![CDATA[self.]]></domain>';
			client.send({...textMessage(text, axelor), syntax: 'xml', assistance: true});
			await waitFor('bridge ready', () => typed(client, 'config')[0]);
			const editor = await waitFor('editor', () => editorFor({...axelor, language: 'js'}));
			assert.equal(editor.document.languageId, 'axelor-xml');
			assert.equal(editor.document.getText(), text);
			const pos = editor.document.positionAt(text.indexOf('self.') + 5);
			const pending = vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', editor.document.uri, pos);
			const request = await waitFor('domain completion', () => typed(client, 'assist').find(m => m.op === 'complete'));
			client.send({type: 'assisted', id: request.id, items: [{label: 'amount', kind: 'Field', insertText: 'amount', start: pos.character, end: pos.character}]});
			assert.ok((await pending).items.some(item => item.label === 'amount'));
			const plain = await vscode.workspace.openTextDocument({language: 'xml', content: text});
			assert.equal(plain.languageId, 'xml');
		} finally {
			client.socket.close();
		}
	});

	test('VS Code tokenizes mixed CDATA and returns to XML after each block', async () => {
		// The token capture command infers language from the filename, ignoring open editors.
		const files = vscode.workspace.getConfiguration('files');
		const original = files.inspect('associations')?.globalValue;
		const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders![0].uri, 'mixed.axsample');
		try {
			await files.update('associations', {'*.axsample': 'axelor-xml'}, vscode.ConfigurationTarget.Global);
			await fs.writeFile(uri.fsPath, [
				'<action-view model="org.test.Person">',
				'<x:domain><![CDATA[SELECT p FROM Person p WHERE p.name = :name]]></x:domain>',
				'<script language="js"><![CDATA[const x = 1; // comment]]></script>',
				"<script type='text'\n language='JavaScript'><![CDATA[let text = 'ok';]]></script>",
				'<script language="groovy"><![CDATA[def answer = 42]]></script>',
				'<script data-language="js"><![CDATA[plain]]></script>',
				'<label><![CDATA[plain]]></label></action-view>',
			].join('\n'));
			const tokens = await vscode.commands.executeCommand<Array<{c: string; t: string}>>('_workbench.captureSyntaxTokens', uri);
			for (const [word, scope] of [['SELECT', 'keyword.control.jpql'], [':name', 'variable.parameter.jpql'],
				['const', 'storage.type.js'], ['let', 'storage.type.js'], ['def', 'storage.type.def.groovy'], ['label', 'entity.name.tag']]) {
				assert.ok(tokens.some(t => t.c === word && t.t.includes(scope)), word);
			}
			assert.ok(!tokens.some(t => t.c.includes('plain') && t.t.includes('meta.embedded')));
		} finally {
			await files.update('associations', original, vscode.ConfigurationTarget.Global);
		}
	});

	async function setSaveToAxelor(value: boolean) {
		await vscode.workspace.getConfiguration('axelorBridge').update('saveToAxelor', value, vscode.ConfigurationTarget.Global);
	}

	test('remote version shows warning and snapshots', async () => {
		const {client, axelor} = await open('<action>mine</action>');
		const updatedOn = '2026-12-19T10:15:00Z';
		client.send({type: 'remoteVersion', version: 2, updatedBy: 'Alice', updatedOn, serverText: '<action>theirs</action>'});

		const warning = await waitFor('warning', () => calls.find((call) => call.kind === 'warning'));
		assert.equal(warning.message, `Alice a enregistré cette fiche le ${new Date(updatedOn).toLocaleString()}`);
		assert.deepEqual(warning.items, ['Afficher le diff', 'Recharger et appliquer']);

		const history = new History(join(storage, 'history'));
		const relPath = recordRelPath(axelor);
		const entries = await history.list(relPath);
		assert.ok(entries[0]?.message.startsWith('remote-save'), 'remote-save snapshot');
		assert.ok(entries[0].message.includes('v2'));
		assert.equal(await history.read(relPath, entries[0].oid), '<action>theirs</action>');
		client.socket.close();
	});

	test('a failed Reload & apply (no reloaded reply) does not stop the warning for the next remote version', async () => {
		const {client} = await open('<action>mine</action>');
		api.ui.showWarningMessage = async (message, ...items) => {
			calls.push({kind: 'warning', message, items});
			return 'Recharger et appliquer';
		};

		client.send({type: 'remoteVersion', version: 2, updatedBy: 'Alice', updatedOn: '2026-12-19T10:15:00Z', serverText: '<action>theirs</action>'});
		await waitFor('reloadAndApply sent', () => typed(client, 'reloadAndApply').length === 1);
		// The browser gave up (toast in the page): no `reloaded`. Then Alice saves again.
		client.send({type: 'remoteVersion', version: 3, updatedBy: 'Alice', updatedOn: '2026-12-19T10:16:00Z', serverText: '<action>theirs 2</action>'});
		await waitFor('second warning', () => calls.filter((call) => call.kind === 'warning').length === 2);
		await waitFor('second reloadAndApply', () => typed(client, 'reloadAndApply').length === 2);
		client.socket.close();
	});

	test('save disabled sends nothing', async () => {
		const {client, editor} = await open('<action>off</action>');
		assert.equal(vscode.workspace.getConfiguration('axelorBridge').get('saveToAxelor'), false);
		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(0), '<!-- x -->');
		});
		await waitFor('edit sent', () => client.received.some((message) => message.text === '<!-- x --><action>off</action>'));
		await sleep(300);
		const before = client.received.length;

		await vscode.commands.executeCommand('workbench.action.files.save');
		await sleep(1000);
		assert.equal(client.received.length, before, 'Cmd+S sends nothing when saveToAxelor is off');
		assert.deepEqual(typed(client, 'save'), []);
		client.socket.close();
	});

	test('save enabled sends save', async () => {
		const {client, editor} = await open('<action>on</action>');
		await setSaveToAxelor(true);
		await waitFor('config pushed', () => typed(client, 'config').some((message) => message.saveToAxelor === true));
		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(0), '<!-- y -->');
		});
		await vscode.commands.executeCommand('workbench.action.files.save');
		await waitFor('save sent', () => typed(client, 'save').length === 1);

		// The edited text reaches the browser before the save request.
		const textIndex = client.received.findIndex((message) => message.text === '<!-- y --><action>on</action>');
		const saveIndex = client.received.findIndex((message) => message.type === 'save');
		assert.ok(textIndex !== -1 && textIndex < saveIndex, 'text sent before save');
		client.socket.close();
	});

	test('empty save blocked', async () => {
		const {client, editor} = await open('<action>keep</action>');
		await setSaveToAxelor(true);
		await editor.edit((builder) => {
			builder.delete(new vscode.Range(editor.document.positionAt(0), editor.document.positionAt(editor.document.getText().length)));
		});
		await vscode.commands.executeCommand('workbench.action.files.save');
		await waitFor('error shown', () => calls.some((call) => call.kind === 'error'));
		await sleep(500);
		assert.deepEqual(typed(client, 'save'), []);
		assert.deepEqual(client.received.filter((message) => message.text === ''), []);
		client.socket.close();
	});

	test('large removal save needs the modal', async () => {
		const long = `<action>${'z'.repeat(100)}</action>`;
		const {client, editor} = await open(long);
		await setSaveToAxelor(true);
		await editor.edit((builder) => {
			builder.replace(new vscode.Range(editor.document.positionAt(0), editor.document.positionAt(long.length)), '<a/>');
		});
		await vscode.commands.executeCommand('workbench.action.files.save');
		const modal = await waitFor('modal', () => calls.find((call) => call.kind === 'modal'));
		assert.equal(modal.message, 'Cela supprime plus de la moitié du code. Enregistrer quand même dans Axelor ?');
		await sleep(500);
		assert.deepEqual(typed(client, 'save'), [], 'declined modal sends no save');
		client.socket.close();
	});

	test('conflict result opens diff', async () => {
		const {client, editor} = await open('<action>mine</action>');
		client.send({type: 'saveResult', ok: false, error: 'conflict', serverText: '<action>server</action>'});
		const diff = await waitFor('diff editor', () => vscode.window.tabGroups.all
			.flatMap((group) => group.tabs)
			.map((tab) => tab.input)
			.find((input): input is vscode.TabInputTextDiff => input instanceof vscode.TabInputTextDiff));
		assert.equal(diff.modified.toString(), editor.document.uri.toString());
		const left = await vscode.workspace.openTextDocument(diff.original);
		assert.equal(left.getText(), '<action>server</action>');
		const warning = await waitFor('reload offer', () => calls.find((call) => call.kind === 'warning'));
		assert.ok(warning.items.includes('Recharger et appliquer'));
		client.socket.close();
	});

	test('reloaded text becomes the baseline for save-to-Axelor', async () => {
		const {client, editor} = await open('<action>a</action>');
		await setSaveToAxelor(true);
		await vscode.commands.executeCommand('axelorBridge.reloadAndApply');
		await waitFor('reloadAndApply', () => typed(client, 'reloadAndApply')[0]);
		// The browser reloaded the record and now holds a much longer server text.
		const reloaded = `<action>${'r'.repeat(300)}</action>`;
		client.send({type: 'reloaded', version: 3, text: reloaded});
		await sleep(300);

		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(0), ' ');
		});
		await vscode.commands.executeCommand('workbench.action.files.save');
		const modal = await waitFor('modal against reloaded text', () => calls.find((call) => call.kind === 'modal'));
		assert.equal(modal.message, 'Cela supprime plus de la moitié du code. Enregistrer quand même dans Axelor ?');
		await sleep(300);
		assert.deepEqual(typed(client, 'save'), []);
		client.socket.close();
	});

	test('known version never goes backwards', async () => {
		const {client, axelor} = await open('<action>v</action>');
		client.send({type: 'saveResult', ok: true, version: 6, serverText: '<action>v</action>'});
		await sleep(300);
		// A text message still carrying the older form version must not lower the known version.
		client.send(textMessage('<action>v2</action>', {...axelor, version: 5}));
		await sleep(300);
		client.send({type: 'remoteVersion', version: 6, updatedBy: 'Me', updatedOn: '2026-12-19T10:00:00Z', serverText: '<action>v2</action>'});
		await sleep(800);
		assert.deepEqual(calls.filter((call) => call.kind === 'warning'), [], 'our own save is not reported as a remote one');
		client.socket.close();
	});

	test('auto-save never saves to Axelor', async () => {
		const {client, editor} = await open('<action>auto</action>');
		await setSaveToAxelor(true);
		await vscode.workspace.getConfiguration('files').update('autoSaveDelay', 100, vscode.ConfigurationTarget.Global);
		await vscode.workspace.getConfiguration('files').update('autoSave', 'afterDelay', vscode.ConfigurationTarget.Global);
		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(0), '<!-- auto -->');
		});
		await waitFor('auto-saved', () => !editor.document.isDirty);
		await sleep(800);
		assert.deepEqual(typed(client, 'save'), [], 'auto-save sends no save');
		client.socket.close();
	});

	test('confirm declined resets sync without resending', async () => {
		const long = `<action>${'d'.repeat(100)}</action>`;
		const {client, editor} = await open(long);
		await editor.edit((builder) => {
			builder.replace(new vscode.Range(editor.document.positionAt(0), editor.document.positionAt(long.length)), '<d/>');
		});
		await waitFor('short text sent', () => client.received.some((message) => message.text === '<d/>'));
		const before = client.received.length;

		client.send({type: 'confirmDeclined'});
		const warning = await waitFor('declined warning', () => calls.find((call) => call.kind === 'warning'));
		assert.equal(warning.message, 'Axelor a conservé son texte ; ce fichier diffère désormais du navigateur. Utilisez « Recharger et appliquer » pour l\'envoyer, ou modifiez-le pour continuer.');
		await sleep(500);
		assert.equal(client.received.length, before, 'nothing is resent automatically');

		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(0), '<!-- next -->');
		});
		await waitFor('next edit sent', () => client.received.some((message) => message.text === '<!-- next --><d/>'));
		client.socket.close();
	});

	/** The `open` snapshot is written in the background; wait for it before picking it. */
	async function waitForOpenSnapshot(axelor: ReturnType<typeof meta>) {
		const history = new History(join(storage, 'history'));
		const relPath = recordRelPath(axelor);
		const end = Date.now() + 10_000;
		while (Date.now() < end) {
			// eslint-disable-next-line no-await-in-loop
			if ((await history.list(relPath)).some((entry) => entry.message.startsWith('open'))) {
				return;
			}

			// eslint-disable-next-line no-await-in-loop
			await sleep(50);
		}

		throw new Error('Timed out waiting for the open snapshot');
	}

	test('restore sends reloadAndApply with snapshot text', async () => {
		const {client, editor, axelor} = await open('<action>snapshot</action>');
		await waitForOpenSnapshot(axelor);
		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(0), '<!-- later -->');
		});
		api.ui.showQuickPick = async (items) => items.find((item) => item.label.startsWith('open'));
		await vscode.commands.executeCommand('axelorBridge.restoreSnapshot');
		const message = await waitFor('reloadAndApply', () => typed(client, 'reloadAndApply')[0]);
		assert.equal(message.text, '<action>snapshot</action>');

		// The next local edit builds on the restored text, not on the text before the restore.
		await vscode.window.showTextDocument(editor.document);
		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(0), '<!-- next -->');
		});
		const sent = await waitFor('next edit sent', () => client.received.find((message) => !message.type && typeof message.text === 'string' && message.text.includes('<!-- next -->')));
		assert.equal(sent.text, '<!-- next --><action>snapshot</action>');
		client.socket.close();
	});

	test('restore puts the snapshot in the file; the next save does not send the old text back', async () => {
		const {client, editor, axelor} = await open('<action>restore me</action>');
		await waitForOpenSnapshot(axelor);
		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(0), '<!-- old -->');
		});
		await waitFor('edit sent', () => client.received.some((message) => message.text === '<!-- old --><action>restore me</action>'));
		await setSaveToAxelor(true);
		await waitFor('config pushed', () => typed(client, 'config').some((message) => message.saveToAxelor === true));

		api.ui.showQuickPick = async (items) => items.find((item) => item.label.startsWith('open'));
		await vscode.commands.executeCommand('axelorBridge.restoreSnapshot');
		await waitFor('reloadAndApply', () => typed(client, 'reloadAndApply')[0]);
		assert.equal(editor.document.getText(), '<action>restore me</action>');

		const before = client.received.length;
		await vscode.window.showTextDocument(editor.document);
		await vscode.commands.executeCommand('workbench.action.files.save');
		await waitFor('save sent', () => typed(client, 'save').length === 1);
		const texts = client.received.slice(before).filter((message) => typeof message.text === 'string' && !message.type);
		assert.deepEqual(texts, [], 'the old text is not sent back');
		client.socket.close();
	});

	test('revert from disk sends nothing to the browser and warns', async () => {
		const {client, editor, axelor} = await open('<action>disk</action>');
		await waitFor('config', () => typed(client, 'config').length > 0);
		// Browser edits leave the file unsaved: the disk still holds the first text.
		client.send(textMessage('<action>browser</action>', axelor));
		await waitFor('browser text', () => editor.document.getText() === '<action>browser</action>');
		assert.ok(editor.document.isDirty);
		await sleep(300);
		const before = client.received.length;

		await vscode.window.showTextDocument(editor.document);
		await vscode.commands.executeCommand('workbench.action.files.revert');
		await waitFor('reverted', () => editor.document.getText() === '<action>disk</action>');
		const warning = await waitFor('revert warning', () => calls.find((call) => call.kind === 'warning'));
		assert.equal(warning.message, 'Axelor Bridge : fichier restauré depuis le disque ; le texte du navigateur a été sauvegardé dans l\'historique. La prochaine modification demandera confirmation avant de le remplacer. Utilisez « Recharger et appliquer » pour l\'envoyer volontairement.');
		assert.deepEqual(warning.items, ['Recharger et appliquer']);
		// Selection events after the revert must not send the disk text either.
		editor.selection = new vscode.Selection(0, 1, 0, 1);
		await sleep(800);
		assert.deepEqual(client.received.slice(before), [], 'nothing is sent after a revert');
		client.socket.close();
	});

	test('after a revert the browser text is snapshotted and the next edit asks before sending', async () => {
		const longText = `<action>${'browser text '.repeat(40)}</action>`;
		const {client, editor, axelor} = await open('<action>disk</action>');
		const relPath = recordRelPath(axelor);
		await waitFor('config', () => typed(client, 'config').length > 0);
		client.send(textMessage(longText, axelor));
		await waitFor('browser text', () => editor.document.getText() === longText);
		await sleep(300);
		const before = client.received.length;

		await vscode.window.showTextDocument(editor.document);
		await vscode.commands.executeCommand('workbench.action.files.revert');
		await waitFor('reverted', () => editor.document.getText() === '<action>disk</action>');
		await waitFor('revert warning', () => calls.find((call) => call.kind === 'warning'));
		await sleep(500);
		assert.deepEqual(client.received.slice(before), [], 'nothing is sent by the revert');
		const history = new History(join(storage, 'history'));
		const entries = await history.list(relPath);
		const destructive = entries.filter((entry) => entry.message.startsWith('before-destructive'));
		assert.ok(destructive.length > 0, 'a before-destructive snapshot exists');
		const texts = await Promise.all(destructive.map(async (entry) => history.read(relPath, entry.oid)));
		assert.ok(texts.includes(longText), 'the browser text is in the history');

		let answer = 'Annuler';
		api.ui.showModalWarning = async (message, ...items) => {
			calls.push({kind: 'modal', message, items});
			return answer;
		};

		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(0), '<!-- x -->');
		});
		const modal = await waitFor('confirmation modal', () => calls.find((call) => call.kind === 'modal'));
		assert.deepEqual(modal.items, ['Envoyer', 'Annuler']);
		await sleep(500);
		assert.deepEqual(client.received.slice(before), [], 'declining sends nothing');

		answer = 'Envoyer';
		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(0), '<!-- y -->');
		});
		await waitFor('text sent after confirming', () => client.received.slice(before).some((message) => message.text === '<!-- y --><!-- x --><action>disk</action>'));
		client.socket.close();
	});

	test('undo and redo back to the saved text still sync', async () => {
		const {client, editor} = await open('<action>u</action>');
		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(0), '<!-- u -->');
		});
		await waitFor('edit sent', () => client.received.some((message) => message.text === '<!-- u --><action>u</action>'));
		const before = client.received.length;
		await vscode.commands.executeCommand('undo');
		await waitFor('undo sent', () => client.received.slice(before).some((message) => message.text === '<action>u</action>'));
		assert.equal(editor.document.isDirty, false);
		await vscode.commands.executeCommand('redo');
		await waitFor('redo sent', () => client.received.slice(before).some((message) => message.text === '<!-- u --><action>u</action>'));
		assert.deepEqual(calls.filter((call) => call.kind === 'warning'), []);
		client.socket.close();
	});

	test('reconnecting over local changes snapshots them before applying the browser text', async () => {
		const {client, editor, axelor} = await open('<action>first</action>');
		await waitForOpenSnapshot(axelor);
		client.socket.close();
		await client.closed;
		await sleep(300);
		await editor.edit((builder) => {
			builder.insert(editor.document.positionAt(0), '<!-- offline -->');
		});

		const again = await connect();
		again.send(textMessage('<action>first</action>', axelor));
		await waitFor('browser text applied', () => editor.document.getText() === '<action>first</action>');
		const history = new History(join(storage, 'history'));
		const relPath = recordRelPath(axelor);
		const entries = await history.list(relPath);
		const kept = entries.find((entry) => entry.message.startsWith('before-destructive'));
		assert.ok(kept, 'before-destructive snapshot of the local text');
		assert.equal(await history.read(relPath, kept.oid), '<!-- offline --><action>first</action>');
		again.socket.close();
	});

	test('Reload & apply tells the user the Axelor form will be reloaded', async () => {
		const {client} = await open('<action>reload</action>');
		const statuses: string[] = [];
		api.ui.setStatusBarMessage = (text) => {
			statuses.push(text);
		};

		await vscode.commands.executeCommand('axelorBridge.reloadAndApply');
		await waitFor('reloadAndApply', () => typed(client, 'reloadAndApply')[0]);
		assert.ok(statuses.some((text) => text.includes('Rechargement du formulaire Axelor')), statuses.join('|'));
		client.socket.close();
	});

	test('connected document offers snippets, hover and local definitions', async () => {
		const client = await connect();
		const info = {...meta(), language: 'groovy'};
		client.send({...textMessage('def person = __user__\nperson.', info), assistance: true});
		const editor = await waitFor('connected', () => editorFor(info));
		const uri = editor.document.uri;
		const pending = vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', uri, new vscode.Position(1, 7));
		const request = await waitFor('completion', () => typed(client, 'assist').find(m => m.op === 'complete'), 3000);
		client.send({type: 'assisted', id: request.id, items: [{label: 'getTeam', kind: 'Method', insertText: 'getTeam()', snippet: true, start: 7, end: 7}]});
		const result = await pending;
		assert.ok(result.items.some(item => item.label === 'getTeam' && item.insertText instanceof vscode.SnippetString));
		const hover = vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', uri, new vscode.Position(0, 15));
		const other = await waitFor('hover', () => typed(client, 'assist').find(m => m.op === 'hover'), 3000);
		client.send({type: 'assisted', id: other.id, items: [{label: 'Utilisateur connecté'}]});
		const help = (await hover).flatMap(h => h.contents).map(c => typeof c === 'string' ? c : c.value).join(' ');
		assert.ok(help.includes('Utilisateur') && help.includes('connecté'), help);
		const targets = await vscode.commands.executeCommand<vscode.Location[]>('vscode.executeDefinitionProvider', uri, new vscode.Position(1, 2));
		assert.ok(targets.some(t => t.range.start.line === 0 && t.range.start.character === 4));
		client.socket.close();
	});

	test('ignores a reply to an older document version', async () => {
		const client = await connect();
		const info = meta();
		client.send({...textMessage('<form/>', info), assistance: true});
		const editor = await waitFor('connected', () => editorFor(info));
		const pending = vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', editor.document.uri, new vscode.Position(0, 1));
		const question = await waitFor('completion', () => typed(client, 'assist').find(m => m.op === 'complete'), 3000);
		await editor.edit(builder => builder.insert(new vscode.Position(0, 1), 'a'));
		client.send({type: 'assisted', id: question.id, items: [{label: 'obsolete', start: 1, end: 1}]});
		assert.ok(!(await pending)?.items.some(i => i.label === 'obsolete'));
		client.socket.close();
	});

	test('preview uses one connection and displays only the chosen values', async () => {
		const client = await connect();
		const info = meta();
		client.send({...textMessage('<form/>', info), assistance: true});
		await waitFor('bridge ready', () => typed(client, 'config')[0]);
		await waitFor('active editor', () => editorFor(info) && vscode.window.activeTextEditor === editorFor(info));
		const shown: string[][] = [];
		api.ui.showQuickPick = async (items) => {
			shown.push(items.map(i => i.label));
			return items.at(-1);
		};
		const pending = vscode.commands.executeCommand('axelorBridge.preview');
		for (const [op, label] of [['models', 'org.test.Person'], ['fields', 'amount'], ['preview', '1']]) {
			const question = await waitFor(op, () => typed(client, 'assist').find(m => m.op === op), 3000);
			if (op === 'preview') assert.equal(question.key, 'amount');
			client.send({type: 'assisted', id: question.id, items: [{label, detail: '7'}]});
		}
		await pending;
		assert.equal(shown[2][0], '1');
		client.socket.close();
	});

	test('transfer waits for an opening file and for the disconnected tab to close', async () => {
		const client = await connect();
		const info = meta();
		const release = () => fetch('http://127.0.0.1:' + port + '/transfer', {method: 'POST', headers: {'X-Axelor-Bridge': 'transfer'}});
		const originalWrite = fs.writeFile;
		let unblock!: () => void;
		const paused = new Promise<void>(resolve => { unblock = resolve; });
		let writing = false;
		fs.writeFile = async (path, data, options) => {
			if (String(path).includes(info.recordName)) {
				writing = true;
				await paused;
			}
			return originalWrite(path, data, options);
		};
		try {
			client.send(textMessage('<form/>', info));
			await waitFor('opening file', () => writing, 3000);
			client.socket.close();
			await client.closed;
			await sleep(100);
			assert.equal((await release()).status, 409);
			unblock();
			await waitFor('disconnected tab', () => editorFor(info));
			assert.equal((await release()).status, 409);
		} finally {
			unblock();
			fs.writeFile = originalWrite;
			client.socket.close();
		}
	});

	test('window transfer refuses browsers and busy sessions, then releases an idle port', async () => {
		const url = 'http://127.0.0.1:' + port + '/transfer';
		const release = (headers = {}) => fetch(url, {method: 'POST', headers: {'X-Axelor-Bridge': 'transfer', ...headers}});
		assert.equal((await release({Origin: 'http://localhost:8080'})).status, 403);
		const client = await connect();
		assert.equal((await release()).status, 409);
		client.socket.close();
		await client.closed;
		assert.equal((await release()).status, 204);
		await vscode.commands.executeCommand('axelorBridge.takeServer');
		assert.equal((await fetch(url)).status, 200);
	});

	test('recognises a peer on startup and takes over only on request', async () => {
		await vscode.commands.executeCommand('axelorBridge.stopServer');
		const owner = http.createServer((request, response) => {
			if (request.method === 'POST' && request.url === '/transfer' && request.headers['x-axelor-bridge'] === 'transfer') {
				owner.close();
				response.writeHead(204, {Connection: 'close'}).end();
				return;
			}

			response.writeHead(200, {'Content-Type': 'application/json'});
			response.end(JSON.stringify({Axelor: true, ProtocolVersion: 1, WebSocketPort: port, transfer: true}));
		});
		await new Promise<void>(resolve => owner.listen(port, '127.0.0.1', resolve));
		try {
			await vscode.commands.executeCommand('axelorBridge.startServer');
			assert.equal(calls.length, 0);
			assert.ok(owner.listening);
			await vscode.commands.executeCommand('axelorBridge.takeServer');
			assert.ok(!owner.listening);
			const client = await connect();
			client.socket.close();
		} finally {
			if (owner.listening) owner.close();
		}
	});

	test('port in use shows an error naming the port and the setting', async () => {
		await vscode.commands.executeCommand('axelorBridge.stopServer');
		const blocker = net.createServer(socket => socket.resume());
		// The stopped server may need a moment to release the port.
		for (let attempt = 0; ; attempt++) {
			try {
				// eslint-disable-next-line no-await-in-loop
				await new Promise<void>((resolve, reject) => {
					blocker.once('error', reject);
					blocker.listen(port, '127.0.0.1', () => {
						blocker.off('error', reject);
						resolve();
					});
				});
				break;
			} catch (error) {
				if (attempt > 20) {
					throw error;
				}

				// eslint-disable-next-line no-await-in-loop
				await sleep(100);
			}
		}

		try {
			await vscode.commands.executeCommand('axelorBridge.startServer');
			const error = await waitFor('port error', () => calls.find((call) => call.kind === 'error'));
			assert.ok(error.message.includes(String(port)) && error.message.includes('axelorBridge.serverPort') && !error.message.includes('GhostText'));
		} finally {
			await new Promise((resolve) => {
				blocker.close(resolve);
			});
			await vscode.commands.executeCommand('axelorBridge.startServer');
		}

		const end = Date.now() + 10_000;
		for (;;) {
			try {
				// eslint-disable-next-line no-await-in-loop
				const response = await fetch(`http://127.0.0.1:${port}/`);
				if (response.ok) {
					break;
				}
			} catch (error) {
				if (Date.now() > end) {
					throw error;
				}
			}

			// eslint-disable-next-line no-await-in-loop
			await sleep(100);
		}
	});

	test('unknown origin can be approved in one click and buffers the first message', async () => {
		const origin = 'https://erp.example.com';
		api.ui.showWarningMessage = async (message, ...items) => {
			calls.push({kind: 'warning', message, items});
			await sleep(100);
			return 'Autoriser';
		};

		const client = await connect(origin);
		const axelor = {...meta(), origin};
		client.send(textMessage('<action>approved</action>', axelor));
		const editor = await waitFor('editor after approval', () => editorFor(axelor));
		await waitFor('buffered text applied', () => editor.document.getText() === '<action>approved</action>');
		assert.equal(calls.length, 1);
		assert.ok(calls[0]!.items.includes('Autoriser'));
		assert.ok(calls[0]!.items.includes('Autoriser https://*.example.com'));
		const saved = vscode.workspace.getConfiguration('axelorBridge').get<string[]>('allowedOrigins', []);
		assert.ok(saved.includes(origin), `expected ${origin} in ${JSON.stringify(saved)}`);
		client.socket.close();
	});

	test('wildcard approval covers sibling subdomains without prompting again', async () => {
		const firstOrigin = 'https://prod.erp.example.com';
		const siblingOrigin = 'https://staging.erp.example.com';
		api.ui.showWarningMessage = async (message, ...items) => {
			calls.push({kind: 'warning', message, items});
			return 'Autoriser https://*.erp.example.com';
		};

		const first = await connect(firstOrigin);
		const axelor1 = {...meta(), origin: firstOrigin};
		first.send(textMessage('<action>prod</action>', axelor1));
		await waitFor('prod editor', () => editorFor(axelor1));
		first.socket.close();

		const sibling = await connect(siblingOrigin);
		const axelor2 = {...meta(), origin: siblingOrigin};
		sibling.send(textMessage('<action>staging</action>', axelor2));
		await waitFor('staging editor', () => editorFor(axelor2));
		assert.equal(calls.length, 1, 'no second prompt for sibling subdomain');
		sibling.socket.close();
	});

	test('refused origin closes with 4003 and is not prompted again until config changes', async () => {
		const origin = 'https://denied.example.com';
		api.ui.showWarningMessage = async (message, ...items) => {
			calls.push({kind: 'warning', message, items});
			return 'Refuser';
		};

		const closeCodeFor = async () => new Promise<number>((resolve, reject) => {
			const socket = new WebSocket(`ws://127.0.0.1:${port}`, {origin});
			const timer = setTimeout(() => {
				socket.terminate();
				reject(new Error('timed out waiting for close'));
			}, 5000);
			socket.on('error', () => {/* Expected when refused */});
			socket.once('close', (code) => {
				clearTimeout(timer);
				resolve(code);
			});
		});

		assert.equal(await closeCodeFor(), 4003);
		assert.equal(calls.length, 1);

		assert.equal(await closeCodeFor(), 4003);
		assert.equal(calls.length, 1, 'refused origin does not re-prompt');
	});

	test('chrome-extension origin connects without any prompt or allowlist entry', async () => {
		const origin = 'chrome-extension://abcdefghijklmnop';
		const client = await connect(origin);
		const axelor = {...meta(), origin: 'https://any-axelor.example.org'};
		client.send(textMessage('<action>ext</action>', axelor));
		const editor = await waitFor('editor from extension', () => editorFor(axelor));
		await waitFor('text from extension', () => editor.document.getText() === '<action>ext</action>');
		assert.equal(calls.length, 0);
		client.socket.close();
	});
});
