import type {Suggestion} from '../../shared/protocol.js';

type Model = {getLineContent(n: number): string; getLineCount(): number; getLanguageId(): string};
type Position = {lineNumber: number; column: number};
type Item = Suggestion & {range: {startColumn: number; endColumn: number}; insertTextRules?: number; command?: {id: string}};

export function createProvider(languages: {
	CompletionItemKind: Record<string, string>;
	CompletionItemInsertTextRule: {InsertAsSnippet: number};
}, bridge?: boolean, domainPath?: typeof import('./jpql.js').domainPath): {
	provideCompletionItems(model: Model, position: Position): Promise<{suggestions: Item[]; incomplete?: boolean}> | {suggestions: Item[]; incomplete?: boolean};
	provideHover(model: Model, position: Position): {contents: Array<{value: string}>} | undefined;
};
export function clearCatalog(): void;
export function enableEditorLanguages(jpqlLanguage: string): void;
export function models(): Promise<string[]>;
export function previewFields(name: string): Promise<Array<{name: string; label: string}>>;
export function previewRows(name: string, key: string): Promise<{rows: string[][]}>;
