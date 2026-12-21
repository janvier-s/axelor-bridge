import process from 'node:process';
import * as vscode from 'vscode';
import WebSocket from 'ws';
import type {AxelorMeta} from '../../../shared/protocol.js';

export const port = Number(process.env.AXELOR_BRIDGE_TEST_PORT ?? 4101);
export const allowedOrigin = 'http://localhost:8080';

export const sleep = async (ms: number) => new Promise((resolve) => {
	setTimeout(resolve, ms);
});

export async function waitFor<T>(what: string, probe: () => T | undefined, timeout = 10_000): Promise<T> {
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

export type Client = {
	socket: WebSocket;
	received: Array<Record<string, unknown>>;
	closed: Promise<void>;
	send(message: unknown): void;
};

export async function connect(origin = allowedOrigin): Promise<Client> {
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

let nextId = 5000;
export function meta(): AxelorMeta {
	nextId++;
	return {
		origin: allowedOrigin,
		model: 'com.axelor.meta.db.MetaAction',
		id: nextId,
		field: 'xml',
		version: 1,
		language: 'xml',
		recordName: `action-axelor-${nextId}`,
	};
}

export const textMessage = (text: string, axelor?: AxelorMeta) => ({
	title: 'Axelor',
	url: 'localhost',
	syntax: '',
	text,
	selections: [{start: 0, end: 0}],
	axelor,
});

/** Editor showing a bridged file whose name contains the record id (`<id>-<recordName>.<field>.<ext>`). */
export function editorFor(axelor: AxelorMeta): vscode.TextEditor | undefined {
	return vscode.window.visibleTextEditors.find((editor) =>
		editor.document.uri.scheme === 'file'
		&& editor.document.uri.path.endsWith(`/${axelor.id}-${axelor.recordName}.${axelor.field}.${axelor.language}`));
}

export const typed = (client: Client, type: string) => client.received.filter((message) => message.type === type);
