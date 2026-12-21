import {describe, expect, it} from 'vitest';
import {textRevision} from './rules';
import {parseMessage} from './protocol';

describe('parseMessage', () => {
	it('accepts assistance and rejects unknown operations, positions and malformed suggestions', () => {
		const request = {type: 'assist', id: 1, op: 'complete', revision: textRevision('aa'), line: 1, column: 3};
		const parse = (data: unknown) => parseMessage(JSON.stringify(data));
		expect(parse(request)).toEqual(request);
		expect(parse({...request, revision: undefined})).toBeUndefined();
		expect(textRevision('a\r\nb')).toBe(textRevision('a\nb'));
		expect(textRevision('a\nb')).not.toBe(textRevision('a\nc'));
		expect(parse({...request, op: 'fetch'})).toBeUndefined();
		expect(parse({...request, line: -1})).toBeUndefined();
		expect(parse({type: 'assisted', id: 1, items: [{label: true}]})).toBeUndefined();
		expect(parse({type: 'assist', id: 2, op: 'preview', model: '../foo', key: 'name'})).toBeUndefined();
	});
	it('parses a plain GhostText message as TextMessage', () => {
		const raw = JSON.stringify({
			title: 'Some title',
			url: 'https://example.com',
			syntax: 'javascript',
			text: 'hello',
			selections: [{start: 0, end: 5}],
		});
		expect(parseMessage(raw)).toEqual({
			title: 'Some title',
			url: 'https://example.com',
			syntax: 'javascript',
			text: 'hello',
			selections: [{start: 0, end: 5}],
		});
	});

	it('parses a TextMessage carrying axelor metadata', () => {
		const axelor = {
			origin: 'https://axelor.example',
			model: 'com.axelor.studio.db.View',
			id: 42,
			field: 'xml',
			version: 3,
			language: 'en',
			recordName: 'My view',
		};
		const raw = JSON.stringify({text: 'x', selections: [], axelor});
		expect(parseMessage(raw)).toEqual({text: 'x', selections: [], axelor});
	});

	it('parses {type:"save"}', () => {
		expect(parseMessage('{"type":"save"}')).toEqual({type: 'save'});
	});

	it('parses a typed message with its fields', () => {
		const raw = JSON.stringify({type: 'config', saveToAxelor: true, pollSeconds: 5});
		expect(parseMessage(raw)).toEqual({type: 'config', saveToAxelor: true, pollSeconds: 5});
	});

	it('parses a saveResult with an error code', () => {
		const raw = JSON.stringify({type: 'saveResult', ok: false, error: 'conflict', message: 'stale'});
		expect(parseMessage(raw)).toEqual({type: 'saveResult', ok: false, error: 'conflict', message: 'stale'});
	});

	it('returns undefined for invalid JSON', () => {
		expect(parseMessage('not json')).toBeUndefined();
	});

	it('returns undefined for an unknown type', () => {
		expect(parseMessage('{"type":"unknown"}')).toBeUndefined();
	});

	it('returns undefined for non-object JSON', () => {
		expect(parseMessage('null')).toBeUndefined();
		expect(parseMessage('5')).toBeUndefined();
		expect(parseMessage('"text"')).toBeUndefined();
	});

	it('returns undefined when TextMessage is missing text or selections', () => {
		expect(parseMessage('{"selections":[]}')).toBeUndefined();
		expect(parseMessage('{"text":"x"}')).toBeUndefined();
	});

	it('returns undefined when TextMessage has wrong field types', () => {
		expect(parseMessage('{"text":1,"selections":[]}')).toBeUndefined();
		expect(parseMessage('{"text":"x","selections":{}}')).toBeUndefined();
		expect(parseMessage('{"text":"x","selections":[{"start":"0","end":1}]}')).toBeUndefined();
		expect(parseMessage('{"text":"x","selections":[],"title":3}')).toBeUndefined();
	});

	it('returns undefined when axelor metadata is malformed', () => {
		expect(parseMessage('{"text":"x","selections":[],"axelor":{"origin":"o"}}')).toBeUndefined();
	});

	it('returns undefined when a typed message has wrong field types', () => {
		expect(parseMessage('{"type":"config","saveToAxelor":"yes","pollSeconds":5}')).toBeUndefined();
		expect(parseMessage('{"type":"reloaded","version":"1","text":"x"}')).toBeUndefined();
		expect(parseMessage('{"type":"reloadAndApply"}')).toBeUndefined();
		expect(parseMessage('{"type":"saveResult","ok":true,"error":"bogus"}')).toBeUndefined();
	});
});
