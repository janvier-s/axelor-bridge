/** Normalises an origin string (`scheme://host[:port]`), or returns undefined when it is not a URL. */
function normalise(origin: string): URL | undefined {
	try {
		return new URL(origin);
	} catch {
		return undefined;
	}
}

/**
 * True for any browser-extension origin (`chrome-extension:`, `moz-extension:`, ... as used by the
 * official GhostText extension) or an exact origin match in `allowed`.
 */
export function isAllowedOrigin(origin: string | undefined, allowed: string[]): boolean {
	if (!origin) {
		return false;
	}

	const url = normalise(origin);
	if (!url) {
		return false;
	}

	if (url.protocol.endsWith('-extension:')) {
		return true;
	}

	if (url.origin === 'null') {
		return false;
	}

	return allowed.some((entry) => normalise(entry)?.origin === url.origin);
}
