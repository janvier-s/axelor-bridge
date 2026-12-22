import type {Assist, Assisted} from '../../shared/protocol.js';
import {textRevision} from '../../shared/rules.js';
import {createProvider, enableEditorLanguages, models, previewFields, previewRows} from './engine.js';
import {domainPath, JPQL_LANG} from './jpql.js';

enableEditorLanguages(JPQL_LANG);

// The engine uses symbolic kind names here. VS Code maps those to its own enum.
const provider = createProvider({
	CompletionItemKind: new Proxy<Record<string, string>>({}, {get: (_, name) => String(name)}),
	CompletionItemInsertTextRule: {InsertAsSnippet: 1},
}, true, domainPath);

export async function assist(request: Assist, text: string, language: string): Promise<Assisted> {
	const reply: Assisted = {type: 'assisted', id: request.id, items: []};
	switch (request.op) {
		case 'models':
			reply.items = (await models()).map(label => ({label}));
			return reply;
		case 'fields':
			reply.items = (await previewFields(request.model)).map(f => ({label: f.name, detail: f.label}));
			return reply;
		case 'preview': {
			const {rows} = await previewRows(request.model, request.key);
			reply.items = rows.map(([label, detail]) => ({label, detail}));
			return reply;
		}
	}
	if (request.revision !== textRevision(text)) return reply;
	const lines = text.split(/\r\n?|\n/);
	const {line, column} = request;
	if (line > lines.length || column > lines[line - 1].length + 1) return reply;
	const model = {
		getLineContent: (number: number) => lines[number - 1],
		getLineCount: () => lines.length,
		getLanguageId: () => language,
	};
	const position = {lineNumber: line, column};
	if (request.op === 'hover') {
		const hover = await provider.provideHover(model, position);
		reply.items = hover?.contents.map(({value}) => ({label: value})) ?? [];
	} else {
		const result = await provider.provideCompletionItems(model, position);
		reply.incomplete = result.incomplete;
		reply.items = result.suggestions.map(item => ({
			label: item.label, kind: item.kind, insertText: item.insertText, filterText: item.filterText,
			detail: item.detail, documentation: item.documentation,
			snippet: item.insertTextRules === 1, suggest: item.command?.id === 'editor.action.triggerSuggest',
			start: item.range.startColumn - 1, end: item.range.endColumn - 1,
		}));
	}

	return reply;
}
