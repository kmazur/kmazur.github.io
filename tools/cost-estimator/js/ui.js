import {
  AUTO_COMPACT_THRESHOLD,
  EFFORT_LEVELS,
  MODELS,
  MODEL_ORDER,
  PRESETS,
  PROVIDERS,
  CONTEXT_WINDOWS,
  getSliderRange,
  TASK_PROFILES,
  TOOL_CALL_OVERHEAD,
} from './constants.js';
import { config, state } from './state.js';
import {
  computePlanning,
  computeSensitivity,
  getCacheTTLMinutes,
  getExecSessionUnitCost,
  getModel,
  getProvider,
  getWebSearchUnitCost,
} from './simulation.js';
import { SLIDER_FORMATTERS, fmtCost, fmtMins, fmtPct, fmtTok, escHtml } from './formatters.js';
import { drawDonut, drawLine, drawStackedBars, buildModelBars } from './charts.js';
import { syncToURL } from './url-state.js';

function animateEl(id, target, formatter) {
  if (!state.animState[id]) state.animState[id] = { current: target };
  const s = state.animState[id];
  const from = s.current;
  if (Math.abs(from - target) < 0.0001 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    if (s.raf) cancelAnimationFrame(s.raf);
    s.raf = null;
    s.current = target;
    document.getElementById(id).textContent = formatter(target);
    return;
  }
  s.target = target;
  if (s.raf) return;
  const start = performance.now();
  const dur = 280;
  function tick(now) {
    const t = Math.min((now - start) / dur, 1);
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    s.current = from + (s.target - from) * ease;
    document.getElementById(id).textContent = formatter(s.current);
    if (t < 1) {
      s.raf = requestAnimationFrame(tick);
    } else {
      s.raf = null;
      s.current = s.target;
      document.getElementById(id).textContent = formatter(s.target);
    }
  }
  s.raf = requestAnimationFrame(tick);
}

function fmtSignedCost(value) {
  if (value === 0) return fmtCost(0);
  return (value > 0 ? '+' : '-') + fmtCost(Math.abs(value));
}

function formatCount(value) {
  if (value >= 10) return value.toFixed(0);
  return value.toFixed(1);
}

export function syncControlValue(key) {
  const input = document.getElementById(key);
  const display = document.getElementById(`v-${key}`);
  if (input) input.value = config[key];
  if (display && SLIDER_FORMATTERS[key]) {
    const formatted = SLIDER_FORMATTERS[key](config[key]);
    display.textContent = formatted;
    if (input) input.setAttribute('aria-valuetext', String(formatted));
  }
}

function getVisibleModels(providerId = config.provider) {
  return MODEL_ORDER.map(id => MODELS[id]).filter(model => model?.provider === providerId);
}

function getCacheMinLabel(model) {
  if (model.cacheUnavailable) return 'No cache discount';
  if (Number.isFinite(model.minCacheable)) return `${fmtTok(model.minCacheable)} tokens`;
  if (Number.isFinite(model.cacheMinEstimate)) return `Not published; using ~${fmtTok(model.cacheMinEstimate)} token estimate`;
  return 'Not published';
}

function renderProviderSelectors() {
  const providerBox = document.getElementById('provider-selector');
  const modelBox = document.getElementById('model-selector');
  if (!providerBox.childElementCount) {
    providerBox.innerHTML = Object.values(PROVIDERS).map(provider => {
      return `<button type="button" class="provider-btn" data-provider="${provider.id}">
        <span class="provider-title">${escHtml(provider.name)}</span>
      </button>`;
    }).join('');
  }

  // Keep the focused card in the DOM while the user changes settings.
  if (modelBox.dataset.provider === config.provider) return;
  modelBox.dataset.provider = config.provider;
  const models = getVisibleModels(config.provider);
  modelBox.innerHTML = models.map(model =>
    `<button type="button" class="model-btn model-card" data-model="${model.id}">
      <span class="model-card-top">
        <span>
          <span class="model-card-name">${escHtml(model.shortName)}</span>
          <span class="model-card-sub">${escHtml(`${fmtCost(model.input)}/MTok in · ${fmtCost(model.output)}/MTok out`)}</span>
        </span>
      </span>
    </button>`).join('');
}

function setActive(button, active) {
  button.classList.toggle('active', active);
  button.setAttribute('aria-pressed', String(active));
}

