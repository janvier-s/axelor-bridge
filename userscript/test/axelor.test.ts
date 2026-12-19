// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from 'vitest';
import {clickToolbar, editorInfo, fetchRecord, findEditors, parseHash, resolveModel} from '../src/axelor.js';
import {editorElement, editorFixture, installFetch, toolbarFixture} from './fakes.js';

afterEach(() => {
	document.body.innerHTML = '';
	vi.unstubAllGlobals();
});

describe('parseHash', () => {
	it('reads action and id from a form hash', () => {
		expect(parseHash('#/ds/action-meta-actions/edit/6552')).toEqual({action: 'action-meta-actions', id: 6552});
	});

	it('ignores list views', () => {
		expect(parseHash('#/ds/action-meta-actions/list/1')).toBeUndefined();
		expect(parseHash('#/ds/action-meta-actions')).toBeUndefined();
	});
});

describe('editorInfo', () => {
	it('reads field, language and read-only state from the verified DOM chain', () => {
		document.body.append(editorFixture('inmemory://model/1', {readonly: true}));
		const [element] = findEditors(document);
		expect(element).toBe(editorElement());
		expect(editorInfo(element)).toEqual({uri: 'inmemory://model/1', field: 'xml', language: 'xml', readonly: true});
	});

	it('is undefined outside a field wrapper', () => {
		document.body.innerHTML = '<div class="monaco-editor" data-uri="inmemory://model/9"></div>';
		expect(editorInfo(editorElement())).toBeUndefined();
	});
});

describe('clickToolbar', () => {
	it('clicks the verified toolbar item and reports a missing one', () => {
		document.body.append(toolbarFixture(['new', 'save', 'back']));
		const clicks: string[] = [];
		document.body.addEventListener('click', (event) => {
			clicks.push((event.target as HTMLElement).closest('[data-testid^="item:"]')!.getAttribute('data-testid')!);
		});
		expect(clickToolbar('save')).toBe(true);
		expect(clickToolbar('edit')).toBe(false);
		expect(clicks).toEqual(['item:save']);
	});
});

describe('record access', () => {
	it('resolves the model once and reads the record', async () => {
		const fetchMock = installFetch(47_999, {id: 6552, version: 4, name: 'my-action', xml: '<x/>'});
		expect(await resolveModel('action-meta-actions')).toBe('com.axelor.meta.db.MetaAction');
		expect(await resolveModel('action-meta-actions')).toBe('com.axelor.meta.db.MetaAction');
		expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/ws/action'))).toHaveLength(1);
		expect(await fetchRecord('com.axelor.meta.db.MetaAction', 6552, 'xml')).toEqual({
			version: 4,
			updatedBy: 'Admin',
			updatedOn: '2026-12-19T10:00:00Z',
			text: '<x/>',
			name: 'my-action',
		});
	});
});
