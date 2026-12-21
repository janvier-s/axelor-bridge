import {it, expect} from 'vitest';
import {declaration} from './definition.js';

it('finds the active local declaration outside comments and closed scopes', () => {
	const text = 'def p = value\n// def p = bogus\nif (ok) { def p = inner }\n';
	expect(declaration(text, 'p')).toBe(4);
	expect(declaration('def p = 1\nif (ok) { def p = 2\n', 'p')).toBe(24);
	expect(declaration('/* def foo */ "def foo"\n', 'foo')).toBeUndefined();
	expect(declaration('def p = 1\nother.', 'p')).toBeUndefined();
});
