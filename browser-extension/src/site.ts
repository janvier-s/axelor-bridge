/** Match pattern covering a whole origin, or undefined for pages the extension cannot run on. */
export function originPattern(url: string | undefined): string | undefined {
	if (!url) {
		return undefined;
	}

	try {
		const {protocol, host} = new URL(url);
		return protocol === 'http:' || protocol === 'https:' ? `${protocol}//${host}/*` : undefined;
	} catch {
		return undefined;
	}
}

/** Stable id of the persistent content script registered for a pattern. */
export function scriptId(pattern: string): string {
	return `axelor-bridge:${pattern}`;
}
