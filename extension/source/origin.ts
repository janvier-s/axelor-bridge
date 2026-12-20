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

	return allowed.some((entry) => matchesEntry(entry, url));
}

/** `https://*.example.com[:port]`: any subdomain (not the bare domain) over the same scheme and port. */
const WILDCARD_ENTRY = /^(https?:)\/\/\*\.([^/:*]+)(?::(\d+))?\/?$/i;

function matchesEntry(entry: string, url: URL): boolean {
	const wildcard = WILDCARD_ENTRY.exec(entry.trim());
	if (wildcard) {
		const [, protocol, domain, port = ''] = wildcard;
		return url.protocol === protocol.toLowerCase() && url.port === port && url.hostname.endsWith(`.${domain.toLowerCase()}`);
	}

	return normalise(entry)?.origin === url.origin;
}
