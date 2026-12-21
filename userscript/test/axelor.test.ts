// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from 'vitest';
import {
	clickToolbar, clickToolbarAsync, detectLanguage, DIALOG_CONFIRM, dialogButton, dialogText, editorInfo, fetchRecord, findEditors, isConflictDialog,
	isDiscardChangesDialog, matchField, openDialogs, parseHash, resolveModel, toolbarButton, toolbarRoot,
} from '../src/axelor.js';
import {
	dialogFrom, DISCARD_DIALOG_857, DISCARD_DIALOG_EN, DISCARD_DIALOG_FR, editorElement, editorFixture, form857, installFetch, moreMenu857, toolbarFixture,
} from './fakes.js';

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
		document.body.firstElementChild!.addEventListener('click', (event) => {
			clicks.push((event.target as HTMLElement).closest('[data-testid^="item:"]')!.getAttribute('data-testid')!);
		});
		expect(clickToolbar('save')).toBe(true);
		expect(clickToolbar('edit')).toBe(false);
		expect(clicks).toEqual(['item:save']);
	});
});

describe('dialogs', () => {
	it('recognises the real "changes will be lost" dialog captured on AOS 9.1.15 (French and English)', () => {
		for (const html of [DISCARD_DIALOG_FR, DISCARD_DIALOG_EN]) {
			document.body.append(dialogFrom(html));
			const [dialog] = openDialogs();
			expect(isDiscardChangesDialog(dialog)).toBe(true);
			expect(isConflictDialog(dialog)).toBe(false);
			expect(dialog.querySelector(DIALOG_CONFIRM)?.textContent).toBe('Ok');
			document.body.innerHTML = '';
		}
	});

	it('does not take other Axelor questions for the "changes will be lost" dialog', () => {
		for (const text of ['Current changes will be saved. Do you want to proceed?', 'Voulez-vous vraiment supprimer cet enregistrement ?', 'Modification concurrente détectée']) {
			document.body.append(dialogFrom(DISCARD_DIALOG_FR.replace('Les modifications en cours seront perdues. Voulez-vous vraiment continuer ?', text)));
			expect(isDiscardChangesDialog(openDialogs()[0])).toBe(false);
			document.body.innerHTML = '';
		}
	});
});

describe('AOS 8.5.7 (no data-testid)', () => {
	it('reads an editor without field name; read-only comes from Monaco', () => {
		document.body.append(form857('inmemory://model/1'));
		const element = editorElement();
		expect(editorInfo(element)).toEqual({uri: 'inmemory://model/1', field: '', language: 'xml', readonly: false});
		vi.stubGlobal('monaco', {editor: {EditorOption: {readOnly: 91}, getEditors: () => [{getDomNode: () => element, getOption: (id: number) => id === 91}]}});
		expect(editorInfo(element)?.readonly).toBe(true);
	});

	it('finds the toolbar of the editor\'s own tab and clicks its buttons', () => {
		const other = form857('inmemory://model/1');
		const mine = form857('inmemory://model/2');
		document.body.append(other, mine);
		const root = toolbarRoot(editorElement(mine));
		expect(root).toBe(mine);
		const clicked: Element[] = [];
		document.body.addEventListener('click', (event) => clicked.push((event.target as Element).closest('button')!));
		expect(clickToolbar('save', root)).toBe(true);
		expect(clicked).toEqual([toolbarButton('save', root)]);
		expect(mine.contains(clicked[0])).toBe(true);
		expect(clickToolbar('edit', root)).toBe(false);
	});

	it('has no save button in read mode', () => {
		document.body.append(form857('inmemory://model/1', {icons: ['add', 'edit', 'arrow_back', 'arrow_drop_down']}));
		const root = toolbarRoot(editorElement());
		expect(toolbarButton('save', root)).toBeUndefined();
		expect(toolbarButton('edit', root)).toBeDefined();
	});

	it('refreshes through the "more" menu, ignoring a menu already in the page', async () => {
		const tab = form857('inmemory://model/1');
		const stale = moreMenu857();
		document.body.append(tab, stale);
		const root = toolbarRoot(editorElement());
		let opened: HTMLElement | undefined;
		toolbarButton('more', root)!.addEventListener('click', () => {
			setTimeout(() => {
				opened = moreMenu857();
				document.body.append(opened);
			}, 10);
		});
		const refreshed: string[] = [];
		document.body.addEventListener('click', (event) => {
			const menu = (event.target as Element).closest('[data-popper-placement]');
			if (menu) {
				refreshed.push(menu === stale ? 'stale' : 'opened');
			}
		});
		expect(await clickToolbarAsync('refresh', root)).toBe(true);
		expect(opened).toBeDefined();
		expect(refreshed).toEqual(['opened']);
	});

	it('recognises the "changes will be lost" dialog and its buttons', () => {
		document.body.append(dialogFrom(DISCARD_DIALOG_857));
		const [dialog] = openDialogs();
		expect(isDiscardChangesDialog(dialog)).toBe(true);
		expect(dialogText(dialog)).toBe('Les modifications en cours seront perdues. Voulez-vous vraiment continuer ?');
		expect(dialogButton(dialog, 'confirm')?.textContent).toBe('Ok');
		expect(dialogButton(dialog, 'cancel')?.textContent).toBe('Annuler');
	});

	it('still prefers data-testid buttons on AOS 9.1.15', () => {
		document.body.append(dialogFrom(DISCARD_DIALOG_FR));
		const [dialog] = openDialogs();
		expect(dialogButton(dialog, 'confirm')).toBe(dialog.querySelector(DIALOG_CONFIRM));
	});
});

describe('matchField', () => {
	it('finds the one string field holding the editor text, line endings ignored', () => {
		expect(matchField({id: 1, name: 'x', xml: '<a/>\r\n'}, '<a/>\n')).toEqual(['xml']);
	});

	it('returns every match when several fields hold the text', () => {
		expect(matchField({name: 'same', xml: 'same'}, 'same')).toEqual(['name', 'xml']);
	});

	it('never matches an empty editor', () => {
		expect(matchField({xml: '', name: ''}, '')).toEqual([]);
	});

	it('finds nothing when the editor holds unsaved edits', () => {
		expect(matchField({xml: 'saved'}, 'edited')).toEqual([]);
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

describe('detectLanguage', () => {
	const groovy = '<action-script name="a"><script language="groovy" transactional="true"><![CDATA[ x ]]></script></action-script>';
	it('uses the language declared by an action script', () => {
		expect(detectLanguage(groovy, 'xml')).toBe('groovy');
		expect(detectLanguage(groovy.replace('groovy', 'js'), 'xml')).toBe('javascript');
	});

	it('keeps the editor language otherwise', () => {
		expect(detectLanguage('<form/>', 'xml')).toBe('xml');
		expect(detectLanguage(groovy, 'json')).toBe('json');
		expect(detectLanguage(groovy.replace('groovy', 'cobol'), 'xml')).toBe('xml');
	});
});
