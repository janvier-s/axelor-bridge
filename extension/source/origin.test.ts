import {describe, expect, it} from 'vitest';
import {isAllowedOrigin} from './origin.js';

const defaults = ['http://localhost:8080'];

describe('isAllowedOrigin', () => {
	it('allows chrome extensions', () => {
		expect(isAllowedOrigin('chrome-extension://abc', defaults)).toBe(true);
	});

	it('allows firefox extensions', () => {
		expect(isAllowedOrigin('moz-extension://x', defaults)).toBe(true);
	});

	it('allows the default Axelor origin', () => {
		expect(isAllowedOrigin('http://localhost:8080', defaults)).toBe(true);
	});

	it('rejects unknown origins', () => {
		expect(isAllowedOrigin('https://evil.com', defaults)).toBe(false);
	});

	it('rejects a missing origin', () => {
		expect(isAllowedOrigin(undefined, defaults)).toBe(false);
	});

	it('rejects lookalikes and garbage', () => {
		expect(isAllowedOrigin('http://localhost:8080.evil.com', defaults)).toBe(false);
		expect(isAllowedOrigin('http://localhost:80800', defaults)).toBe(false);
		expect(isAllowedOrigin('not a url', defaults)).toBe(false);
		expect(isAllowedOrigin('null', defaults)).toBe(false);
	});

	it('ignores a trailing slash in the allow-list', () => {
		expect(isAllowedOrigin('https://erp.example.com', ['https://erp.example.com/'])).toBe(true);
	});
});
