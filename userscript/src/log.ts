/** Replaced by userscript/build.mjs (`<package version> <ISO build time>`); undefined in tests. */
declare const __BUILD_ID__: string | undefined;

export const LOG_PREFIX = '[Axelor ↔ VS Code]';

export const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

/** Step logging for diagnosis from a screenshot of the console: info level, never page content. */
export function log(...parts: unknown[]): void {
	console.info(LOG_PREFIX, ...parts);
}

/** At most `length` characters of a text on one line (dialog questions in the logs). */
export function excerpt(text: string | null | undefined, length = 80): string {
	return (text ?? '').replaceAll(/\s+/g, ' ').trim().slice(0, length);
}
