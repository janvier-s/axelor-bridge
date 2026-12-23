import {editorInfo, findEditors, parseHash} from './axelor.js';
import {type BridgeTransport, Session} from './session.js';
import {addButton, isBridgeNode, setButtonState} from './ui.js';

/** Default port of the Axelor Bridge VS Code extension (`axelorBridge.serverPort`). */
export const DEFAULT_PORT = 4001;
/** Optional override, set from the browser console: `localStorage.setItem('axelorBridge.port', '4002')`. */
export const PORT_KEY = 'axelorBridge.port';
const SCAN_DELAY_MS = 250;

function port(): number {
	let value = Number.NaN;
	try {
		value = Number(globalThis.localStorage?.getItem(PORT_KEY));
	} catch {
		// Storage may be blocked; use the default.
	}

	return Number.isInteger(value) && value > 0 && value < 65_536 ? value : DEFAULT_PORT;
}

function keyFor(element: HTMLElement): string | undefined {
	const info = editorInfo(element);
	const target = parseHash(window.location.hash);
	// AOS 8.5.7 names no field: the editor's model URI stands in until the session resolves it.
	return info && target ? `${target.action}/${target.id}/${info.field || info.uri}` : undefined;
}

/** Mutations caused only by our own button/toast nodes must not trigger another scan. */
function isOwnMutation(record: MutationRecord): boolean {
	if (isBridgeNode(record.target)) {
		return true;
	}

	const nodes = [...record.addedNodes, ...record.removedNodes];
	return nodes.length > 0 && nodes.every((node) => isBridgeNode(node));
}

/** Adds the "Edit in VS Code" button to every code editor and keeps it there; returns a stop function. */
export function startBridge(transport?: BridgeTransport): () => void {
	/** Active sessions by record + field, so a re-rendered editor keeps its session. */
	const sessions = new Map<string, Session>();

	function toggle(element: HTMLElement) {
		const key = keyFor(element);
		if (!key) {
			return;
		}

		const existing = sessions.get(key);
		if (existing) {
			existing.stop();
			return;
		}

		const session = new Session(element, port(), transport);
		session.onStateChange = (state) => {
			if (state === 'closed' && sessions.get(key) === session) {
				sessions.delete(key);
			}

			scan();
		};
		sessions.set(key, session);
		scan();
		void session.start();
	}

	function scan() {
		for (const element of findEditors(document)) {
			const key = keyFor(element);
			if (!key) {
				continue;
			}

			// The handler gets the editor present at click time, so a re-rendered editor still works.
			const button = addButton(element, toggle);
			const session = sessions.get(key);
			setButtonState(button, session?.state === 'connected' ? 'connected' : session ? 'connecting' : 'idle');
		}
	}

	let scanTimer: ReturnType<typeof setTimeout> | undefined;
	function scheduleScan() {
		scanTimer ??= setTimeout(() => {
			scanTimer = undefined;
			scan();
		}, SCAN_DELAY_MS);
	}

	const observer = new MutationObserver((records) => {
		if (!records.every((record) => isOwnMutation(record))) {
			scheduleScan();
		}
	});
	observer.observe(document.body, {childList: true, subtree: true});
	window.addEventListener('hashchange', scheduleScan);
	scan();

	return () => {
		observer.disconnect();
		window.removeEventListener('hashchange', scheduleScan);
		clearTimeout(scanTimer);
		for (const session of sessions.values()) {
			session.stop();
		}
	};
}
