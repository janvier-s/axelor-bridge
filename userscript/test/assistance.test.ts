// @vitest-environment jsdom
import {expect, it, vi, afterEach} from 'vitest';
import {textRevision} from '../../shared/rules.js';
import {clearCatalog} from '../src/engine.js';
import {assist} from '../src/assistance.js';

afterEach(() => { clearCatalog(); vi.unstubAllGlobals(); });

it('completes JPQL paths in domains only, including FROM and JOIN aliases', async () => {
	vi.stubGlobal('fetch', async (url: URL) => Response.json({status: 0, data: url.pathname.endsWith('/models')
		? ['org.test.Person', 'org.test.Team'] : {fields: url.pathname.endsWith('Team')
			? [{name: 'teamName', type: 'STRING'}]
			: [{name: 'amount', type: 'DECIMAL'}, {name: 'team', type: 'MANY_TO_ONE', target: 'org.test.Team'}]}}));
	const complete = async (expr: string, tag = 'domain') => {
		const start = '<action-view model="org.test.Person"><' + tag + '><![CDATA[\n';
		const text = start + expr + ']]></' + tag.split(' ')[0] + '></action-view>';
		return (await assist({type: 'assist', id: 1, op: 'complete', revision: textRevision(text),
			line: 2, column: expr.length + 1}, text, 'xml')).items.map(i => i.label);
	};
	expect(await complete('self.am')).toContain('amount');
	expect(await complete('self.team.')).toContain('teamName');
	expect(await complete('exists (select 1 from Person p where p.')).toContain('amount');
	expect(await complete('exists (select 1 from Person p join p.team t where t.')).toContain('teamName');
	expect(await complete(':self.')).toEqual([]);
	expect(await complete('self.', 'label')).toEqual([]);
	expect(await complete('__repo__(Person).', 'script language="js"')).toEqual([]);
});

it('returns snippets, Groovy in XML, field paths and hover without standalone Monaco', async () => {
	const ask = async (text: string, language = 'groovy', op: 'complete' | 'hover' = 'complete') =>
		assist({type: 'assist', id: 1, op, revision: textRevision(text.replace('|', '')), line: 1, column: text.indexOf('|') + 1}, text.replace('|', ''), language);
	expect((await ask('__repo__(Person).all().fi|')).items).toContainEqual(expect.objectContaining({label: 'filter', snippet: true, start: 23}));
	expect((await ask('<script language="groovy"><![CDATA[__repo__(Person).|]]></script>', 'xml')).items.some(i => i.label === 'find')).toBe(true);
	expect((await ask('__us|er__', 'groovy', 'hover')).items[0].label).toContain('Utilisateur');
	vi.stubGlobal('fetch', async (url: URL) => Response.json({status: 0, data: url.pathname.endsWith('/models')
		? ['org.test.Person'] : {fields: [{name: 'amount', type: 'DECIMAL'}]}}));
	expect((await ask('__repo__(Person).all().order("am|")')).items.map(i => i.label)).toContain('amount');
});

it('previews only explicitly selected public scalars and up to ten rows', async () => {
	const model = 'org.test.Person';
	const fetchMock = vi.fn(async (url: URL) => Response.json({status: 0, data:
		url.pathname.endsWith('/models') ? [model] : url.pathname.includes('/fields/') ?
			{fields: [{name: 'amount', type: 'DECIMAL'}, {name: 'secret', type: 'STRING'},
				{name: 'api_key', type: 'STRING'}, {name: 'private_key', type: 'STRING'}, {name: 'description', large: true, type: 'STRING'}]} :
			Array.from({length: 12}, (_, id) => ({id, amount: 7, hidden: 'private'}))}));
	vi.stubGlobal('fetch', fetchMock);
	const preview = (key: string) => assist({type: 'assist', id: 2, op: 'preview', model, key}, '', 'xml');
	await expect(preview('secret')).rejects.toThrow();
	await expect(preview('api_key')).rejects.toThrow();
	await expect(preview('private_key')).rejects.toThrow();
	await expect(preview('description')).rejects.toThrow();
	const result = await preview('amount');
	expect(result.items).toHaveLength(10);
	expect(result.items[0]).toEqual({label: '0', detail: '7'});
	expect(JSON.stringify(result)).not.toContain('private');
	expect(fetchMock.mock.calls.filter(([url]) => url.pathname.endsWith('/search'))).toHaveLength(1);
});

it('ignores a cursor in a different document revision', async () => {
	const reply = await assist({type: 'assist', id: 1, op: 'complete', line: 1, column: 24, revision: 1}, '__repo__(Person).all().', 'groovy');
	expect(reply.items).toEqual([]);
});

it('stops preview on access denial', async () => {
	vi.stubGlobal('fetch', async () => new Response('', {status: 403}));
	await expect(assist({type: 'assist', id: 1, op: 'models'}, '', 'xml')).rejects.toThrow();
});
