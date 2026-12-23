import {
	parseMessage, type AxelorMeta, type BrowserMessage, type Selection, type TextMessage, type VsCodeMessage,
} from '../../shared/protocol.js';
import {checkChange, sameText} from '../../shared/rules.js';
import {
	clickToolbar, clickToolbarAsync, detectLanguage, dialogButton, dialogText, type EditorInfo, editorInfo, fetchRecord, fetchRecordFields,
	findEditors, isConflictDialog, isDiscardChangesDialog, matchField, openDialogs, parseHash, type RecordData, resolveModel, toolbarButton, toolbarRoot, waitFor, waitForVisible,
} from './axelor.js';
import {
	diagnose, LocalNetworkBlockedError, localNetworkDenied, MonacoMissingError, NotBridgeError,
} from './diagnostics.js';
import {assist} from './assistance.js';
import {clearCatalog} from './engine.js';
import {excerpt, log} from './log.js';
import {showDiagnostic, toast} from './ui.js';

/**
 * Where a session failed. `report()` maps (stage, error) to a precise diagnostic:
 * `monaco` (no editor API/model), `record` (Axelor REST), `ping` (HTTP to VS Code),
 * `socket` (WebSocket refused/closed before VS Code's first reply).
 */
export type Stage = 'monaco' | 'record' | 'ping' | 'socket';

export type SessionState = 'connecting' | 'connected' | 'closed';

/** The parts of Monaco the bridge uses (Axelor exposes `window.monaco`). */
type MonacoModel = {
	getValue(): string;
	setValue(value: string): void;
	onDidChangeContent(listener: (event: {isFlush: boolean}) => void): {dispose(): void};
	getOffsetAt?(position: unknown): number;
};
type MonacoEditor = {
	getModel(): MonacoModel | null;
	getSelections?(): Array<{getStartPosition(): unknown; getEndPosition(): unknown}> | null;
};
type Monaco = {
	editor: {getModel(uri: unknown): MonacoModel | null; getEditors?(): MonacoEditor[]};
	Uri?: {parse(value: string): unknown};
};

/** Answer of the extension's HTTP endpoint (GhostText protocol). */
export type PingResponse = {ProtocolVersion?: number; WebSocketPort?: number; Axelor?: boolean};

/** Minimal WebSocket shape used by `Session` (satisfied by native `WebSocket` and extension relays). */
export type BridgeSocket = {
	readonly readyState: number;
	onopen: ((event: any) => unknown) | null;
	onmessage: ((event: any) => unknown) | null;
	onerror: ((event: any) => unknown) | null;
	onclose: ((event: any) => unknown) | null;
	send(data: string): void;
	close(): void;
};

/** Optional custom transport (e.g. Chrome extension background worker) for VS Code ping and WebSocket. */
export type BridgeTransport = {
	ping(port: number): Promise<PingResponse>;
	connect(port: number): BridgeSocket;
};

/** A WebSocket that closed before VS Code answered; `code` 4003 means the origin was rejected. */
export class SocketClosedError extends Error {
	constructor(public code: number, public reason: string) {
		super(`VS Code closed the connection (code ${code}${reason ? `: ${reason}` : ''})`);
	}
}

const THROTTLE_MS = 50;
const EDIT_MODE_TIMEOUT = 3000;
const SAVE_TIMEOUT = 15_000;
const SAVE_POLL_MS = 100;
/** After a save click with nothing to save, Axelor sends nothing; stop waiting once the server text matches. */
const SAVE_NOOP_AFTER = 1500;
const RELOAD_TIMEOUT = 5000;
const RELOAD_SETTLE_MS = 400;
/** The extension only listens on the IPv4 loopback address. */
const HOST = '127.0.0.1';

const sleep = async (ms: number) => new Promise((resolve) => {
	setTimeout(resolve, ms);
});

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

function monacoApi(): Monaco | undefined {
	return (window as unknown as {monaco?: Monaco}).monaco;
}

/** One WebSocket to VS Code for one code field of one record. */
export class Session {
	state: SessionState = 'connecting';
	/** Notified on every state change (main.ts refreshes the buttons). */
	onStateChange?: (state: SessionState) => void;
	/** Stage reached by `start()`; the failing stage when it reports a diagnostic. */
	stage: Stage = 'monaco';
	/** Record field edited; `''` until `resolveField` finds it when the page does not name it (AOS 8.5.7). */
	field: string;

