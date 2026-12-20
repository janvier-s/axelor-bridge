import {describe, expect, test} from 'vitest';
import type {AxelorMeta} from '../../shared/protocol.js';
import {ghostTextRelPath, languageToExtension, recordRelPath} from './naming.js';

const meta: AxelorMeta = {
	origin: 'https://erp.example.com',
	model: 'com.axelor.studio.db.AppBuilder',
	id: 42,
	field: 'xml',
	version: 3,
	language: 'xml',
	recordName: 'Sales Order',
};

describe('recordRelPath', () => {
	test('paths differ per field', () => {
		const xml = recordRelPath(meta);
		const script = recordRelPath({...meta, field: 'script', language: 'groovy'});
		expect(xml).not.toBe(script);
		expect(xml).toBe('erp.example.com/com.axelor.studio.db.AppBuilder/42-Sales Order.xml.xml');
		expect(script).toBe('erp.example.com/com.axelor.studio.db.AppBuilder/42-Sales Order.script.groovy');
	});

	test('sanitises hostile names', () => {
		const hostile = `a/b:c*?"<>|${'é'.repeat(300)}`;
		const rel = recordRelPath({...meta, recordName: hostile});
		expect(rel).not.toMatch(/[<>:"|?*]/);
		const [host, model, base] = rel.split('/');
		expect(host).toBe('erp.example.com');
		expect(model).toBe('com.axelor.studio.db.AppBuilder');
		// The record-name part is capped at 120 characters by filenamify.
		const nameLength = base.indexOf('-') + 1;
		expect(base.slice(nameLength).split('.')[0].length).toBeLessThanOrEqual(120);
	});

	test('host with port', () => {
		const rel = recordRelPath({...meta, origin: 'https://erp.example.com:8443'});
		expect(rel.startsWith('erp.example.com_8443/')).toBe(true);
	});

	test('replaces every colon in the host', () => {
		const rel = recordRelPath({...meta, origin: 'http://[::1]:8080'});
		expect(rel.startsWith('[__1]_8080/')).toBe(true);
	});

	test('whole basename fits 120 chars for hostile record name', () => {
		const rel = recordRelPath({...meta, recordName: 'é'.repeat(300)});
		expect(rel.split('/')[2].length).toBeLessThanOrEqual(120);
	});

	test('whole basename fits 120 chars for long field name', () => {
		const rel = recordRelPath({...meta, field: 'f'.repeat(300)});
		expect(rel.split('/')[2].length).toBeLessThanOrEqual(120);
	});

	test('fields sharing a long prefix but different tails stay distinct', () => {
		const prefix = 'p'.repeat(60);
		const a = recordRelPath({...meta, field: `${prefix}AAA`, language: 'xml'});
		const b = recordRelPath({...meta, field: `${prefix}BBB`, language: 'xml'});
		expect(a).not.toBe(b);
		expect(a.split('/')[2].length).toBeLessThanOrEqual(120);
		expect(b.split('/')[2].length).toBeLessThanOrEqual(120);
	});

	test('does not split surrogate pairs when truncating', () => {
		const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
		const rel = recordRelPath({...meta, recordName: `${'x'.repeat(72)}😀😀`, field: `${'f'.repeat(39)}😀`});
		expect(rel).not.toMatch(lone);
		expect(rel.split('/')[2].length).toBeLessThanOrEqual(120);
	});

	test('untruncated values are unchanged by the hash suffix logic', () => {
		expect(recordRelPath({...meta, recordName: 'Short', field: 'xml'})).toBe(
			'erp.example.com/com.axelor.studio.db.AppBuilder/42-Short.xml.xml',
		);
	});

	test('every segment fits 120 chars', () => {
		const rel = recordRelPath({
			...meta,
			origin: `https://${'h'.repeat(300)}.example.com`,
			model: 'm'.repeat(300),
			recordName: 'é'.repeat(300),
			field: 'f'.repeat(300),
		});
		for (const segment of rel.split('/')) {
			expect(segment.length).toBeLessThanOrEqual(120);
		}
	});

	test('record name with trailing dots and spaces is cleaned', () => {
		const rel = recordRelPath({...meta, recordName: 'Report. . '});
		expect(rel).toBe('erp.example.com/com.axelor.studio.db.AppBuilder/42-Report.xml.xml');
	});
});

describe('languageToExtension', () => {
	test.each([
		['xml', 'xml'],
		['axelor-action-xml', 'xml'],
		['groovy', 'groovy'],
		['javascript', 'js'],
		['html', 'html'],
		['sql', 'sql'],
		['jpql', 'sql'],
		['json', 'json'],
		['plaintext', 'txt'],
		['something-unknown', 'txt'],
	])('%s -> %s', (language, ext) => {
		expect(languageToExtension(language)).toBe(ext);
	});
});

describe('ghostTextRelPath', () => {
	test('uses HH-MM-SS timestamp and sanitised title', () => {
		const now = new Date(2026, 11, 19, 9, 4, 7);
		expect(ghostTextRelPath('Page: <Home>', now)).toBe('ghosttext/09-04-07-Page- -Home.txt');
	});

	test('whole basename fits 120 chars for long title', () => {
		const now = new Date(2026, 11, 19, 12, 0, 0);
		const rel = ghostTextRelPath('y'.repeat(300), now);
		expect(rel.split('/')[1].length).toBeLessThanOrEqual(120);
	});

	test('does not split surrogate pairs in a long title', () => {
		const now = new Date(2026, 11, 19, 12, 0, 0);
		const rel = ghostTextRelPath(`${'t'.repeat(106)}😀`, now);
		expect(rel).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
		expect(rel.split('/')[1].length).toBeLessThanOrEqual(120);
	});

	test('never produces a Windows reserved or dotted segment', () => {
		const now = new Date(2026, 11, 19, 12, 0, 0);
		const rel = ghostTextRelPath('CON.', now);
		const base = rel.split('/')[1];
		expect(base).toBe('12-00-00-CON-.txt');
	});
});
