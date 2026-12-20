import {createHash} from 'node:crypto';
import filenamify from 'filenamify';
import type {AxelorMeta} from '../../shared/protocol.js';

const MAX_SEGMENT = 120;
/** Field names are short in Axelor; cap them so the record name keeps most of the budget. */
const MAX_FIELD = 40;

const languageExtensions: Record<string, string> = {
	xml: 'xml',
	// Language id registered by the "Éditeur de code amélioré" userscript for Groovy inside action XML.
	'axelor-action-xml': 'xml',
	groovy: 'groovy',
	javascript: 'js',
	html: 'html',
	sql: 'sql',
	jpql: 'sql',
	json: 'json',
};

const windowsReserved = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

/** Monaco language id -> file extension. Unknown languages fall back to `txt`. */
export function languageToExtension(monacoLang: string): string {
	return languageExtensions[monacoLang] ?? 'txt';
}

const HASH_LENGTH = 8;

/** Short deterministic hash of the full original input, so truncated names stay distinct. */
function hashOf(input: string): string {
	return createHash('sha256').update(input).digest('hex').slice(0, HASH_LENGTH);
}

/** Longest prefix of `s` within `maxUnits` UTF-16 units that never splits a surrogate pair. */
function prefixWithin(s: string, maxUnits: number): string {
	let out = '';
	for (const ch of s) {
		if (out.length + ch.length > maxUnits) {
			break;
		}

		out += ch;
	}

	return out;
}

/**
 * Makes one path segment safe on all platforms: reserved chars, Windows names, trailing dots/spaces.
 * Values longer than `maxLength` are cut at a code-point boundary and suffixed with `-<hash>` of the original input.
 */
function safeSegment(name: string, maxLength = MAX_SEGMENT): string {
	// filenamify's own default cap (100) and cut would drop the hash logic, so sanitise uncapped here.
	const cleaned = filenamify(name, {replacement: '-', maxLength: Number.MAX_SAFE_INTEGER})
		.replace(/[. ]+$/, '') || 'untitled';

	let segment = cleaned;
	if (cleaned.length > maxLength) {
		segment = `${prefixWithin(cleaned, maxLength - HASH_LENGTH - 1)}-${hashOf(name)}`;
	}

	if (windowsReserved.test(segment)) {
		segment += '-';
	}

	return segment;
}

/** `<host>/<model>/<id>-<recordName>.<field>.<ext>`; the basename is capped at 120 chars as a whole. */
export function recordRelPath(meta: AxelorMeta): string {
	const host = safeSegment(new URL(meta.origin).host.replace(/:/g, '_'));
	const model = safeSegment(meta.model);
	const ext = languageToExtension(meta.language);
	const field = safeSegment(meta.field, MAX_FIELD);
	const prefix = `${meta.id}-`;
	const suffix = `.${field}.${ext}`;
	const name = safeSegment(meta.recordName, MAX_SEGMENT - prefix.length - suffix.length);
	return [host, model, `${prefix}${name}${suffix}`].join('/');
}

/** `ghosttext/<HH-MM-SS>-<title>.txt` for clients that are not Axelor records; basename capped at 120 chars. */
export function ghostTextRelPath(title: string, now: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	const prefix = `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}-`;
	const suffix = '.txt';
	const name = safeSegment(title, MAX_SEGMENT - prefix.length - suffix.length);
	return `ghosttext/${prefix}${name}${suffix}`;
}