	private info: EditorInfo | undefined;
	private model: MonacoModel | undefined;
	private subscription: {dispose(): void} | undefined;
	private socket: BridgeSocket | undefined;
	private observer: MutationObserver | undefined;
	private pollTimer: ReturnType<typeof setInterval> | undefined;
	private sendTimer: ReturnType<typeof setTimeout> | undefined;
	private recordId = 0;
	private modelName = '';
	private recordName = '';
	private version = 0;
	private pollSeconds = 30;
	private gotReply = false;
	private stopped = false;
	private saving = false;
	private polling = false;
	/** True while reloadAndApply refreshes the form (its edits are Axelor's, not the user's). */
	private reloading = false;
	/** Latest VS Code text waiting for the form to become editable. */
	private pendingText: string | undefined;
	/** The text VS Code holds as far as this page knows: last sent to it or applied from it. */
	private syncedText: string | undefined;
	/**
	 * Server texts of a Reload & apply that gave up: a throttled Axelor may still load them later. That
	 * edit is Axelor's, not the user's, so it is not sent to VS Code (it would overwrite the VS Code text).
	 */
	private staleReloadTexts: string[] = [];
	private queue: Promise<void> = Promise.resolve();
	/** How long reloadAndApply waits for Axelor to show the server text (tests shorten it). */
	protected reloadTimeout = RELOAD_TIMEOUT;

	constructor(
		private element: HTMLElement,
		private readonly port: number,
		private readonly transport?: BridgeTransport,
	) {
		this.info = editorInfo(element);
		this.field = this.info?.field ?? '';
	}

	/** Connects to VS Code. Failures are reported in the page (never thrown) and end the session. */
	async start(): Promise<void> {
		try {
			this.stage = 'monaco';
			const target = parseHash(window.location.hash);
			if (!this.info || !target) {
				throw new Error('Ouvrez la fiche dans sa vue formulaire pour modifier ce champ dans VS Code.');
			}

			this.attach(this.element);
			if (!this.model) {
				throw new MonacoMissingError();
			}

			this.stage = 'record';
			this.recordId = target.id;
			this.modelName = await resolveModel(target.action);
			if (this.field === '') {
				this.field = await this.resolveField();
			}

			const record = await fetchRecord(this.modelName, this.recordId, this.field);
			this.version = record.version;
			this.recordName = record.name;

			this.stage = 'ping';
			const ping = await this.ping();

			this.stage = 'socket';
			await this.connect(ping.WebSocketPort ?? this.port);
			if (this.stopped) {
				return;
			}

			this.observe();
			this.restartPolling();
			this.setState('connected');
		} catch (error) {
			if (!this.stopped) {
				this.report(this.stage, error);
				this.stop();
			}
		}
	}

	stop(): void {
		if (this.stopped) {
			return;
		}

		this.stopped = true;
		this.observer?.disconnect();
		this.subscription?.dispose();
		this.subscription = undefined;
		clearInterval(this.pollTimer);
		clearTimeout(this.sendTimer);
		const {socket} = this;
		this.socket = undefined;
		if (socket && socket.readyState !== WebSocket.CLOSED) {
			socket.close();
		}

		clearCatalog();
		this.setState('closed');
	}

	// ---- Connection -------------------------------------------------------------------------

	private async ping(): Promise<PingResponse> {
		if (this.transport) {
			return this.transport.ping(this.port);
		}

		let response: Response;
		try {
			response = await fetch(`http://${HOST}:${this.port}/`);
		} catch (error) {
			throw (await localNetworkDenied()) ? new LocalNetworkBlockedError(errorText(error)) : error;
		}

		if (!response.ok) {
			throw new NotBridgeError(`HTTP ${response.status} from port ${this.port}`);
		}

		let body: PingResponse;
		try {
			body = (await response.json()) as PingResponse;
		} catch {
			throw new NotBridgeError('Ping reply is not JSON');
		}

		if (body?.Axelor !== true) {
			throw new NotBridgeError('Ping reply lacks "Axelor": true');
		}

		return body;
	}

