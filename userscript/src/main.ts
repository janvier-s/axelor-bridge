import {startBridge} from './bridge.js';
import {BUILD_ID, log} from './log.js';

log('build', BUILD_ID);
startBridge();
