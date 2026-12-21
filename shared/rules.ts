export type ChangeDecision = 'apply' | 'block' | 'confirm';

/**
 * Decides whether an incoming text change may be applied to the editor.
 * - Clearing a non-empty document is blocked.
 * - Shrinking to less than half of the previous length needs confirmation.
 * - Everything else (including growth and whitespace-only previous text) applies.
 */
export function checkChange(previous: string, next: string): ChangeDecision {
	if (previous.trim() === '') {
		return 'apply';
	}

	if (next.trim() === '') {
		return 'block';
	}

	if (next.length * 2 < previous.length) {
		return 'confirm';
	}

	return 'apply';
}

export type Eol = '\n' | '\r\n';

/** Line ending of a text: CRLF as soon as it contains one, else LF. */
export function eolOf(text: string): Eol {
	return text.includes('\r\n') ? '\r\n' : '\n';
}

/** `text` with every line ending (CRLF or LF) converted to `eol`. */
export function withEol(text: string, eol: Eol): string {
	const lf = text.replaceAll('\r\n', '\n');
	return eol === '\n' ? lf : lf.replaceAll('\n', '\r\n');
}

/** Equal apart from line endings (Monaco and VS Code may convert them). */
export function sameText(a: string, b: string): boolean {
	return a === b || withEol(a, '\n') === withEol(b, '\n');
}

// A cheap change detector for cursor queries, never used for authorization or saving.
// Both editors can compute it without sharing a local edit held back by a safeguard.
export function textRevision(text: string): number {
	const normalized = withEol(text, '\n');
	let checksum = 2166136261;
	for (let i = 0; i < normalized.length; i++) {
		checksum = Math.imul(checksum ^ normalized.charCodeAt(i), 16777619);
	}
	return checksum >>> 0;
}
