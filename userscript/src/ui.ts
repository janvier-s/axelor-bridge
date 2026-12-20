/** Page UI: the "Edit in VS Code" button over each editor and toast messages. */

export const BUTTON_LABEL = 'Modifier dans VS Code';
export const CONNECTED_LABEL = 'Connecté à VS Code (cliquer pour arrêter)';
export const CONNECTING_LABEL = 'Connexion à VS Code…';

const ATTRIBUTE = 'data-axelor-bridge';

export type ToastKind = 'info' | 'error';

function toastHost(): HTMLElement {
	let host = document.querySelector<HTMLElement>(`[${ATTRIBUTE}="toasts"]`);
	if (!host) {
		host = document.createElement('div');
		host.setAttribute(ATTRIBUTE, 'toasts');
		Object.assign(host.style, {
			position: 'fixed',
			right: '16px',
			bottom: '16px',
			zIndex: '2147483647',
			display: 'flex',
			flexDirection: 'column',
			gap: '8px',
			maxWidth: '420px',
		});
		document.body.append(host);
	}

	return host;
}

/** Shows a short message in the page corner; errors stay longer and can be dismissed by clicking. */
export function toast(message: string, kind: ToastKind = 'info', timeout = kind === 'error' ? 15_000 : 5000): HTMLElement {
	const element = document.createElement('div');
	element.setAttribute(ATTRIBUTE, 'toast');
	element.dataset.kind = kind;
	element.setAttribute('role', kind === 'error' ? 'alert' : 'status');
	element.textContent = `Axelor ↔ VS Code : ${message}`;
	element.title = 'Cliquer pour fermer';
	Object.assign(element.style, {
		padding: '10px 14px',
		borderRadius: '6px',
		font: '13px/1.4 system-ui, sans-serif',
		color: '#fff',
		background: kind === 'error' ? '#b3261e' : '#1f6feb',
		boxShadow: '0 2px 8px rgba(0,0,0,.3)',
		cursor: 'pointer',
	});
	element.addEventListener('click', () => {
		element.remove();
	});
	toastHost().append(element);
	setTimeout(() => {
		element.remove();
	}, timeout);
	return element;
}

/**
 * Shows a problem in the page (`Session.report()` maps connection errors to specific diagnostics);
 * every failure path of a session ends here so the page never fails silently.
 */
export function showDiagnostic(message: string): HTMLElement {
	console.warn(`Axelor ↔ VS Code: ${message}`);
	return toast(message, 'error');
}

/** True for nodes the bridge adds to the page (buttons, toasts) and anything inside them. */
export function isBridgeNode(node: Node): boolean {
	const element = node instanceof Element ? node : node.parentElement;
	return Boolean(element?.closest(`[${ATTRIBUTE}]`));
}

/**
 * Adds the overlay button to an editor once; returns the existing one on re-scan. `onClick` receives the
 * editor that is in the container at click time (Axelor may have replaced the one seen here).
 */
export function addButton(editor: HTMLElement, onClick: (editor: HTMLElement) => void): HTMLButtonElement {
	const container = editor.parentElement ?? editor;
	const header = panelHeader(container);
	const host = header ?? container;
	const existing = host.querySelector<HTMLButtonElement>(`:scope > [${ATTRIBUTE}="button"]`);
	if (existing) {
		return existing;
	}

	if (getComputedStyle(host).position === 'static') {
		host.style.position = 'relative';
	}

	ensureStyles();
	const button = document.createElement('button');
	button.type = 'button';
	button.setAttribute(ATTRIBUTE, 'button');
	button.dataset.state = 'idle';
	Object.assign(button.style, {
		position: 'absolute',
		zIndex: '20',
		display: 'inline-flex',
		alignItems: 'center',
		justifyContent: 'center',
		width: '30px',
		height: '30px',
		padding: '0',
		borderRadius: 'var(--bs-border-radius, 4px)',
		font: `${ICON_SIZE}px/1 "Material Symbols Outlined"`,
		fontFeatureSettings: '"liga"',
		cursor: 'pointer',
		boxShadow: '0 1px 3px rgba(0,0,0,.25)',
		transition: 'background-color .15s, color .15s, opacity .15s',
	});
	label(button, 'idle');
	paint(button, 'idle');
	place(button, Boolean(header));
	button.addEventListener('click', (event) => {
		event.preventDefault();
		event.stopPropagation();
		const current = container.querySelector<HTMLElement>(':scope > .monaco-editor[data-uri]')
			?? container.querySelector<HTMLElement>('.monaco-editor[data-uri]');
		if (current) {
			onClick(current);
		}
	});
	host.append(button);
	return button;
}

