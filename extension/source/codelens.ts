import * as vscode from 'vscode';
import {documents} from './state.js';
import {type Subscriptions} from './vscode.js';

class BridgeCodeLensProvider implements vscode.CodeLensProvider {
	public readonly _onDidChangeCodeLenses = new vscode.EventEmitter<void>();
	public readonly onDidChangeCodeLenses = this._onDidChangeCodeLenses.event;

	provideCodeLenses(document: vscode.TextDocument): vscode.ProviderResult<vscode.CodeLens[]> {
		if (!documents.has(document.uri.toString())) {
			return [];
		}

		const range = new vscode.Range(0, 0, 0, 0);
		const command: vscode.Command = {
			title: 'Axelor Bridge connecté | Déconnecter',
			command: 'axelorBridge.disconnect',
			arguments: [document.uri.toString()],
		};
		return [new vscode.CodeLens(range, command)];
	}
}

export function activate(subscriptions: Subscriptions): void {
	const codeLensProvider = new BridgeCodeLensProvider();
	const codeLensDisposable = vscode.languages.registerCodeLensProvider(
		{pattern: '**/*'},
		codeLensProvider,
	);
	subscriptions.push(codeLensDisposable);
	const refresh = () => {
		codeLensProvider._onDidChangeCodeLenses.fire();
	};

	documents.onAdd(refresh, null, subscriptions);
	documents.onRemove(refresh, null, subscriptions);
}
