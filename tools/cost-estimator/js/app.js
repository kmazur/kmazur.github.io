import { SLIDER_KEYS } from './constants.js';
import { config } from './state.js';
import { decodeConfig } from './url-state.js';
import { syncControlValue, update } from './ui.js';
import { bindEvents } from './events.js';

Object.assign(config, decodeConfig(location.hash));
for (const key of SLIDER_KEYS) syncControlValue(key);
bindEvents();
update();
