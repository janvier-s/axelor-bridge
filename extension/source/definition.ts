// Small lexical lookup for Groovy locals. Do not follow an object's member into
// a similarly named variable, or cross a script boundary in an XML action.
export function declaration(before: string, word: string): number | undefined {
	if (/\.\s*$/.test(before)) return undefined;
	const start = before.lastIndexOf('<![CDATA[');
	if (start !== -1 && before.lastIndexOf(']]>') > start) return undefined;
	const offset = start < 0 ? 0 : start + '<![CDATA['.length;
	const scopes: Array<number | undefined> = [undefined];
	const tokens = /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[{}]|\b(?:def|var|boolean|int|long|double|[A-Z]\w*(?:<[^>\n]+>)?)\s+([A-Za-z_]\w*)/g;
	for (const match of before.slice(offset).matchAll(tokens)) {
		if (match[0] === '{') scopes.push(undefined);
		else if (match[0] === '}' && scopes.length > 1) scopes.pop();
		else if (match[1] === word) scopes[scopes.length - 1] = offset + match.index! + match[0].length - word.length;
	}

	return scopes.reverse().find(index => index !== undefined);
}
