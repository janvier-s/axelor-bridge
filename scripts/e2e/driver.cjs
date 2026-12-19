// End-to-end driver: runs inside an isolated VS Code extension host (see launch.mjs) and exposes a
// small HTTP control API on 127.0.0.1:$E2E_CONTROL_PORT (loopback only; requests with an Origin
// header, i.e. from any web page, are refused) so a human or agent can perform VS Code
// actions (edit, Cmd+S, close tab, commands, settings) while watching the Axelor page in a browser.
//
//   curl -s localhost:4199 -d '{"op":"tabs"}'
//
// Ops: tabs | text | edit {text|append} | save | close | command {name,args} | config {key,value}
//      | answer {fn,value} (auto-answer the next ui.<fn> call instead of showing it) | log | quit
/* eslint-disable */
const http = require('node:http');
const vscode = require('vscode');

const port = Number(process.env.E2E_CONTROL_PORT || 4199);
const log = [];
const answers = {};

function bridged() {
	return vscode.workspace.textDocuments.filter((d) => d.uri.scheme === 'file' && d.uri.path.includes('/files/'));
}

function target(match) {
	const docs = bridged().filter((d) => !match || d.uri.path.includes(match));
	if (docs.length === 0) throw new Error('no bridged document' + (match ? ` matching ${match}` : ''));
	return docs[docs.length - 1];
}

async function focus(doc) {
	return vscode.window.showTextDocument(doc, {preview: false});
}

function tabs() {
	return vscode.window.tabGroups.all.flatMap((g) => g.tabs.map((t) => ({
		label: t.label,
		kind: t.input instanceof vscode.TabInputTextDiff ? 'diff' : t.input instanceof vscode.TabInputText ? 'text' : 'other',
		uri: t.input?.uri?.toString() ?? `${t.input?.original?.toString()} <-> ${t.input?.modified?.toString()}`,
		dirty: t.isDirty,
		active: t.isActive,
	})));
}

async function handle(cmd) {
	switch (cmd.op) {
		case 'tabs': return tabs();
		case 'text': {
			const d = target(cmd.match);
			return {path: d.uri.fsPath, dirty: d.isDirty, eol: d.eol, text: d.getText()};
		}
		case 'edit': {
			const d = target(cmd.match);
			const editor = await focus(d);
			const edit = new vscode.WorkspaceEdit();
			if (cmd.append !== undefined) {
				edit.insert(d.uri, d.positionAt(d.getText().length), cmd.append);
			} else {
				edit.replace(d.uri, new vscode.Range(0, 0, d.lineCount, 0), cmd.text);
			}
			const ok = await vscode.workspace.applyEdit(edit);
			editor.selection = new vscode.Selection(d.positionAt(0), d.positionAt(0));
			return {ok, text: d.getText()};
		}
		case 'save': {
			// Same command as Cmd+S: a Manual save reason.
			await focus(target(cmd.match));
			await vscode.commands.executeCommand('workbench.action.files.save');
			return {dirty: target(cmd.match).isDirty};
		}
		case 'close': {
			await focus(target(cmd.match));
			await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
			return tabs();
		}
		case 'command': {
			if (cmd.match) await focus(target(cmd.match));
			const result = await vscode.commands.executeCommand(cmd.name, ...(cmd.args || []));
			return {result: result === undefined ? null : String(result)};
		}
		case 'config': {
			await vscode.workspace.getConfiguration('axelorBridge').update(cmd.key, cmd.value, vscode.ConfigurationTarget.Global);
			return {value: vscode.workspace.getConfiguration('axelorBridge').get(cmd.key)};
		}
		case 'answer': {
			(answers[cmd.fn] ||= []).push(cmd.value);
			return answers;
		}
		case 'log': {
			const out = log.splice(0);
			return out;
		}
		default: throw new Error(`unknown op ${cmd.op}`);
	}
}

exports.run = async function run() {
	const extension = vscode.extensions.all.find((e) => e.id.toLowerCase().endsWith('.axelor-bridge'));
	const api = await extension.activate();
	// Record every UI call; answer it only if an answer was queued, otherwise show the real UI.
	for (const fn of Object.keys(api.ui)) {
		const original = api.ui[fn];
		api.ui[fn] = (...args) => {
			const queued = answers[fn]?.length ? answers[fn].shift() : undefined;
			const entry = {at: new Date().toISOString(), fn, args: args.map((a) => (Array.isArray(a) ? a.map((i) => i.label ?? i) : a)), answered: queued};
			log.push(entry);
			if (queued === undefined) return original(...args);
			if (fn === 'showQuickPick') {
				return Promise.resolve(args[0][Number(queued)]);
			}
			return Promise.resolve(queued === null ? undefined : queued);
		};
	}

	await new Promise((resolve) => {
		const server = http.createServer((req, res) => {
			// Only local tools (curl, node) may drive VS Code: browsers always send Origin, so refuse it.
			if (req.headers.origin !== undefined) {
				res.statusCode = 403;
				res.end('{"ok":false,"error":"requests with an Origin header are refused"}\n');
				return;
			}

			let body = '';
			req.on('data', (c) => { body += c; });
			req.on('end', async () => {
				let cmd = {};
				try { cmd = JSON.parse(body || '{}'); } catch {}
				if (cmd.op === 'quit') {
					res.end('{"ok":true}\n');
					server.close();
					resolve();
					return;
				}
				try {
					const result = await handle(cmd);
					res.end(JSON.stringify({ok: true, result}, null, 1) + '\n');
				} catch (error) {
					res.end(JSON.stringify({ok: false, error: String(error && error.stack || error)}) + '\n');
				}
			});
		});
		server.listen(port, '127.0.0.1');
	});
};
