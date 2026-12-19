import filenamify from 'filenamify';
import type {AxelorMeta} from '../../shared/protocol.js';

const MAX_SEGMENT = 120;
/** Field names are short in Axelor; cap them so the record name keeps most of the budget. */
const MAX_FIELD = 40;

const languageExtensions: Record<string, string> = {
	xml: 'xml',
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

/** Makes one path segment safe on all platforms: reserved chars, Windows names, trailing dots/spaces, length. */
function safeSegment(name: string, maxLength = MAX_SEGMENT): string {
	let segment = filenamify(name, {replacement: '-', maxLength}).replace(/[. ]+$/, '');
	if (segment === '') {
		segment = 'untitled';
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