export type ButtonState = 'idle' | 'connecting' | 'connected';

/** Updates the button only when its state changes, so re-scans cause no DOM mutations. */
const STYLE_ID = 'style';
const BUTTON_SELECTOR = `[${ATTRIBUTE}="button"]`;

/** Hover and focus can't be inline styles, so the button gets one small stylesheet. */
function ensureStyles() {
	if (document.querySelector(`[${ATTRIBUTE}="${STYLE_ID}"]`)) {
		return;
	}

	const style = document.createElement('style');
	style.setAttribute(ATTRIBUTE, STYLE_ID);
	style.textContent = `
${BUTTON_SELECTOR}:not(:disabled):hover { filter: brightness(1.15); box-shadow: 0 2px 6px rgba(0,0,0,.35) !important; }
${BUTTON_SELECTOR}[data-state="idle"]:not(:disabled):hover { border-color: var(--bs-primary, #3c8dbc) !important; color: var(--bs-primary, #3c8dbc) !important; }
${BUTTON_SELECTOR}:not(:disabled):active { transform: scale(.94); }
${BUTTON_SELECTOR}:focus-visible { outline: 2px solid var(--bs-primary, #3c8dbc); outline-offset: 2px; }
${BUTTON_SELECTOR}[data-state="connecting"] { cursor: progress !important; }
`;
	document.head.append(style);
}

const ICON_SIZE = 20;
const BUTTON_SIZE = 30;
const ICONS: Record<ButtonState, string> = {idle: 'code', connecting: 'sync', connected: 'link'};

/** Icon-only button (Axelor's Material Symbols font); the French text goes to the tooltip and screen readers. */
function label(button: HTMLButtonElement, state: ButtonState) {
	const text = state === 'connected' ? CONNECTED_LABEL : state === 'connecting' ? CONNECTING_LABEL : BUTTON_LABEL;
	button.textContent = ICONS[state];
	button.title = text;
	button.setAttribute('aria-label', text);
}

/** The header of the panel holding the field, where Axelor puts its own panel actions. */
function panelHeader(container: HTMLElement): HTMLElement | undefined {
	return container.closest('[class*="_panel_"]')?.querySelector<HTMLElement>(':scope > [class*="_header_"]') ?? undefined;
}

/** Right end of the panel header (like Axelor's own panel actions); the editor's top-right corner without one. */
function place(button: HTMLButtonElement, hostIsHeader: boolean) {
	button.style.top = hostIsHeader ? `calc(50% - ${BUTTON_SIZE / 2}px)` : '6px';
	button.style.right = hostIsHeader ? '8px' : '18px';
}

/** Axelor's own theme variables, so the button follows light and dark themes. */
function paint(button: HTMLButtonElement, state: ButtonState) {
	const connected = state === 'connected';
	Object.assign(button.style, {
		border: `1px solid ${connected ? 'var(--bs-primary, #3c8dbc)' : 'var(--bs-border-color, #ccc)'}`,
		background: connected ? 'var(--bs-primary, #3c8dbc)' : 'var(--bs-body-bg, transparent)',
		color: connected ? '#fff' : 'var(--bs-body-color, inherit)',
		opacity: state === 'connecting' ? '0.6' : '1',
	});
}

export function setButtonState(button: HTMLButtonElement, state: ButtonState) {
	if (button.dataset.state === state) {
		return;
	}

	button.dataset.state = state;
	paint(button, state);
	label(button, state);
	button.disabled = state === 'connecting';
}
