import {describe, expect, it} from 'vitest';
import {isAllowedOrigin, normaliseOrigin, wildcardForOrigin} from './origin.js';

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
		const wild = ['https://*.erp.example.com'];

		it('matches subdomains over the same scheme', () => {
			expect(isAllowedOrigin('https://prod.erp.example.com', wild)).toBe(true);
			expect(isAllowedOrigin('https://maquette-a.erp.example.com', wild)).toBe(true);
		});

		it('rejects the bare domain, other schemes, other ports and lookalikes', () => {
			expect(isAllowedOrigin('https://erp.example.com', wild)).toBe(false);
			expect(isAllowedOrigin('http://prod.erp.example.com', wild)).toBe(false);
			expect(isAllowedOrigin('https://prod.erp.example.com:8443', wild)).toBe(false);
			expect(isAllowedOrigin('https://prod.erp.example.com.evil.com', wild)).toBe(false);
			expect(isAllowedOrigin('https://evilerp.example.com', wild)).toBe(false);
			expect(isAllowedOrigin('https://x.erp.example.org', wild)).toBe(false);
		});
	});
});

describe('normaliseOrigin', () => {
	it('returns canonical http/https origins and rejects others', () => {
		expect(normaliseOrigin('https://ERP.Example.com/foo')).toBe('https://erp.example.com');
		expect(normaliseOrigin('http://localhost:8080/')).toBe('http://localhost:8080');
		expect(normaliseOrigin('chrome-extension://abc')).toBeUndefined();
		expect(normaliseOrigin('file:///tmp/x')).toBeUndefined();
		expect(normaliseOrigin('null')).toBeUndefined();
		expect(normaliseOrigin(undefined)).toBeUndefined();
	});
});

describe('wildcardForOrigin', () => {
	it('builds a wildcard for subdomains while preserving scheme and port', () => {
		expect(wildcardForOrigin('https://prod.erp.example.com')).toBe('https://*.erp.example.com');
		expect(wildcardForOrigin('https://erp.example.com:8443')).toBe('https://*.example.com:8443');
	});

	it('returns undefined for bare domains, localhost, IPs and two-part public suffixes', () => {
		expect(wildcardForOrigin('https://example.com')).toBeUndefined();
		expect(wildcardForOrigin('http://localhost:8080')).toBeUndefined();
		expect(wildcardForOrigin('http://127.0.0.1:8080')).toBeUndefined();
		expect(wildcardForOrigin('http://[::1]:8080')).toBeUndefined();
		expect(wildcardForOrigin('https://erp.co.uk')).toBeUndefined();
		expect(wildcardForOrigin('https://erp.gouv.fr')).toBeUndefined();
	});
});
