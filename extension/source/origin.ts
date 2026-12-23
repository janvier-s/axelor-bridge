/** Normalises an origin string (`scheme://host[:port]`), or returns undefined when it is not a URL. */
function normalise(origin: string): URL | undefined {
	try {
		return new URL(origin);
	} catch {
		return undefined;
	}
}

/** Canonical `http://` or `https://` origin string, or undefined for missing/non-web origins. */
export function normaliseOrigin(origin: string | undefined): string | undefined {
	if (!origin) {
		return undefined;
	}

	const url = normalise(origin);
	if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin === 'null') {
		return undefined;
	}

	return url.origin;
}

const IPV4 = /^\d+(?:\.\d+){3}$/;
const SECOND_LEVEL_TLD = /^(?:co|com|org|net|gov|gouv|edu|ac|asso)\.[a-z]{2}$/i;

/**
 * Wildcard entry covering sibling subdomains of `origin` (e.g. `https://*.example.com`), or undefined
 * when the host is an IP, localhost, a bare domain, or directly under a two-part public suffix.
 */
export function wildcardForOrigin(origin: string): string | undefined {
	const url = normalise(origin);
	if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin === 'null') {
		return undefined;
	}

	const host = url.hostname.toLowerCase();
	if (IPV4.test(host) || host.includes(':')) {
		return undefined;
	}

	const parts = host.split('.');
	if (parts.length < 3) {
		return undefined;
	}

	const parent = parts.slice(1).join('.');
	if (SECOND_LEVEL_TLD.test(parent)) {
		return undefined;
	}

	return `${url.protocol}//*.${parent}${url.port ? `:${url.port}` : ''}`;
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
