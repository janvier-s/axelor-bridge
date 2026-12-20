import {describe, expect, it} from 'vitest';
import {originPattern, scriptId} from '../src/site.js';

describe('originPattern', () => {
	it('covers the whole origin, keeping the port', () => {
		expect(originPattern('https://erp.example.com/#/ds/x/edit/1')).toBe('https://erp.example.com/*');
		expect(originPattern('http://localhost:8080/axelor-erp/')).toBe('http://localhost:8080/*');
	});

	it('refuses pages the extension cannot run on', () => {
		expect(originPattern('chrome://extensions')).toBeUndefined();
		expect(originPattern('file:///tmp/a.html')).toBeUndefined();
		expect(originPattern('not a url')).toBeUndefined();
		expect(originPattern(undefined)).toBeUndefined();
	});

	it('gives each pattern its own script id', () => {
		expect(scriptId('https://a.example/*')).not.toBe(scriptId('https://b.example/*'));
	});
});
