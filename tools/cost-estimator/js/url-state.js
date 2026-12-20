import {
  CONTEXT_WINDOWS, EFFORT_LEVELS, PROVIDERS, SLIDER_KEYS, TASK_PROFILES,
  TOOL_MIX_OPTIONS, UNCERTAINTY_OPTIONS, getSliderRange, sliderValue,
} from './constants.js';
import { getModel } from './simulation.js';
import { config, DEFAULT_CONFIG } from './state.js';

const choices = {
  effort: Object.keys(EFFORT_LEVELS),
  taskProfile: Object.keys(TASK_PROFILES),
  toolMix: Object.keys(TOOL_MIX_OPTIONS),
  uncertainty: Object.keys(UNCERTAINTY_OPTIONS),
  cacheTTL: ['5m', '1h'],
  contextWindow: CONTEXT_WINDOWS,
};

export function budgetValue(value) {
  return Number.isFinite(value) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, value)) : 0;
}

export function decodeConfig(hash) {
  if (!hash || hash.length > 8192 || !hash.startsWith('#')) return null;
  let saved;
  try {
    saved = JSON.parse(atob(hash.slice(1)));
  } catch {
    return null;
  }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null;

  const model = getModel(typeof saved.model === 'string' ? saved.model : DEFAULT_CONFIG.model);
  const next = {
    ...DEFAULT_CONFIG, model: model.id, provider: model.provider,
    backgroundCost: PROVIDERS[model.provider].defaultBackgroundCost,
  };
  for (const [key, values] of Object.entries(choices)) {
    if (values.includes(saved[key])) next[key] = saved[key];
  }
  for (const key of SLIDER_KEYS) {
    if (Number.isFinite(saved[key])) {
      next[key] = sliderValue(saved[key], getSliderRange(key, next.provider));
    }
  }
  if (typeof saved.autoCompact === 'boolean') next.autoCompact = saved.autoCompact;
  if (Number.isFinite(saved.sessPerDay)) next.sessPerDay = Math.max(1, Math.min(30, Math.round(saved.sessPerDay)));
  if (Number.isFinite(saved.monthlyBudget)) next.monthlyBudget = budgetValue(saved.monthlyBudget);
  return next;
}

export function syncToURL() {
  const url = new URL(location.href);
  url.hash = btoa(JSON.stringify(config));
  if (url.href !== location.href) {
    try {
      history.replaceState(history.state, '', url);
    } catch {
      // The share action can still copy the computed URL when history writes are restricted.
    }
  }
  return url.href;
}

let resetShare;
export async function shareURL() {
  const button = document.querySelector('#shareBtn span');
  const fallback = document.getElementById('shareLink');
  const url = syncToURL();
  clearTimeout(resetShare);
  try {
    await navigator.clipboard.writeText(url);
    fallback.hidden = true;
    button.textContent = 'Copied!';
    button.classList.add('copied');
  } catch {
    fallback.value = url;
    fallback.hidden = false;
    fallback.focus();
    fallback.select();
  }
  resetShare = setTimeout(() => {
    button.textContent = 'Share setup';
    button.classList.remove('copied');
  }, 1500);
}
