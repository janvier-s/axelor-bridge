import {describe, expect, it} from 'vitest';
import {checkChange, eolOf, sameText, withEol} from './rules';

describe('checkChange', () => {
	it('blocks clearing a non-empty document', () => {
		expect(checkChange('abc', '')).toBe('block');
	});

	it('applies when both sides are empty', () => {
		expect(checkChange('', '')).toBe('apply');
	});

	it('treats whitespace-only previous text as empty', () => {
		expect(checkChange('   \n', '')).toBe('apply');
	});

	it('asks for confirmation when text shrinks below half', () => {
		expect(checkChange('a'.repeat(100), 'a'.repeat(49))).toBe('confirm');
	});

	it('applies when text shrinks to exactly half', () => {
		expect(checkChange('a'.repeat(100), 'a'.repeat(50))).toBe('apply');
	});

	it('always applies growth', () => {
		expect(checkChange('a', 'a'.repeat(1000))).toBe('apply');
	});
});

describe('line endings', () => {
	it('detects CRLF and LF', () => {
		expect(eolOf('a\r\nb')).toBe('\r\n');
		expect(eolOf('a\nb')).toBe('\n');
		expect(eolOf('ab')).toBe('\n');
	});

	it('converts both ways, also mixed text', () => {
		expect(withEol('a\nb\r\nc', '\r\n')).toBe('a\r\nb\r\nc');
		expect(withEol('a\r\nb\nc', '\n')).toBe('a\nb\nc');
	});

	it('compares texts ignoring line endings only', () => {
		expect(sameText('a\r\nb', 'a\nb')).toBe(true);
		expect(sameText('a\r\nb', 'a\nb\n')).toBe(false);
	});
});
