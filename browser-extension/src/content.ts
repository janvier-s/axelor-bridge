import {startBridge} from '../../userscript/src/bridge.js';
import {BUILD_ID, log} from '../../userscript/src/log.js';

// Runs in the page's own world, like the userscript. It can be injected twice
// (persistent script, then the toolbar click): start only once.
const flag = '__axelorBridgeStarted';
const scope = globalThis as unknown as Record<string, boolean>;
if (!scope[flag]) {
	scope[flag] = true;
	log('build', BUILD_ID);
	startBridge();
}