	/** Opens the socket and sends the first text message; resolves once it is sent. */
	private async connect(port: number): Promise<void> {
		return new Promise((resolve, reject) => {
			const socket: BridgeSocket = this.transport
				? this.transport.connect(port)
				: new WebSocket(`ws://${HOST}:${port}`);
			this.socket = socket;
			let opened = false;
			socket.onopen = () => {
				opened = true;
				this.sendText();
				resolve();
			};

			socket.onmessage = (event: MessageEvent | {data: string}) => {
				this.gotReply = true;
				this.handle(String(event.data));
			};

			socket.onerror = () => {
				if (!opened) {
					reject(new Error(`Impossible d\'ouvrir un WebSocket vers ${HOST}:${port}`));
				}
			};

			socket.onclose = (event: CloseEvent | {code: number; reason: string}) => {
				if (this.socket !== socket || this.stopped) {
					return;
				}

				const error = new SocketClosedError(event.code, event.reason);
				if (!opened) {
					reject(error);
					return;
				}

				if (this.gotReply) {
					toast('Déconnecté de VS Code.');
				} else {
					this.report('socket', error);
				}

				this.socket = undefined;
				this.stop();
			};
		});
	}

	/** The record field holding the editor's text, when the page does not name it (AOS 8.5.7). Refuses unless exactly one matches. */
	private async resolveField(): Promise<string> {
		const fields = matchField(await fetchRecordFields(this.modelName, this.recordId), this.currentText());
		if (fields.length === 1) {
			return fields[0];
		}

		throw new Error(fields.length === 0
			? 'Champ introuvable : le texte de l\'éditeur ne correspond à aucun champ de la fiche. Enregistrez ou actualisez la fiche, puis réessayez.'
			: `Champ ambigu : le texte de l'éditeur correspond à plusieurs champs (${fields.join(', ')}). Modification dans VS Code impossible sur cette version d'Axelor.`);
	}

	/** Single place where failures become page diagnostics. */
	protected report(stage: Stage, error: unknown): void {
		if (stage === 'record') {
			showDiagnostic(`${errorText(error)} [${stage}]`);
			return;
		}

		if (stage === 'monaco' && !(error instanceof MonacoMissingError)) {
			showDiagnostic(errorText(error));
			return;
		}

		showDiagnostic(diagnose(error, stage, {port: this.port, origin: window.location.origin}).message);
	}

	private setState(state: SessionState) {
		this.state = state;
		this.onStateChange?.(state);
	}

	private send(message: TextMessage | BrowserMessage) {
		if (this.socket?.readyState === WebSocket.OPEN) {
			this.socket.send(JSON.stringify(message));
		}
	}

	// ---- Editor attachment ------------------------------------------------------------------

	private modelFor(uri: string): MonacoModel | undefined {
		const monaco = monacoApi();
		if (!monaco) {
			return undefined;
		}

		return monaco.editor.getModel(monaco.Uri ? monaco.Uri.parse(uri) : uri) ?? undefined;
	}

	/** Listens to the editor's model; used at start and after Axelor re-renders the field. */
	private attach(element: HTMLElement): boolean {
		const info = editorInfo(element);
		const model = info && this.modelFor(info.uri);
		if (!info || !model) {
			return false;
		}

		this.subscription?.dispose();
		this.element = element;
		this.info = info;
		this.model = model;
		this.subscription = model.onDidChangeContent((event) => {
			// Flushes are `setValue` calls: our own updates or Axelor reloading the record. AOS 9.1.15's
			// Refresh is an edit, not a flush: during reloadAndApply the server text must not reach VS Code.
			if (!event.isFlush && !this.reloading) {
				this.scheduleSend();
			}
		});
		return true;
	}