function applyModelConstraints() {
  const model = getModel(config.model);
  const provider = getProvider(model.provider);
  config.model = model.id;
  const contextChoices = CONTEXT_WINDOWS.filter(value => value <= model.maxContext);
  const cacheMinLabel = getCacheMinLabel(model);
  const autoCompactAvailable = !!model.autoCompact;
  const searchUnitCost = getWebSearchUnitCost(model);
  const execUnitCost = getExecSessionUnitCost(model);

  config.provider = model.provider;
  if (config.contextWindow > model.maxContext) config.contextWindow = model.maxContext;
  if (!contextChoices.includes(config.contextWindow)) {
    config.contextWindow = contextChoices[contextChoices.length - 1] || Math.min(model.maxContext, 200000);
  }
  if (!model.searchSupported) config.webSearches = 0;
  if (!model.execFeeSupported) config.execSessions = 0;

  renderProviderSelectors();
  for (const button of document.querySelectorAll('.provider-btn')) {
    setActive(button, button.dataset.provider === config.provider);
  }
  for (const button of document.querySelectorAll('.model-btn')) {
    setActive(button, button.dataset.model === config.model);
  }
  for (const group of document.querySelectorAll('[data-setting]')) {
    const key = group.dataset.setting;
    for (const button of group.querySelectorAll('.toggle-btn')) {
      if (key === 'contextWindow') button.disabled = Number(button.dataset.val) > model.maxContext;
      setActive(button, button.dataset.val === String(config[key]));
    }
  }

  document.getElementById('cache-ttl-label').textContent = provider.cacheTTLNote;
  document.getElementById('extras-hint').textContent = provider.extraHint;
  document.getElementById('background-label').textContent = provider.id === 'anthropic' ? 'Agent overhead (est.)' : 'Agent overhead override';
  document.getElementById('websearch-label').textContent = model.searchSupported
    ? (provider.id === 'google' ? 'Grounded prompts / session' : 'Web searches / session')
    : (provider.id === 'google' ? 'Grounded prompts / session (N/A)' : 'Web searches / session (N/A)');
  document.getElementById('exec-label').textContent = model.execFeeSupported
    ? provider.execSessionLabel
    : `${provider.execSessionLabel} (N/A)`;
  document.getElementById('cache-hint').textContent =
    model.cacheUnavailable
      ? 'This model does not publish a discounted cache-input rate, so the estimator treats cache reuse as unavailable.'
      : provider.id === 'anthropic'
      ? 'Anthropic uses explicit prompt-caching TTLs. Prompts below the per-model minimum do not get cached.'
      : provider.id === 'openai'
        ? 'OpenAI cached input is automatic. This estimator treats TTL as an effective reuse window for interactive sessions.'
        : 'Gemini implicit cache hits are automatic but nondeterministic. This estimator uses published explicit-cache pricing so reuse and storage costs remain comparable.';

  const note = document.getElementById('model-cap-note');
  const longCtx = model.longContextThreshold
    ? `Long-context pricing changes after about ${fmtTok(model.longContextThreshold)} input tokens.`
      : model.maxContext >= 1000000
      ? 'No long-context surcharge is modeled for this selection.'
      : `Context is capped at ${fmtTok(model.maxContext)}.`;
  const modelBits = [
    model.tokenUsageNote,
    model.effortUsageNote,
  ].filter(Boolean);
  const supportBits = [
    autoCompactAvailable ? 'Provider auto-compaction supported.' : 'Provider auto-compaction unavailable; only manual compactions are modeled.',
    model.searchSupported ? `Search / grounding supported at ${fmtCost(searchUnitCost)} each.` : 'Search / grounding not supported on this model.',
    model.execFeeSupported ? `${provider.execSessionLabel} billed at ${fmtCost(execUnitCost)} each.` : `${provider.execSessionLabel} not supported or not separately billed.`,
  ];
  note.textContent = `${provider.name} • ${model.name}. ${longCtx} Cache minimum: ${cacheMinLabel}. Reasoning API: ${model.reasoningApiLabel} (provider default: ${model.effortApiDefault}). ${modelBits.join(' ')} ${supportBits.join(' ')}`.trim();

  const bgSlider = document.getElementById('backgroundCost');
  bgSlider.max = getSliderRange('backgroundCost', provider.id).max;
  document.getElementById('webSearches').disabled = !model.searchSupported;
  document.getElementById('execSessions').disabled = !model.execFeeSupported;
  syncControlValue('backgroundCost');
  syncControlValue('webSearches');
  syncControlValue('execSessions');

  const autoCompactInput = document.getElementById('autoCompact');
  autoCompactInput.disabled = !autoCompactAvailable;
  autoCompactInput.checked = autoCompactAvailable && config.autoCompact;
  const autoCompactLabel = document.getElementById('autoCompact-label');
  if (autoCompactLabel) {
    autoCompactLabel.textContent = autoCompactAvailable
      ? 'Auto-compact at ~95% context'
      : 'Auto-compact unavailable for this model';
  }
}

