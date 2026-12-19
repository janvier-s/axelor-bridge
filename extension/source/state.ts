import * as vscode from 'vscode';
import {type WebSocket} from 'ws';
import type {AxelorMeta, Message} from '../../shared/protocol.js';
import {type Eol, withEol} from '../../shared/rules.js';

type Uri = string;

/** One bridged file. Several browser clients (tabs) may share it when they edit the same record field. */
export type Field = {
	uri: string;
	/** Path relative to `<globalStorage>/files` (and to the history repo). */
	relPath: string;
	document: vscode.TextDocument;
	sockets: Set<WebSocket>;
	meta?: AxelorMeta;
	/** Last text received from the browser (what the Axelor editor currently holds). */
	lastBrowserText: string;
	/** Text both sides last agreed on (received from or sent to the browser); never resent, so no echoes. */
	lastSyncedText: string;
	/** Line ending of the browser's text; VS Code may hold the document with the other one. */
	browserEol: Eol;
	/** > 0 while a browser edit is being applied, so the resulting change events are not echoed. */
	applying: number;
	/** Set by a revert from disk: the next local send must be confirmed (it would replace the browser's text). */
	revertedPending?: boolean;
	/** True while the confirmation modal is open. */
	confirming?: boolean;
};

/** The document text with the browser's line endings: what is compared with and sent to the browser. */
export function browserText(field: Field, text = field.document.getText()): string {
	return withEol(text, field.browserEol);
}

class State extends Map<Uri, Field> {
	private readonly remove = new vscode.EventEmitter<Uri>();
	private readonly add = new vscode.EventEmitter<Uri>();
	// eslint-disable-next-line @typescript-eslint/member-ordering
	readonly onRemove = this.remove.event;
	// eslint-disable-next-line @typescript-eslint/member-ordering
	readonly onAdd = this.add.event;

	override set(uri: Uri, field: Field) {
		super.set(uri, field);
		this.add.fire(uri);
		return this;
	}

	override delete(uri: Uri) {
		const field = this.get(uri);
		const removed = super.delete(uri);
		if (field) {
			// Closing only drops the connection; nothing is ever sent to the browser on close.
			for (const socket of field.sockets) {
				socket.close();
			}

			field.sockets.clear();
		}

		if (removed) {
			this.remove.fire(uri);
		}

		return removed;
	}

	override clear() {
		for (const uri of [...this.keys()]) {
			this.delete(uri);
		}
	}

	byRelPath(relPath: string): Field | undefined {
		for (const field of this.values()) {
			if (field.relPath === relPath) {
				return field;
			}
		}

		return undefined;
	}
}

export const documents = new State();

/** Sends `msg` to every browser client connected to `relPath` (optionally except one). */
export function sendToBrowser(relPath: string, msg: Message, except?: WebSocket): void {
	const field = documents.byRelPath(relPath);
	if (!field) {
		return;
	}

	const data = JSON.stringify(msg);
	for (const socket of field.sockets) {
		if (socket !== except && socket.readyState === socket.OPEN) {
			socket.send(data);
		}
	}
}
