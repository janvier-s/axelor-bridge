import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, test} from 'vitest';
import {History} from './history.js';

let dir: string;
beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), 'axelor-history-'));
});
afterEach(async () => {
	await rm(dir, {recursive: true, force: true});
});

const meta = {trigger: 'open' as const, version: 1, origin: 'erp.example.com'};
const p = 'host/model/12-name.xml.xml';

describe('History', () => {
	test('snapshot then list returns one entry with trigger', async () => {
		const h = new History(dir);
		const oid = await h.snapshot(p, '<a/>', meta);
		expect(oid).toBeTypeOf('string');
		const l = await h.list(p);
		expect(l).toHaveLength(1);
		expect(l[0].message).toContain('open');
		expect(l[0].oid).toBe(oid);
		expect(l[0].date).toBeInstanceOf(Date);
	});

	test('identical text is deduped', async () => {
		const h = new History(dir);
		await h.snapshot(p, 'x', meta);
		expect(await h.snapshot(p, 'x', {...meta, trigger: 'axelor-save'})).toBeUndefined();
		expect(await h.list(p)).toHaveLength(1);
	});

	test('files keep separate histories', async () => {
		const h = new History(dir);
		await h.snapshot(p, 'same', meta);
		await h.snapshot('host/model/13-other.xml.xml', 'same', meta);
		await h.snapshot(p, 'changed', meta);
		expect(await h.list(p)).toHaveLength(2);
		expect(await h.list('host/model/13-other.xml.xml')).toHaveLength(1);
	});

	test('read returns exact older text', async () => {
		const h = new History(dir);
		const text = '<a><![CDATA[\r\nx\r\n]]></a>\r\n';
		const oid = await h.snapshot(p, text, meta);
		await h.snapshot(p, 'newer', meta);
		expect(await h.read(p, oid!)).toBe(text);
	});

	test('concurrent snapshots of different files all land', async () => {
		const h = new History(dir);
		const paths = [1, 2, 3, 4].map((i) => `host/m/${i}-n.xml.xml`);
		await Promise.all(paths.map((f, i) => h.snapshot(f, `text ${i}`, meta)));
		for (const [i, f] of paths.entries()) {
			const l = await h.list(f);
			expect(l).toHaveLength(1);
			expect(await h.read(f, l[0].oid)).toBe(`text ${i}`);
		}
	});

	test('concurrent identical snapshots of one file yield one entry', async () => {
		const h = new History(dir);
		const r = await Promise.all([h.snapshot(p, 'same', meta), h.snapshot(p, 'same', meta)]);
		expect(r.filter((x) => x !== undefined)).toHaveLength(1);
		expect(await h.list(p)).toHaveLength(1);
	});

	test('message omits missing origin/version', async () => {
		const h = new History(dir);
		await h.snapshot(p, 'a', {trigger: 'restore'});
		expect((await h.list(p))[0].message).toBe(`restore ${p}`);
	});
});