export function updateSensitivityBadges() {
  const sens = computeSensitivity();
  const vals = Object.values(sens).filter(v => v > 0);
  if (!vals.length) return;
  vals.sort((a, b) => b - a);
  const highThreshold = vals[Math.floor(vals.length * 0.33)] || 0;
  const medThreshold = vals[Math.floor(vals.length * 0.66)] || 0;
  for (const [key, val] of Object.entries(sens)) {
    const el = document.querySelector(`[data-sens="${key}"]`);
    if (!el) continue;
    if (val >= highThreshold) {
      el.className = 'sens-tag high';
      el.textContent = 'HIGH';
    } else if (val >= medThreshold) {
      el.className = 'sens-tag med';
      el.textContent = 'MED';
    } else {
      el.className = 'sens-tag low';
      el.textContent = 'LOW';
    }
  }
}

const costColors = {
  crCost: '#209e89', cwCost: '#5085db', unCost: '#eda83a',
  outCost: '#ff672e', thCost: '#9271cf', compCost: '#d6455b',
};

function getCostSegments(T) {
  return [
    { label: 'Cached Input', value: T.crCost, color: costColors.crCost },
    { label: 'Cache Setup', value: T.cwCost, color: costColors.cwCost },
    { label: 'Uncached Input', value: T.unCost, color: costColors.unCost },
    { label: 'Output', value: T.outCost, color: costColors.outCost },
    { label: 'Thinking', value: T.thCost, color: costColors.thCost },
    { label: 'Compaction', value: T.compCost, color: costColors.compCost },
    { label: 'Agent Overhead', value: T.backgroundCost, color: '#22d3ee' },
    { label: 'Web / Grounding', value: T.webCost, color: '#facc15' },
    { label: 'Exec Sessions', value: T.execCost, color: '#38bdf8' },
  ];
}

function updateCostDrivers(T) {
  const drivers = getCostSegments(T)
    .map(seg => ({ name: seg.label, cost: seg.value, color: seg.color }))
    .filter(d => d.cost > 0.0001)
    .sort((a, b) => b.cost - a.cost);
  const el = document.getElementById('cost-drivers');
  if (!drivers.length) {
    el.textContent = 'No billable activity yet.';
    return;
  }

  const maxCost = drivers[0]?.cost || 1;
  const total = drivers.reduce((sum, d) => sum + d.cost, 0);
  el.innerHTML = drivers.map(d => {
    const pct = (d.cost / total * 100).toFixed(0);
    const barW = (d.cost / maxCost * 100).toFixed(1);
    return `<div class="driver-row">
      <span class="driver-label">${escHtml(d.name)}</span>
      <div class="driver-bar-bg"><div class="driver-bar-fill" style="width:${barW}%;background:${escHtml(d.color)}"></div></div>
      <span class="driver-value">${escHtml(fmtCost(d.cost))}</span>
      <span class="driver-pct">${escHtml(pct)}%</span>
    </div>`;
  }).join('');
}

