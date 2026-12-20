import {originPattern, scriptId} from './site.js';

const CONTENT_FILE = 'content.js';
const MENU_ID = 'disable-site';

async function inject(tabId: number): Promise<void> {
	await chrome.scripting.executeScript({target: {tabId}, files: [CONTENT_FILE], world: 'MAIN'});
}

async function enableSite(pattern: string): Promise<void> {
	const id = scriptId(pattern);
	const known = await chrome.scripting.getRegisteredContentScripts({ids: [id]});
	if (known.length === 0) {
		await chrome.scripting.registerContentScripts([{
			id,
			matches: [pattern],
			js: [CONTENT_FILE],
			world: 'MAIN',
			runAt: 'document_idle',
			persistAcrossSessions: true,
		}]);
	}
}

async function disableSite(pattern: string): Promise<void> {
	await chrome.scripting.unregisterContentScripts({ids: [scriptId(pattern)]}).catch(() => undefined);
	await chrome.permissions.remove({origins: [pattern]}).catch(() => undefined);
}

async function badge(tabId: number, text: string, color: string): Promise<void> {
	await chrome.action.setBadgeBackgroundColor({tabId, color});
	await chrome.action.setBadgeText({tabId, text});
}

// Toolbar click: run now (activeTab), and ask once to keep running on this site.
chrome.action.onClicked.addListener(async tab => {
	const pattern = originPattern(tab.url);
	if (tab.id === undefined || !pattern) {
		return;
	}

	try {
		await inject(tab.id);
	} catch {
		await badge(tab.id, '!', '#b3261e');
		return;
	}

	const granted = await chrome.permissions.contains({origins: [pattern]})
		|| await chrome.permissions.request({origins: [pattern]}).catch(() => false);
	if (granted) {
		await enableSite(pattern);
		await badge(tab.id, 'ON', '#1a7f37');
	} else {
		// Works for this page load only.
		await badge(tab.id, '1x', '#9a6700');
	}
});

chrome.runtime.onInstalled.addListener(() => {
	chrome.contextMenus.create({id: MENU_ID, title: 'Désactiver Axelor Bridge sur ce site', contexts: ['action']});
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
	const pattern = originPattern(tab?.url);
	if (info.menuItemId === MENU_ID && pattern && tab?.id !== undefined) {
		await disableSite(pattern);
		await badge(tab.id, '', '#000000');
		await chrome.tabs.reload(tab.id);
	}
});
