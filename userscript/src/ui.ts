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
	const existing = container.querySelector<HTMLButtonElement>(`:scope > [${ATTRIBUTE}="button"]`);
	if (existing) {
		return existing;
	}

	if (getComputedStyle(container).position === 'static') {
		container.style.position = 'relative';
	}

	const button = document.createElement('button');
	button.type = 'button';
	button.setAttribute(ATTRIBUTE, 'button');
	button.textContent = BUTTON_LABEL;
	button.dataset.state = 'idle';
	Object.assign(button.style, {
		position: 'absolute',
		top: '4px',
		right: '18px',
		zIndex: '20',
		padding: '2px 8px',
		border: '1px solid #3c8dbc',
		borderRadius: '4px',
		font: '12px system-ui, sans-serif',
		background: '#fff',
		color: '#1f4e79',
		cursor: 'pointer',
		opacity: '0.85',
	});
	button.addEventListener('click', (event) => {
		event.preventDefault();
		event.stopPropagation();
		const current = container.querySelector<HTMLElement>(':scope > .monaco-editor[data-uri]')
			?? container.querySelector<HTMLElement>('.monaco-editor[data-uri]');
		if (current) {
			onClick(current);
		}
	});
	container.append(button);
	return button;
}

export type ButtonState = 'idle' | 'connecting' | 'connected';

/** Updates the button only when its state changes, so re-scans cause no DOM mutations. */
export function setButtonState(button: HTMLButtonElement, state: ButtonState) {
	if (button.dataset.state === state) {
		return;
	}

	button.dataset.state = state;
	button.textContent = state === 'connected' ? CONNECTED_LABEL : state === 'connecting' ? CONNECTING_LABEL : BUTTON_LABEL;
	button.disabled = state === 'connecting';
}
