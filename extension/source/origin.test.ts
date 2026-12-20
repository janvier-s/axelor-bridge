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

	describe('wildcard entries', () => {
		const wild = ['https://*.aos.pok.biz'];

		it('matches subdomains over the same scheme', () => {
			expect(isAllowedOrigin('https://prod.aos.pok.biz', wild)).toBe(true);
			expect(isAllowedOrigin('https://aos-maquette-a.aos.pok.biz', wild)).toBe(true);
		});

		it('rejects the bare domain, other schemes, other ports and lookalikes', () => {
			expect(isAllowedOrigin('https://aos.pok.biz', wild)).toBe(false);
			expect(isAllowedOrigin('http://prod.aos.pok.biz', wild)).toBe(false);
			expect(isAllowedOrigin('https://prod.aos.pok.biz:8443', wild)).toBe(false);
			expect(isAllowedOrigin('https://prod.aos.pok.biz.evil.com', wild)).toBe(false);
			expect(isAllowedOrigin('https://evilaos.pok.biz', wild)).toBe(false);
			expect(isAllowedOrigin('https://x.aos.pok.mobi', wild)).toBe(false);
		});
	});
});
