export type Selection = {start: number; end: number};

export type AxelorMeta = {
	origin: string;
	model: string;
	id: number;
	field: string;
	version: number;
	language: string;
	recordName: string;
};

/** GhostText-compatible text message (no `type` field). */
export type TextMessage = {
	title?: string;
	url?: string;
	syntax?: string;
	text: string;
	selections: Selection[];
	axelor?: AxelorMeta;
};

/** Browser -> VS Code typed messages. */
export type RemoteVersionMessage = {
	type: 'remoteVersion';
	version: number;
	updatedBy: string;
	updatedOn: string;
	serverText: string;
};

export type SaveResultMessage = {
	type: 'saveResult';
	ok: boolean;
	version?: number;
	serverText?: string;
	error?: 'conflict' | 'readonly' | 'other';
	message?: string;
};

export type ReloadedMessage = {
	type: 'reloaded';
	version: number;
	text: string;
};

export type ConfirmDeclinedMessage = {type: 'confirmDeclined'};

/** VS Code -> browser typed messages. */
export type SaveMessage = {type: 'save'};

export type ReloadAndApplyMessage = {type: 'reloadAndApply'; text: string};

export type ConfigMessage = {
	type: 'config';
	saveToAxelor: boolean;
	pollSeconds: number;
};

export type FocusMessage = {type: 'focus'};

export type BrowserMessage =
	| RemoteVersionMessage
	| SaveResultMessage
	| ReloadedMessage
	| ConfirmDeclinedMessage;

export type VsCodeMessage =
	| SaveMessage
	| ReloadAndApplyMessage
	| ConfigMessage
	| FocusMessage;

export type TypedMessage = BrowserMessage | VsCodeMessage;

export type Message = TextMessage | TypedMessage;

type Obj = Record<string, unknown>;

const isObj = (value: unknown): value is Obj =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const isString = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number => typeof value === 'number';
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';
const isOptional = (value: unknown, check: (v: unknown) => boolean): boolean =>
	value === undefined || check(value);

const isSelection = (value: unknown): value is Selection =>
	isObj(value) && isNumber(value.start) && isNumber(value.end);

const isAxelorMeta = (value: unknown): value is AxelorMeta =>
	isObj(value)
	&& isString(value.origin)
	&& isString(value.model)
	&& isNumber(value.id)
	&& isString(value.field)
	&& isNumber(value.version)
	&& isString(value.language)
	&& isString(value.recordName);

const isTextMessage = (value: Obj): boolean =>
	isOptional(value.title, isString)
	&& isOptional(value.url, isString)
	&& isOptional(value.syntax, isString)
	&& isString(value.text)
	&& Array.isArray(value.selections)
	&& value.selections.every(isSelection)
	&& isOptional(value.axelor, isAxelorMeta);

const SAVE_ERRORS = ['conflict', 'readonly', 'other'];

function isTypedMessage(value: Obj): boolean {
	switch (value.type) {
		case 'remoteVersion':
			return isNumber(value.version)
				&& isString(value.updatedBy)
				&& isString(value.updatedOn)
				&& isString(value.serverText);
		case 'saveResult':
			return isBoolean(value.ok)
				&& isOptional(value.version, isNumber)
				&& isOptional(value.serverText, isString)
				&& (value.error === undefined || (isString(value.error) && SAVE_ERRORS.includes(value.error)))
				&& isOptional(value.message, isString);
		case 'reloaded':
			return isNumber(value.version) && isString(value.text);
		case 'confirmDeclined':
			return true;
		case 'save':
			return true;
		case 'reloadAndApply':
			return isString(value.text);
		case 'config':
			return isBoolean(value.saveToAxelor) && isNumber(value.pollSeconds);
		case 'focus':
			return true;
		default:
			return false;
	}
}

/**
 * Parses a raw websocket/postMessage payload. Returns `undefined` for invalid
 * JSON, non-object payloads, unknown `type` values, or wrong field shapes.
 */
export function parseMessage(raw: string): Message | undefined {
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch {
		return undefined;
	}

	if (!isObj(value)) {
		return undefined;
	}

	if ('type' in value) {
		return isTypedMessage(value) ? (value as TypedMessage) : undefined;
	}

	return isTextMessage(value) ? (value as TextMessage) : undefined;
}