	/** Re-attaches silently when Axelor replaces the editor or its model; stops if the record changed. */
	private observe() {
		this.observer = new MutationObserver(() => {
			this.reattachIfNeeded();
		});
		this.observer.observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['data-uri']});
	}

	private reattachIfNeeded() {
		if (this.stopped) {
			return;
		}

		if (this.element.isConnected && this.element.dataset.uri === this.info?.uri) {
			return;
		}

		const target = parseHash(window.location.hash);
		if (target?.id !== this.recordId) {
			// Another record or view replaced the form: this session is over.
			toast(`Modification de ${this.recordName} dans VS Code arrêtée (le formulaire a changé).`);
			this.stop();
			return;
		}

		const named = findEditors(document).filter((element) => editorInfo(element)?.field === this.field);
		// shortcut: without field names (AOS 8.5.7) only a page with a single unnamed editor re-attaches; match by text if several tabs hold code editors.
		const unnamed = findEditors(document).filter((element) => editorInfo(element)?.field === '');
		const replacement = named[0] ?? (unnamed.length === 1 ? unnamed[0] : undefined);
		if (replacement && this.attach(replacement) && this.pendingText !== undefined) {
			// Queued like every incoming text; by then the in-flight apply has usually used the text already.
			this.enqueue(async () => {
				if (this.pendingText !== undefined) {
					await this.applyIncoming(this.pendingText);
				}
			});
		}
	}

	private editorPresent(): boolean {
		return Boolean(this.model) && this.element.isConnected;
	}

	private currentText(): string {
		return this.model?.getValue() ?? '';
	}

	private selections(): Selection[] {
		try {
			const editor = monacoApi()?.editor.getEditors?.().find((candidate) => candidate.getModel() === this.model);
			const model = this.model;
			if (!editor?.getSelections || !model?.getOffsetAt) {
				return [];
			}

			return (editor.getSelections() ?? []).map((selection) => ({
				start: model.getOffsetAt!(selection.getStartPosition()),
				end: model.getOffsetAt!(selection.getEndPosition()),
			}));
		} catch {
			return [];
		}
	}

	private meta(): AxelorMeta {
		return {
			origin: window.location.origin,
			model: this.modelName,
			id: this.recordId,
			field: this.field,
			version: this.version,
			language: detectLanguage(this.currentText(), this.info?.language ?? 'plaintext'),
			recordName: this.recordName,
		};
	}

	private scheduleSend() {
		this.sendTimer ??= setTimeout(() => {
			this.flushSend();
		}, THROTTLE_MS);
	}

	/** Sends the edit scheduled by `scheduleSend` now, unless it is a late reload by Axelor. */
	private flushSend() {
		clearTimeout(this.sendTimer);
		this.sendTimer = undefined;
		const current = this.currentText();
		if (this.staleReloadTexts.some((text) => sameText(text, current))) {
			this.staleReloadTexts = [];
			log('late Axelor reload (after giving up) not sent to VS Code');
			return;
		}

		this.sendText();
	}

	/** Every text message carries the Axelor meta, so VS Code always learns the latest version. */
	private sendText() {
		this.syncedText = this.currentText();
		this.send({
			assistance: true,
			title: document.title,
			url: window.location.href,
			// Keep meta.language for the history path. Syntax describes the whole document.
			syntax: this.info?.language ?? 'plaintext',
			text: this.currentText(),
			selections: this.selections(),
			axelor: this.meta(),
		});
	}

	// ---- Messages from VS Code --------------------------------------------------------------

	private handle(raw: string) {
		const message = parseMessage(raw);
		if (!message) {
			return;
		}

		if (!('type' in message)) {
			// Queued with `save`/`reloadAndApply`, so a save never overtakes a text still being applied.
			const {text} = message;
			this.enqueue(async () => this.applyIncoming(text));
			return;
		}

		this.handleTyped(message as VsCodeMessage);
	}

	private handleTyped(message: VsCodeMessage) {
		switch (message.type) {
			case 'assist': {
				// Wait for earlier text edits, but never block typing or saves on metadata requests.
				const socket = this.socket;
				void this.queue.then(async () => {
					if (socket !== this.socket || this.state !== 'connected') return;
					const text = this.currentText();
					const result = await assist(message, text, this.info?.language ?? 'plaintext')
						.catch(() => ({type: 'assisted' as const, id: message.id, items: [], failed: true}));
					if (socket === this.socket && this.state === 'connected' && text === this.currentText()) this.send(result);
				});
				break;
			}

			case 'config': {
				// `saveToAxelor` is informational here: the extension decides whether to send `save`.
				this.pollSeconds = message.pollSeconds;
				if (this.state === 'connected') {
					this.restartPolling();
				}

				break;
			}

			case 'focus': {
				void this.poll();
				break;
			}

			case 'save': {
				this.enqueue(async () => this.save());
				break;
			}

			case 'reloadAndApply': {
				const {text} = message;
				this.enqueue(async () => this.reloadAndApply(text));
				break;
			}

			default: {
				break;
			}
		}
	}

	private enqueue(task: () => Promise<void>) {
		this.queue = this.queue.then(task).catch((error: unknown) => {
			console.error('Axelor ↔ VS Code:', error);
		});
	}

	/** Applies VS Code text: never empties the editor, asks before large removals, needs edit mode. */
	private async applyIncoming(text: string): Promise<void> {
		const current = this.currentText();
		if (text === current) {
			this.pendingText = undefined;
			this.syncedText = text;
			return;
		}

		const decision = checkChange(current, text);
		if (decision === 'block') {
			console.warn(`Axelor ↔ VS Code: ignored empty text from VS Code for field "${this.field}".`);
			return;
		}

		if (decision === 'confirm' && !window.confirm(`VS Code a envoyé une version de « ${this.field} » qui supprime plus de la moitié du code. L\'appliquer ?`)) {
			this.send({type: 'confirmDeclined'});
			return;
		}

		if (this.info?.readonly || editorInfo(this.element)?.readonly) {
			const waiting = this.pendingText !== undefined;
			this.pendingText = text;
			if (waiting) {
				// An earlier message is already switching the form to edit mode; it applies the latest text.
				return;
			}

			if (!(await this.ensureEditable())) {
				showDiagnostic(`Le formulaire est en lecture seule : le texte de VS Code n\'a pas été appliqué à « ${this.field} ». Cliquez sur Modifier dans Axelor ; la prochaine modification de VS Code sera appliquée.`);
				this.pendingText = undefined;
				return;
			}

			if (this.pendingText === undefined) {
				// A re-attach while switching to edit mode already applied the text.
				return;
			}

			text = this.pendingText;
		}

		this.pendingText = undefined;
		this.staleReloadTexts = [];
		this.syncedText = text;
		this.model?.setValue(text);
	}

	/** Switches the form to edit mode if needed; true once the field's editor is editable. */
	private async ensureEditable(): Promise<boolean> {
		if (!editorInfo(this.element)?.readonly) {
			return true;
		}

		if (!clickToolbar('edit', toolbarRoot(this.element))) {
			return false;
		}

		const editable = await waitFor(() => {
			this.reattachIfNeeded();
			const info = editorInfo(this.element);
			return info && !info.readonly ? info : undefined;
		}, EDIT_MODE_TIMEOUT);
		if (editable) {
			this.info = editable;
		}

		return Boolean(editable) && !this.stopped;
	}

	// ---- Record version, save and reload ----------------------------------------------------

	private restartPolling() {
		clearInterval(this.pollTimer);
		this.pollTimer = undefined;
		if (this.pollSeconds > 0) {
			this.pollTimer = setInterval(() => {
				void this.poll();
			}, this.pollSeconds * 1000);
		}
	}

	private async readRecord(): Promise<RecordData> {
		return fetchRecord(this.modelName, this.recordId, this.field);
	}

	/** Tells VS Code when someone else saved a newer version of the record. */
	private async poll(): Promise<void> {
		if (this.polling || this.saving || this.reloading || this.stopped || !this.modelName) {
			return;
		}

		this.polling = true;
		try {
			if (this.sendTimer !== undefined) {
				// A form edit still in the throttle: VS Code must have it before the comparison below.
				this.flushSend();
			}

			const record = await this.readRecord();
			if (record.version <= this.version || this.saving || this.reloading) {
				return;
			}

			this.version = record.version;
			const current = this.currentText();
			// Saved in this Axelor form (or with identical text): report it like a save from VS Code, so VS Code
			// learns the version and snapshots the saved text. Only if VS Code has that text too: after a late
			// Axelor reload the form equals the server without VS Code knowing it, and that is someone else's save.
			if (sameText(record.text, current) && sameText(current, this.syncedText ?? current)) {
				this.send({type: 'saveResult', ok: true, version: record.version, serverText: record.text});
				return;
			}

			this.sendRemoteVersion(record);
		} catch (error) {
			console.warn('Axelor ↔ VS Code: could not check the record version', error);
		} finally {
			this.polling = false;
		}
	}

	private sendRemoteVersion(record: RecordData) {
		log('remote version', `v${record.version}`);
		this.send({
			type: 'remoteVersion',
			version: record.version,
			updatedBy: record.updatedBy,
			updatedOn: record.updatedOn,
			serverText: record.text,
		});
	}

	/** Clicks Axelor's save and reports the outcome: new version, conflict, or failure. */
	private async save(): Promise<void> {
		if (!toolbarButton('save', toolbarRoot(this.element))) {
			const readonly = Boolean(editorInfo(this.element)?.readonly);
			this.send({
				type: 'saveResult',
				ok: false,
				error: readonly ? 'readonly' : 'other',
				message: readonly ? 'the form is in read-only mode' : 'Axelor\'s Save button was not found',
			});
			return;
		}

		this.saving = true;
		try {
			const before = this.version;
			const dialogsBefore = new Set(openDialogs());
			const started = Date.now();
			let last: RecordData | undefined;
			clickToolbar('save', toolbarRoot(this.element));
			while (Date.now() - started < SAVE_TIMEOUT && !this.stopped) {
				// eslint-disable-next-line no-await-in-loop
				await sleep(SAVE_POLL_MS);
				const dialogs = openDialogs().filter((dialog) => !dialogsBefore.has(dialog));
				const conflict = dialogs.find((dialog) => isConflictDialog(dialog));
				if (conflict) {
					// Keep the browser text; VS Code shows the diff and offers "Reload & apply".
					dialogButton(conflict, 'cancel')?.click();
					// eslint-disable-next-line no-await-in-loop
					const server = await this.readRecord();
					this.send({type: 'saveResult', ok: false, error: 'conflict', serverText: server.text, message: 'quelqu\'un d\'autre a enregistré cette fiche'});
					return;
				}

				if (dialogs.length > 0) {
					this.send({type: 'saveResult', ok: false, error: 'other', message: dialogs[0].textContent?.trim() ?? 'Axelor a affiché une erreur'});
					return;
				}

				// eslint-disable-next-line no-await-in-loop
				const record = await this.readRecord();
				last = record;
				// A newer version only counts as our save if it holds our text: someone else may have saved
				// just before us, and Axelor's conflict dialog can show up after that version is readable.
				const ours = sameText(record.text, this.currentText());
				if (ours && (record.version > before || Date.now() - started > SAVE_NOOP_AFTER)) {
					this.version = Math.max(this.version, record.version);
					this.send({type: 'saveResult', ok: true, version: this.version, serverText: record.text});
					return;
				}
			}

			if (last && last.version > before) {
				this.send({type: 'saveResult', ok: false, error: 'conflict', serverText: last.text, message: 'quelqu\'un d\'autre a enregistré cette fiche'});
				return;
			}

			this.send({type: 'saveResult', ok: false, error: 'other', message: 'Axelor n\'a pas confirmé l\'enregistrement à temps'});
		} finally {
			this.saving = false;
		}
	}

	/** Reloads the record in Axelor (discarding browser edits), then applies `text` from VS Code. */
	private async reloadAndApply(text: string): Promise<void> {
		this.reloading = true;
		try {
			await this.reloadAndApplyNow(text);
		} finally {
			this.reloading = false;
		}
	}

	private async reloadAndApplyNow(text: string): Promise<void> {
		this.staleReloadTexts = [];
		log('reloadAndApply received', `visibility=${document.visibilityState}`, `form=vscode? ${sameText(this.currentText(), this.syncedText ?? '')}`,
			`edit=${this.info ? !editorInfo(this.element)?.readonly : 'no editor'}`, `known=v${this.version}`);
		const server = await this.readRecord();
		const before = this.currentText();
		log('server', `v${server.version}`, `form=server? ${sameText(before, server.text)}`);
		const dialogsBefore = new Set(openDialogs());
		const clicked = await clickToolbarAsync('refresh', toolbarRoot(this.element));
		log('refresh clicked', clicked ? 'ok' : 'not found');
		const clickedAt = performance.now();
		const item = toolbarRoot(this.element).querySelector<HTMLElement>('[data-testid="item:refresh"]');
		log('refresh item', item ? `${item.tagName} html=${item.outerHTML.slice(0, 250)}` : 'gone');
		const netSince = () => performance.getEntriesByType('resource').filter((e) => e.startTime >= clickedAt && /ws\//.test(e.name)).map((e) => e.name.replace(/^.*\/ws\//, '')).join(',');
		if (!clicked) {
			showDiagnostic('Action Actualiser d\'Axelor introuvable ; rechargez la fiche manuellement. [raison : actualiser introuvable]');
			return;
		}

		// A dirty form asks "changes will be lost?" first; VS Code holds the text, so confirm that one only
		// (once: Axelor closes it ~0.4 s later). Any other dialog is left to the user.
		// The wait only counts visible time: "Recharger et appliquer" is clicked in VS Code, usually with
		// the Axelor window hidden behind it, where Chrome throttles Axelor's timers (and ours).
		// Throttled, Axelor may load the record after someone saved it again: `latest` (re-read about once a
		// second once the form text moved) recognises that newer version instead of waiting for `server`.
		let unexpected: HTMLElement | undefined;
		let leftOpen: HTMLElement | undefined;
		let latest = server;
		let fetching = false;
		let fetchedAt = 0;
		const refreshLatest = () => {
			if (fetching || Date.now() - fetchedAt < 1000) {
				return;
			}

			fetching = true;
			fetchedAt = Date.now();
			void this.readRecord().then((record) => {
				if (record.version > latest.version) {
					latest = record;
				}
			}).catch(() => undefined).finally(() => {
				fetching = false;
			});
		};

		const confirmed = new WeakSet<HTMLElement>();
		const seen = new WeakSet<HTMLElement>();
		let visibleMs = 0;
		let lastCheck = Date.now();
		let loggedSecond = -1;
		let loggedAt = 0;
		let retries = 0;
		let dialogsSeen = 0;
		let retryAtMs = 1500;
		const ready = async () => waitForVisible<true | 'newer' | 'dialog'>((restart) => {
			const now = Date.now();
			if (document.visibilityState !== 'hidden') {
				visibleMs += now - lastCheck;
			}

			lastCheck = now;
			const dialogs = openDialogs().filter((dialog) => !dialogsBefore.has(dialog));
			for (const dialog of dialogs) {
				if (!seen.has(dialog)) {
					seen.add(dialog);
						dialogsSeen++;
					const discard = isDiscardChangesDialog(dialog);
					log('dialog', dialog.dataset.testid ?? '?', `"${excerpt(dialogText(dialog))}"`, `matched=${discard}`, `confirm=${discard && Boolean(dialogButton(dialog, 'confirm'))}`);
				}
			}

			const question = dialogs.find((dialog) => isDiscardChangesDialog(dialog) && dialogButton(dialog, 'confirm'));
			leftOpen = question;
			if (question) {
				if (!confirmed.has(question)) {
					confirmed.add(question);
					dialogButton(question, 'confirm')!.click();
					log('dialog confirmed (Ok)');
					// Axelor only starts reloading now.
					restart();
				}

				return undefined;
			}

			unexpected = dialogs.find((dialog) => !isDiscardChangesDialog(dialog));
			if (unexpected) {
				return 'dialog';
			}

			this.reattachIfNeeded();
			const current = this.currentText();
			// Monaco keeps the model's line endings when Axelor reloads, so compare without them.
			if (sameText(current, server.text)) {
				return true;
			}

			if (latest !== server && sameText(current, latest.text)) {
				return 'newer';
			}

			if (!sameText(current, before)) {
				refreshLatest();
			} else if (retries < 2 && dialogsSeen === 0 && visibleMs >= retryAtMs && document.visibilityState !== 'hidden') {
				// The first click, made while the window was hidden, may have been swallowed (menu closed on blur).
				retries++;
				retryAtMs = visibleMs + 1500;
				log('refresh retry', `#${retries}`);
				void clickToolbarAsync('refresh', toolbarRoot(this.element));
			}

			const second = Math.floor(visibleMs / 1000);
			if (second !== loggedSecond || now - loggedAt >= 1000) {
				loggedSecond = second;
				loggedAt = now;
				log('wait', `visible=${second}s`, `hidden=${document.visibilityState === 'hidden'}`, `editor=${this.editorPresent()}`,
					`equal=${current === server.text}`, `normalised=${sameText(current, server.text)}`, `changed=${!sameText(current, before)}`, `latest=v${latest.version}`, `net=[${netSince()}]`);
			}

			return undefined;
		}, this.reloadTimeout);
		let outcome = await ready();
		if (outcome === true) {
			// Let a late re-render land before writing on top of it.
			await sleep(RELOAD_SETTLE_MS);
			outcome = await ready();
		}

		if (this.stopped) {
			log('give up: session stopped');
			return;
		}

		if (outcome === undefined && !leftOpen?.isConnected) {
			// Last chance: the form may hold a version saved after `server` that the loop did not fetch yet.
			const record = await this.readRecord().catch(() => undefined);
			if (record && record.version > latest.version) {
				latest = record;
			}

			if (latest !== server && sameText(this.currentText(), latest.text)) {
				outcome = 'newer';
			}
		}

		if (outcome === 'newer') {
			// Axelor shows a version saved after "Recharger et appliquer" was clicked: never overwrite it
			// unseen. VS Code warns about it (diff, Recharger et appliquer) like any other remote save.
			log('give up: version plus récente', `v${latest.version}`);
			this.version = Math.max(this.version, latest.version);
			this.sendRemoteVersion(latest);
			showDiagnostic(`${latest.updatedBy || 'Quelqu\'un'} a enregistré une nouvelle version (v${latest.version}) pendant le rechargement : le texte de VS Code n\'a pas été appliqué à « ${this.field} ». Comparez dans VS Code, puis utilisez à nouveau Recharger et appliquer. [raison : version plus récente]`);
			return;
		}

		if (outcome !== true) {
			this.staleReloadTexts = latest === server ? [server.text] : [server.text, latest.text];
		}

		if (outcome === 'dialog') {
			log('give up: dialogue inattendu');
			showDiagnostic(`Axelor a demandé « ${unexpected?.textContent?.trim().slice(0, 120) ?? ''} » pendant le rechargement ; répondez, puis utilisez à nouveau Recharger et appliquer. Le texte de VS Code n\'a pas été appliqué à « ${this.field} ». [raison : dialogue inattendu]`);
			return;
		}

		if (outcome !== true && leftOpen?.isConnected) {
			log('give up: dialogue non confirmé');
			showDiagnostic(`Axelor n\'a pas rechargé la fiche : la question « ${dialogText(leftOpen)} » est restée ouverte. Répondez-y dans Axelor, puis utilisez à nouveau Recharger et appliquer. Le texte de VS Code n\'a pas été appliqué à « ${this.field} ». [raison : dialogue non confirmé]`);
			return;
		}

		if (outcome !== true) {
			const current = this.currentText();
			const reason = this.editorPresent() ? (sameText(current, before) ? 'délai' : 'texte différent') : 'éditeur absent';
			log(`give up: ${reason}`, `visible=${Math.round(visibleMs / 1000)}s`, `changed=${!sameText(current, before)}`, `latest=v${latest.version}`);
			showDiagnostic(`Axelor n\'a pas fini de recharger la fiche : le texte de VS Code n\'a pas été appliqué à « ${this.field} ». Rechargez la fiche, puis utilisez à nouveau Recharger et appliquer. [raison : ${reason}]`);
			return;
		}

		log('reloaded', `v${server.version}`);
		this.version = Math.max(this.version, server.version);
		let declined = false;
		const decision = checkChange(this.currentText(), text);
		if (decision === 'block') {
			console.warn('Axelor ↔ VS Code: ignored empty text from VS Code after reload.');
		} else if (decision === 'confirm' && !window.confirm(`VS Code a envoyé une version de « ${this.field} » qui supprime plus de la moitié du code. L\'appliquer ?`)) {
			declined = true;
		} else if (await this.ensureEditable()) {
			this.syncedText = text;
			this.model?.setValue(text);
			log('VS Code text applied');
		} else {
			showDiagnostic(`Le formulaire est en lecture seule : le texte de VS Code n\'a pas été appliqué à « ${this.field} » après le rechargement.`);
		}

		// VS Code takes this text as its browser baseline.
		this.syncedText = this.currentText();
		this.send({type: 'reloaded', version: this.version, text: this.currentText()});
		if (declined) {
			this.send({type: 'confirmDeclined'});
		}
	}
}