function updateContextProjection(turns, adjustedCfg, peakInput) {
  const el = document.getElementById('ctx-projection');
  const limit = adjustedCfg.contextWindow;
  const threshold = limit * AUTO_COMPACT_THRESHOLD;
  const growthPerTurn = adjustedCfg.userMsg + adjustedCfg.toolRounds * (TOOL_CALL_OVERHEAD + adjustedCfg.toolResult) + adjustedCfg.responseTokens;
  const turnsToThreshold = Math.max(0, Math.ceil((threshold - adjustedCfg.sysPrompt) / Math.max(growthPerTurn, 1)));

  const firstComp = turns.find(t => t.compaction);
  const lastTurn = turns[turns.length - 1];

  let html = `<div class="context-key"><span>Limit ${fmtTok(limit)}</span><span>${adjustedCfg.autoCompact ? 'Auto-compact' : '95% usage'} ${fmtTok(threshold)}</span></div>`;
  html += `<div>Growth of <strong>${fmtTok(growthPerTurn)}</strong> tokens per turn.</div>`;
  if (peakInput > limit) {
    html += `Peak input of <strong>${fmtTok(peakInput)}</strong> exceeds the ${fmtTok(limit)} context window. Costs assume the full input can be processed.`;
  } else if (firstComp) {
    html += `First compaction on <strong>turn ${firstComp.turnNumber}</strong>.`;
  } else if (turnsToThreshold <= adjustedCfg.turns * 1.5) {
    html += `At this pace, the 95% context threshold (<span class="highlight">${escHtml(fmtTok(Math.round(threshold)))}</span>) lands around <strong>turn ${escHtml(turnsToThreshold)}</strong>.`;
  } else {
    html += `Context stays within limits. Final size: <span class="highlight">${escHtml(fmtTok(lastTurn?.contextSize || 0))}</span> of ${escHtml(fmtTok(limit))}.`;
  }
  const usage = lastTurn ? (lastTurn.contextSize / limit * 100).toFixed(0) : 0;
  html += `<div style="margin-top:6px">Final context usage: <strong>${escHtml(usage)}%</strong></div>`;
  el.innerHTML = html;
}

function updateMixPlanner(planning) {
  const el = document.getElementById('mix-planner');
  const active = planning.mixEntries.filter(entry => entry.weight > 0).sort((a, b) => b.weight - a.weight);
  if (!active.length) {
    el.textContent = 'Add session weights to see a blended monthly plan.';
    return;
  }
  const totalWeight = active.reduce((sum, entry) => sum + entry.weight, 0);
  el.innerHTML = `
    <div class="mix-list">
      ${active.map(entry => {
        const share = totalWeight > 0 ? (entry.weight / totalWeight * 100) : 0;
        return `<div class="mix-row">
          <div class="mix-row-label">${escHtml(entry.label)}</div>
          <div class="mix-row-bar"><div class="mix-row-fill" style="width:${share.toFixed(1)}%"></div></div>
          <div class="mix-row-meta">${escHtml('x' + entry.weight)} · ${escHtml(fmtCost(entry.cost))}</div>
        </div>`;
      }).join('')}
    </div>
    <div class="proj-detail">Blend: ${escHtml(fmtCost(planning.blendedSession))}/session. ${escHtml(fmtPct(planning.blendedSuccessRate * 100, 0))} expected good-result rate.</div>
  `;
}

function renderCompareTable(visible) {
  document.getElementById('compare-table').innerHTML = `
    <thead><tr>
      <th scope="col">Model</th>
      <th scope="col">Session</th>
      <th scope="col">Result</th>
      <th scope="col">Success</th>
      <th scope="col">Time</th>
    </tr></thead>
    <tbody>${visible.map(row => `
      <tr class="${row.modelId === config.model ? 'current' : ''}">
        <th scope="row">
          <span class="compare-model"><span class="compare-dot" style="background:${escHtml(row.model.color)}"></span>${escHtml(row.model.shortName)}</span>
        </th>
        <td>${escHtml(fmtCost(row.rawSession))}</td>
        <td>${escHtml(fmtCost(row.costPerSuccessfulOutcome))}</td>
        <td>${escHtml(fmtPct(row.successRate * 100, 0))}</td>
        <td>${escHtml(fmtMins(row.timeToGoodOutcomeMins))}</td>
      </tr>`).join('')}</tbody>
  `;
}

