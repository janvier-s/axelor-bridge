import filenamify from 'filenamify';
import type {AxelorMeta} from '../../shared/protocol.js';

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

/** Makes one path segment safe on all platforms: reserved chars, Windows names, trailing dots/spaces. */
function safeSegment(name: string): string {
	let segment = filenamify(name, {replacement: '-', maxLength: 120}).replace(/[. ]+$/, '');
	if (segment === '') {
		segment = 'untitled';
	}

	if (windowsReserved.test(segment)) {
		segment += '-';
	}

	return segment;
}

/** `<host>/<model>/<id>-<recordName>.<field>.<ext>` for a record field. */
export function recordRelPath(meta: AxelorMeta): string {
	const host = new URL(meta.origin).host.replace(':', '_');
	const ext = languageToExtension(meta.language);
	return [
		safeSegment(host),
		safeSegment(meta.model),
		`${meta.id}-${safeSegment(meta.recordName)}.${safeSegment(meta.field)}.${ext}`,
	].join('/');
}

/** `ghosttext/<HH-MM-SS>-<title>.txt` for clients that are not Axelor records. */
export function ghostTextRelPath(title: string, now: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	const time = `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
	return `ghosttext/${time}-${safeSegment(title)}.txt`;
}
