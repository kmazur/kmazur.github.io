import { PRESETS, PROVIDERS, SLIDER_KEYS } from './constants.js';
import { config, state } from './state.js';
import { fmtCost, fmtTok } from './formatters.js';
import { chartPointIndex } from './charts.js';
import { showAnatomy, closeAnatomy } from './anatomy.js';
import { renderCharts, syncControlValue, update } from './ui.js';
import { budgetValue, shareURL } from './url-state.js';

function selectSetting(event) {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  const { provider, model, preset, val } = button.dataset;
  if (provider) {
    if (provider === config.provider) return;
    config.provider = provider;
    config.model = PROVIDERS[provider].defaultModel;
    config.backgroundCost = PROVIDERS[provider].defaultBackgroundCost;
    config.execSessions = 0;
  } else if (model) {
    config.model = model;
  } else if (preset) {
    state.lastPreset = preset;
    config.taskProfile = preset;
    Object.assign(config, PRESETS[preset]);
    for (const key of Object.keys(PRESETS[preset])) syncControlValue(key);
  } else if (val) {
    const key = button.closest('[data-setting]').dataset.setting;
    config[key] = key === 'contextWindow' ? Number(val) : val;
  } else {
    return;
  }
  update();
}

function bindChart(name, format, inspect = false) {
  const canvas = document.getElementById(`chart-${name}`);
  const tip = document.getElementById(`tip-${name}`);
  function pointAt(event) {
    const { left, width } = canvas.getBoundingClientRect();
    const turns = state.lastResult.turns;
    return turns[chartPointIndex(event.clientX - left, width, turns.length, name === 'ctx')];
  }

  canvas.addEventListener('mousemove', event => {
    const point = pointAt(event);
    tip.classList.toggle('visible', !!point);
    if (!point) return;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    tip.innerHTML = format(point);
    const left = x + tip.offsetWidth + 12 > rect.width ? x - tip.offsetWidth - 12 : x + 12;
    tip.style.left = `${Math.max(0, left)}px`;
    tip.style.top = `${event.clientY - rect.top - tip.offsetHeight - 8}px`;
  });
  canvas.addEventListener('mouseleave', () => tip.classList.remove('visible'));
  if (inspect) {
    canvas.addEventListener('click', event => {
      const point = pointAt(event);
      if (point) showAnatomy(point);
    });
  }
}

export function bindEvents() {
  // Preserve the encoded configuration when moving within the page.
  document.querySelector('.skip-link').addEventListener('click', event => {
    event.preventDefault();
    document.getElementById('main').focus();
  });
  document.querySelector('.back-top').addEventListener('click', event => {
    event.preventDefault();
    document.querySelector('.brand').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  });
  document.getElementById('shareBtn').addEventListener('click', shareURL);
  document.getElementById('shareLink').addEventListener('blur', event => { event.target.hidden = true; });
  document.querySelector('.sidebar').addEventListener('click', selectSetting);

  for (const key of SLIDER_KEYS) {
    const input = document.getElementById(key);
    input.addEventListener('input', () => {
      config[key] = input.valueAsNumber;
      syncControlValue(key);
      update();
    });
  }
  document.getElementById('sess-up').addEventListener('click', () => {
    config.sessPerDay = Math.min(30, config.sessPerDay + 1);
    update();
  });
  document.getElementById('sess-down').addEventListener('click', () => {
    config.sessPerDay = Math.max(1, config.sessPerDay - 1);
    update();
  });
  const budget = document.getElementById('budgetInput');
  budget.addEventListener('input', () => {
    config.monthlyBudget = budgetValue(budget.valueAsNumber);
    update();
  });
  budget.addEventListener('blur', () => { budget.value = config.monthlyBudget; });
  document.getElementById('autoCompact').addEventListener('change', event => {
    config.autoCompact = event.target.checked;
    update();
  });

  const mobile = matchMedia('(max-width: 900px)');
  const settings = document.querySelector('.sidebar');
  settings.open = !mobile.matches;
  mobile.addEventListener('change', () => { settings.open = !mobile.matches; });

  document.addEventListener('themechange', () => renderCharts(state.lastResult));
  let resizeFrame;
  new ResizeObserver(() => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => renderCharts(state.lastResult));
  }).observe(document.querySelector('.main'));

  bindChart('ctx', point =>
    `Turn ${point.turnNumber} | context: ${fmtTok(point.contextSize)} tokens${point.compaction ? ' [COMPACTED]' : ''}`);
  bindChart('perturn', point =>
    `Turn ${point.turnNumber} | ${fmtCost(point.turnCost)}<br>`
    + `<span>Cache read ${fmtCost(point.crCost)}</span><br>`
    + `<span>Cache setup ${fmtCost(point.cwCost)}</span><br>`
    + `<span>Uncached ${fmtCost(point.unCost)}</span><br>`
    + `<span>Output ${fmtCost(point.outCost)}</span><br>`
    + `<span>Thinking ${fmtCost(point.thCost)}</span>`
    + (point.compaction ? ` <span>Compact: ${fmtCost(point.compCost)}</span>` : '')
    + (point.cacheDrop ? ' <span>[DROP]</span>' : '')
    + '<br>Click for full anatomy', true);

  const inspect = document.getElementById('inspect-turn');
  inspect.addEventListener('change', () => {
    if (inspect.value !== '') {
      showAnatomy(state.lastResult.turns[Number(inspect.value)]);
      inspect.value = '';
    }
  });
  document.getElementById('anatomy-close-btn').addEventListener('click', closeAnatomy);
  document.getElementById('anatomy-overlay').addEventListener('click', event => {
    if (event.target === event.currentTarget) closeAnatomy();
  });
}
