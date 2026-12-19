import {describe, expect, it} from 'vitest';
import {checkChange} from './rules';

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
