import {editorInfo, findEditors, parseHash} from './axelor.js';
import {Session} from './session.js';
import {addButton, setButtonState} from './ui.js';

/** Default port of the Axelor Bridge VS Code extension (`axelorBridge.serverPort`). */
const DEFAULT_PORT = 4001;
/** Optional override, set from the browser console: `localStorage.setItem('axelorBridge.port', '4002')`. */
const PORT_KEY = 'axelorBridge.port';

function port(): number {
	const value = Number(localStorage.getItem(PORT_KEY));
	return Number.isInteger(value) && value > 0 && value < 65_536 ? value : DEFAULT_PORT;
}

/** Active sessions by record + field, so a re-rendered editor keeps its session. */
const sessions = new Map<string, Session>();

function keyFor(element: HTMLElement): string | undefined {
	const info = editorInfo(element);
	const target = parseHash(window.location.hash);
	return info && target ? `${target.action}/${target.id}/${info.field}` : undefined;
}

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

	const session = new Session(element, port());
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

		const button = addButton(element, () => {
			toggle(element);
		});
		setButtonState(button, sessions.get(key)?.state === 'connected' ? 'connected' : sessions.has(key) ? 'connecting' : 'idle');
	}
}

let scanTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleScan() {
	scanTimer ??= setTimeout(() => {
		scanTimer = undefined;
		scan();
	}, 250);
}

new MutationObserver(scheduleScan).observe(document.body, {childList: true, subtree: true});
window.addEventListener('hashchange', scheduleScan);
scan();
