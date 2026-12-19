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

	test('record name with trailing dots and spaces is cleaned', () => {
		const rel = recordRelPath({...meta, recordName: 'Report. . '});
		expect(rel).toBe('erp.example.com/com.axelor.studio.db.AppBuilder/42-Report.xml.xml');
	});
});

describe('languageToExtension', () => {
	test.each([
		['xml', 'xml'],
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

	test('never produces a Windows reserved or dotted segment', () => {
		const now = new Date(2026, 11, 19, 12, 0, 0);
		const rel = ghostTextRelPath('CON.', now);
		const base = rel.split('/')[1];
		expect(base).toBe('12-00-00-CON-.txt');
	});
});