function updateProjections(planning) {
  animateEl('sum-monthly', planning.monthlyBlended, fmtCost);
  document.getElementById('sess-count').textContent = config.sessPerDay;
  document.getElementById('monthly-plan-detail').textContent =
    `${config.sessPerDay}/day x ${config.workdaysPerMonth} workdays = ${planning.sessionsPerMonth.toLocaleString()} sessions/mo. ${fmtPct(planning.blendedSuccessRate * 100, 0)} good-result rate.`;

  const budgetInput = document.getElementById('budgetInput');
  if (budgetInput && document.activeElement !== budgetInput) budgetInput.value = config.monthlyBudget;

  const budget = config.monthlyBudget || 0;
  if (budget > 0 && planning.blendedSession > 0) {
    const headroom = budget - planning.monthlyBlended;
    document.getElementById('proj-budget').textContent = `${formatCount(planning.safeSessionsPerDay)}/day safe`;
    document.getElementById('proj-budget-detail').textContent =
      `${planning.sessionsWithinBudget.toLocaleString()} sessions/mo within ${fmtCost(budget)}. Blend uses ${fmtPct(planning.budgetUtilization * 100, 0)}${headroom >= 0 ? ` with ${fmtCost(headroom)} headroom.` : ` and is ${fmtCost(Math.abs(headroom))} over.`}`;
  } else {
    document.getElementById('proj-budget').textContent = '\u2014';
    document.getElementById('proj-budget-detail').textContent = '';
  }

  if (planning.timeToGoodOutcomeMins > 0) {
    const costPerHour = planning.costPerSuccessfulOutcome / (planning.timeToGoodOutcomeMins / 60);
    document.getElementById('cost-per-hour').textContent = `${fmtCost(costPerHour)} / hr`;
    document.getElementById('cost-per-hour-detail').textContent =
      `${fmtMins(planning.timeToGoodOutcomeMins)} to a likely good result. Raw session is ${fmtCost(planning.baseSession)}; quality-adjusted cost is ${fmtCost(planning.costPerSuccessfulOutcome)}.`;
  } else {
    document.getElementById('cost-per-hour').textContent = '\u2014';
    document.getElementById('cost-per-hour-detail').textContent = '';
  }

  if (planning.perSessionLaborValue > 0 && config.hourlyRate > 0) {
    document.getElementById('proj-roi').textContent = fmtMins(planning.breakEvenMins);
    document.getElementById('proj-roi-detail').textContent =
      `${fmtCost(planning.perSessionLaborValue)} expected labor value/session. Net ${fmtSignedCost(planning.netValuePerSession)} per session and ${fmtSignedCost(planning.monthlyNetValue)} per month.`;
  } else {
    document.getElementById('proj-roi').textContent = '\u2014';
    document.getElementById('proj-roi-detail').textContent = 'Set hourly rate and time saved to estimate break-even and ROI.';
  }

  document.getElementById('proj-range').textContent = `${fmtCost(planning.monthlyLean)} - ${fmtCost(planning.monthlyHeavy)}`;
  const tokenRangeDetail = planning.tokenUsageRange && (planning.tokenUsageRange.down < 0.999 || planning.tokenUsageRange.up > 1.001)
    ? ` Includes model tokenization spread of ${fmtPct(planning.tokenUsageRange.down * 100, 0)}-${fmtPct(planning.tokenUsageRange.up * 100, 0)} around the default estimate.`
    : '';
  document.getElementById('proj-range-detail').textContent =
    `${planning.toolMix.label} tool mix with ${planning.uncertainty.label.toUpperCase()} variance. Midpoint: ${fmtCost(planning.monthlyBlended)}/mo.${tokenRangeDetail}`;

  document.getElementById('proj-marginal').textContent =
    planning.marginalTurnCost > 0 ? `+${fmtCost(planning.marginalTurnCost)} / turn` : '\u2014';
  const searchCostLabel = planning.directWebSearchCost > 0 ? fmtCost(planning.directWebSearchCost) : 'n/a';
  const execCostLabel = planning.directExecSessionCost > 0 ? fmtCost(planning.directExecSessionCost) : 'n/a';
  document.getElementById('proj-marginal-detail').textContent =
    `Extra cache miss: ${fmtSignedCost(planning.cacheMissCost)}. Search call: ${searchCostLabel}. Exec session: ${execCostLabel}.`;

  const best = planning.bestValue;
  const currentRow = planning.comparisonRows.find(row => row.modelId === config.model);
  const delta = currentRow ? best.netValuePerSession - currentRow.netValuePerSession : 0;
  document.getElementById('proj-model-switch').textContent =
    delta > 0.0001 ? `Gain ${fmtCost(delta)}` : 'Already best';
  document.getElementById('proj-model-switch-detail').textContent =
    `Best net value: ${best.model.shortName} at ${fmtSignedCost(best.netValuePerSession)} expected/session. Cheapest good-result cost: ${planning.bestOutcome.model.shortName} at ${fmtCost(planning.bestOutcome.costPerSuccessfulOutcome)}. Fastest: ${planning.fastest.model.shortName} in ${fmtMins(planning.fastest.timeToGoodOutcomeMins)}.`;
}

