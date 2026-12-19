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