function updateSummarySentence(res, planning) {
  const model = getModel(config.model);
  const provider = getProvider(model.provider);
  const extras = res.T.backgroundCost + res.T.webCost + res.T.execCost;
  const extraBits = [];
  if (res.T.backgroundCost > 0) extraBits.push(`${fmtCost(res.T.backgroundCost)} overhead`);
  if (res.T.webCost > 0) extraBits.push(`${fmtCost(res.T.webCost)} search`);
  if (res.T.execCost > 0) extraBits.push(`${fmtCost(res.T.execCost)} exec`);

  let html = `<strong>${escHtml(provider.name)} / ${escHtml(model.name)}</strong> on <strong>${escHtml(TASK_PROFILES[config.taskProfile].label)}</strong> with <strong>${escHtml(EFFORT_LEVELS[config.effort].label)}</strong> effort. `;
  html += `Raw session cost: <span class="hl">${escHtml(fmtCost(res.T.cost))}</span>. `;
  html += `Expected good-result cost: <span class="hl">${escHtml(fmtCost(planning.costPerSuccessfulOutcome))}</span> at <span class="hl">${escHtml(fmtPct(planning.successRate * 100, 0))}</span> success odds and about <span class="hl">${escHtml(fmtMins(planning.timeToGoodOutcomeMins))}</span> to a good result. `;
  html += `Monthly blended spend is <span class="hl">${escHtml(fmtCost(planning.monthlyBlended))}</span>.`;
  html += ` Reasoning maps to <span class="hl">${escHtml(planning.effortApiLabel)}</span>.`;
  if (planning.perSessionLaborValue > 0 && config.hourlyRate > 0) {
    html += ` Break-even arrives at <span class="hl">${escHtml(fmtMins(planning.breakEvenMins))}</span> saved per session.`;
  }
  if (extras > 0) html += ` Extras modeled: ${escHtml(extraBits.join(' + '))}.`;
  document.getElementById('summary-sentence').innerHTML = html;
}

function updatePresetCosts(entries) {
  for (const { preset, planning } of entries) {
    document.querySelector(`[data-preset="${preset}"] [data-pcost]`).textContent = '~' + fmtCost(planning.baseSession);
  }
}

function updatePricingBox() {
  const model = getModel(config.model);
  const provider = getProvider(model.provider);
  const cacheMinLabel = model.cacheUnavailable
    ? 'Unavailable'
    : Number.isFinite(model.minCacheable)
      ? fmtTok(model.minCacheable)
      : Number.isFinite(model.cacheMinEstimate)
        ? `~${fmtTok(model.cacheMinEstimate)} est.`
        : 'Not published';
  const cacheLineLabel = provider.cacheStrategy === 'write-read'
    ? 'Cache write'
    : provider.cacheStrategy === 'explicit-cache'
      ? 'Cached tokens'
      : 'Cached input';
  const cacheRate = model.cacheUnavailable
    ? null
    : config.cacheTTL === '1h'
      ? (model.cache1h ?? model.cachedInput)
      : (model.cache5m ?? model.cachedInput);
  const extraLines = [
    `<div class="price-item"><span class="pl">Provider</span><span class="pv">${escHtml(provider.name)}</span></div>`,
    `<div class="price-item"><span class="pl">Status</span><span class="pv">${escHtml(model.selectorBadge || 'Current')}</span></div>`,
    `<div class="price-item"><span class="pl">Input</span><span class="pv">$${escHtml(model.input)}/MTok</span></div>`,
    `<div class="price-item"><span class="pl">Output</span><span class="pv">$${escHtml(model.output)}/MTok</span></div>`,
    `<div class="price-item"><span class="pl">${escHtml(cacheLineLabel)}</span><span class="pv">${cacheRate == null ? 'n/a' : '$' + escHtml(cacheRate) + '/MTok'}</span></div>`,
    `<div class="price-item"><span class="pl">Search fee</span><span class="pv">${model.searchSupported ? escHtml(fmtCost(getWebSearchUnitCost(model))) + '/call' : 'n/a'}</span></div>`,
    `<div class="price-item"><span class="pl">Max context</span><span class="pv">${escHtml(fmtTok(model.maxContext))}</span></div>`,
    model.maxOutputTokens ? `<div class="price-item"><span class="pl">Max output</span><span class="pv">${escHtml(fmtTok(model.maxOutputTokens))}</span></div>` : '',
    `<div class="price-item"><span class="pl">Min cacheable</span><span class="pv">${escHtml(cacheMinLabel)}</span></div>`,
  ];
  if (model.cacheStoragePerHour) {
    extraLines.push(`<div class="price-item"><span class="pl">Cache storage</span><span class="pv">$${escHtml(model.cacheStoragePerHour)}/MTok-hr</span></div>`);
  }
  if (model.longContextThreshold) {
    extraLines.push(`<div class="price-item"><span class="pl">Long-context</span><span class="pv">&gt;${escHtml(fmtTok(model.longContextThreshold))}</span></div>`);
  }
  extraLines.push(`<div class="price-item"><span class="pl">Reasoning API</span><span class="pv">${escHtml(model.reasoningApiLabel)}</span></div>`);
  document.getElementById('pricing-box').innerHTML = extraLines.join('');
}

function updateIdleLabel() {
  const ttl = config.cacheTTL === '1h' ? '1 hr' : '5 min';
  document.getElementById('lbl-cacheDrops').textContent = `Manual idle breaks (≥${ttl} gaps)`;
}

export function detectActivePreset() {
  for (const key of Object.keys(PRESETS)) {
    const p = PRESETS[key];
    let match = true;
    for (const [k, v] of Object.entries(p)) {
      if (config[k] !== v) {
        match = false;
        break;
      }
    }
    if (match && key === config.taskProfile) return key;
  }
  return null;
}

export function updatePresetHighlight() {
  const active = detectActivePreset();
  document.querySelectorAll('.preset-card').forEach(btn => {
    const pk = btn.dataset.preset;
    btn.classList.remove('active-preset', 'modified');
    btn.setAttribute('aria-pressed', String(pk === active));
    if (pk === active) btn.classList.add('active-preset');
    else if (pk === state.lastPreset && active === null) btn.classList.add('modified');
  });
}

export function updateDangerZone() {
  const el = document.getElementById('timeBetween');
  const ttlMin = getCacheTTLMinutes(config.cacheTTL);
  const max = +el.max;
  const safePct = Math.min(100, (ttlMin / max) * 100);
  el.style.setProperty('--safe-pct', safePct + '%');
}

export function update() {
  applyModelConstraints();
  const planning = computePlanning(config);
  const res = planning.raw;
  const currentModel = planning.model;
  if (state.lastResult?.scenario.model.id !== currentModel.id ||
      state.lastResult?.scenario.adjustedCfg.cacheTTL !== config.cacheTTL) {
    updatePricingBox();
    updateIdleLabel();
  }
  const inspect = document.getElementById('inspect-turn');
  if (inspect.options.length !== res.turns.length + 1) {
    inspect.length = 1;
    for (const turn of res.turns) inspect.add(new Option(`Turn ${turn.turnNumber}`, turn.turn));
  }
  state.lastResult = res;

  document.getElementById('session-model').textContent =
    `${currentModel.name} · ${res.turns.length} turn${res.turns.length === 1 ? '' : 's'}`;
  document.getElementById('settings-cost').textContent = fmtCost(res.T.cost);
  animateEl('sum-total', res.T.cost, fmtCost);
  animateEl('sum-input', res.T.inputCost, fmtCost);
  animateEl('sum-output', res.T.outputCost, fmtCost);
  animateEl('sum-calls', res.T.apiCalls, v => Math.round(v).toLocaleString());

  const adjTurns = res.scenario.adjustedCfg.turns;
  const avgCost = adjTurns > 0 ? res.T.cost / adjTurns : 0;
  animateEl('sum-avg', avgCost, fmtCost);

  const half = Math.floor(res.turns.length / 2);
  if (half > 0 && res.turns.length > 2) {
    const firstHalf = res.turns.slice(0, half).reduce((s, d) => s + d.turnCost, 0) / half;
    const secondHalf = res.turns.slice(half).reduce((s, d) => s + d.turnCost, 0) / (res.turns.length - half);
    const ratio = secondHalf / Math.max(firstHalf, 0.001);
    const arrow = ratio > 1.15 ? '<span class="trend-arrow up">&#9650;</span> rising'
      : ratio < 0.85 ? '<span class="trend-arrow down">&#9660;</span> falling'
      : '<span class="trend-arrow flat">&#9654;</span> stable';
    document.getElementById('sum-avg-detail').innerHTML = arrow;
  } else {
    document.getElementById('sum-avg-detail').textContent = 'based on a single turn';
  }

  document.getElementById('sum-tokens').textContent = fmtTok(res.T.totalTok);
  const extrasCost = res.T.backgroundCost + res.T.webCost + res.T.execCost;
  document.getElementById('sum-extra-detail').textContent = extrasCost > 0 ? `+ ${fmtCost(extrasCost)} extras` : '';
  document.getElementById('sum-thinking-pct').textContent =
    res.T.outputCost > 0 ? fmtPct((res.T.thCost / res.T.outputCost) * 100, 0) : '0%';
  document.getElementById('sum-calls-detail').textContent =
    `${1 + res.scenario.adjustedCfg.toolRounds} calls/turn x ${res.scenario.adjustedCfg.turns} turns${res.T.apiCalls > res.scenario.adjustedCfg.turns * (1 + res.scenario.adjustedCfg.toolRounds) ? ' + compactions' : ''}`;

  const totalIn = res.T.inputTok;
  const cacheEff = totalIn > 0 ? (res.T.crTok / totalIn) * 100 : 0;
  document.getElementById('cache-eff-bar').style.width = `${cacheEff.toFixed(1)}%`;
  document.getElementById('cache-eff-pct').textContent = `${cacheEff.toFixed(0)}% cached`;
  document.getElementById('cache-eff-ratio').textContent = `${fmtTok(res.T.crTok)} / ${fmtTok(totalIn)} input`;

  renderCharts(res);

  const compareRows = [...planning.comparisonRows].sort((a, b) => a.costPerSuccessfulOutcome - b.costPerSuccessfulOutcome);
  const currentCompareRow = compareRows.find(row => row.modelId === config.model);
  const visibleCompareRows = compareRows.slice(0, 6);
  if (currentCompareRow && !visibleCompareRows.some(row => row.modelId === currentCompareRow.modelId)) {
    visibleCompareRows[visibleCompareRows.length - 1] = currentCompareRow;
  }
  buildModelBars('bar-comparison', visibleCompareRows);
  renderCompareTable(visibleCompareRows);

  updateProjections(planning);
  updateSummarySentence(res, planning);
  updatePresetCosts(planning.mixEntries);
  updateCostDrivers(res.T);
  updateContextProjection(res.turns, planning.adjustedCfg, res.T.peakInput);
  updateMixPlanner(planning);
  updatePresetHighlight();
  updateDangerZone();
  const link = document.getElementById('shareLink');
  const url = syncToURL();
  if (!link.hidden) link.value = url;

  clearTimeout(update._sensTm);
  update._sensTm = setTimeout(updateSensitivityBadges, 300);
}

export function renderCharts(res) {
  const { adjustedCfg } = res.scenario;
  const legend = document.querySelector('.cost-legend');
  if (!legend.childElementCount) {
    const labels = ['Cache read', 'Cache setup', 'Uncached', 'Output', 'Thinking', 'Compaction'];
    Object.values(costColors).forEach((color, i) => {
      const entry = document.createElement('span');
      entry.style.setProperty('--key-color', color);
      entry.textContent = labels[i];
      legend.append(entry);
    });
  }
  const series = Object.entries(costColors);
  const stackData = res.turns.map(turn => ({
    x: turn.turnNumber,
    compaction: turn.compaction,
    cacheDrop: turn.cacheDrop,
    segments: series.map(([key, color]) => ({ value: turn[key], color })),
  }));
  drawStackedBars(document.getElementById('chart-perturn'), stackData, { height: 200, yFmt: fmtCost });

  const ctxData = res.turns.map(turn => ({
    x: turn.turnNumber,
    y: turn.contextSize,
    compaction: turn.compaction,
    cacheDrop: turn.cacheDrop,
  }));
  drawLine(document.getElementById('chart-ctx'), [{ data: ctxData, color: costColors.outCost }], {
    height: 200,
    yFmt: fmtTok,
    limitY: adjustedCfg.contextWindow,
    thresholdY: adjustedCfg.contextWindow * AUTO_COMPACT_THRESHOLD,
  });

  const segments = getCostSegments(res.T).filter(segment => segment.value > 0);
  drawDonut(document.getElementById('chart-donut'), segments);
  document.getElementById('donut-legend').innerHTML = segments.map(segment =>
    `<div class="legend-item"><div class="legend-dot" style="background:${escHtml(segment.color)}"></div>
      <span class="legend-label">${escHtml(segment.label)}</span>
      <span class="legend-value">${escHtml(fmtCost(segment.value))}</span></div>`).join('');
}
