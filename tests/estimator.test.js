import assert from 'node:assert/strict';
import test from 'node:test';
import { chartPointIndex } from '../tools/cost-estimator/js/charts.js';
import {
  MODELS, MODEL_ORDER, PRESETS, PROVIDERS, SESSION_MIX, SLIDER_KEYS, getSliderRange, sliderValue,
} from '../tools/cost-estimator/js/constants.js';
import { fmtMins } from '../tools/cost-estimator/js/formatters.js';
import {
  computePlanning, computeSensitivity, simulate, simulateNoCacheCost,
} from '../tools/cost-estimator/js/simulation.js';
import { DEFAULT_CONFIG as defaults } from '../tools/cost-estimator/js/state.js';
import { decodeConfig } from '../tools/cost-estimator/js/url-state.js';

const hash = data => '#' + btoa(JSON.stringify(data));
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
}

test('existing links round trip, including fractional sliders and migrated models', () => {
  assert.deepEqual(decodeConfig(hash(defaults)), defaults);
  for (const model of MODEL_ORDER) {
    const restored = decodeConfig(hash({ model, compactRatio: 0.3 }));
    assert.equal(restored.provider, MODELS[model].provider);
    assert.equal(restored.backgroundCost, PROVIDERS[restored.provider].defaultBackgroundCost);
    assert.equal(restored.compactRatio, 0.3);
  }
  assert.equal(decodeConfig(hash({ model: 'gemini-2.5-pro' })).model, 'gemini-3-pro-preview');
});

test('bad links cannot inject arbitrary settings or unbounded simulation sizes', () => {
  for (const bad of ['', '#!', hash(null), hash([]), hash(1), '#' + 'x'.repeat(9000)]) {
    assert.equal(decodeConfig(bad), null);
  }
  const link = decodeConfig(hash({
    provider: 'google', model: '__proto__', taskProfile: 'constructor', effort: 'toString',
    cacheTTL: 'forever', contextWindow: 2, toolMix: ['local'], uncertainty: null,
    autoCompact: 'false', turns: 1e100, toolRounds: -2, sysPrompt: '100000',
    backgroundCost: 0.1, compactions: 1.7, sessPerDay: 50, monthlyBudget: -10,
    _scenarioApplied: true, _noCache: true,
  }));
  assert.deepEqual(link, {
    ...defaults, turns: 200, toolRounds: 0, backgroundCost: 0.04, compactions: 2,
    sessPerDay: 30, monthlyBudget: 0,
  });
  assert.ok(Number.isFinite(computePlanning(link).monthlyBlended));
});

test('preset values and defaults match slider limits and increments', () => {
  for (const settings of [defaults, ...Object.values(PRESETS)]) {
    for (const key of SLIDER_KEYS) {
      if (!(key in settings)) continue;
      assert.equal(sliderValue(settings[key], getSliderRange(key, defaults.provider)), settings[key], key);
    }
  }
});

test('each provider charges the modeled input price and counts each token once', () => {
  for (const provider of Object.values(PROVIDERS)) {
    const model = MODELS[provider.defaultModel];
    const cfg = {
      ...defaults, provider: provider.id, model: model.id, turns: 1, toolRounds: 0,
      thinkingTokens: 0, backgroundCost: 0, cacheTTL: '1h',
    };
    const { T, turns } = simulate(cfg);
    const input = turns[0].apiCalls[0].inputTokens;
    assert.equal(T.inputTok, input);
    assert.equal(T.crTok, 0);
    const expected = (model.cache1h ?? model.input) + (model.cacheStoragePerHour ?? 0);
    near(T.inputCost, input * expected / 1e6);
    near(simulateNoCacheCost(cfg), input * model.input / 1e6 + T.outputCost);
  }
});

test('cache TTL boundary, minimum prompt and unsupported cache are respected', () => {
  const cfg = { ...defaults, turns: 2, toolRounds: 0, timeBetween: 5 };
  assert.equal(simulate(cfg).T.crTok, 0);
  assert.equal(simulate({ ...cfg, cacheTTL: '1h' }).T.crTok, cfg.sysPrompt + cfg.userMsg);
  assert.equal(simulate({ ...cfg, sysPrompt: 2000, userMsg: 30, timeBetween: 1 }).T.crTok, 0);
  const unsupported = simulate({ ...cfg, model: 'gpt-5.4-pro' });
  assert.equal(unsupported.T.crTok, 0);
  assert.equal(unsupported.turns[1].cacheDrop, false);
});

test('manual compactions happen only between turns and count as calls', () => {
  const { turns, T } = simulate({ ...defaults, turns: 3, compactions: 10, toolRounds: 0 });
  assert.deepEqual(turns.map(t => t.compaction), [false, true, true]);
  assert.deepEqual(turns.map(t => t.nCalls), [1, 2, 2]);
  assert.equal(T.apiCalls, 5);
  assert.ok(T.compCost > 0);
  near(T.compCost, T.compInputCost + T.compOutputCost);
});

test('all model and preset traces reconcile with session, token, and planning totals', () => {
  for (const model of MODEL_ORDER) {
    for (const [taskProfile, preset] of Object.entries(PRESETS)) {
      const cfg = {
        ...defaults, model, provider: MODELS[model].provider, taskProfile, ...preset,
        webSearches: 3, execSessions: 2, parallelAgents: 1,
      };
      const { turns, T } = simulate(cfg);
      const calls = turns.flatMap(t => t.compDetail ? [t.compDetail, ...t.apiCalls] : t.apiCalls);
      assert.equal(T.apiCalls, calls.length);
      assert.equal(T.apiCalls, sum(turns, 'nCalls'));
      assert.equal(T.inputTok, sum(calls, 'inputTokens'));
      assert.equal(T.totalTok, T.inputTok + sum(calls, 'outputTokens') + sum(calls, 'think'));
      const extras = T.backgroundCost + T.webCost + T.execCost;
      near(T.cost, sum(calls, 'totalCost') + extras);
      near(T.cost, sum(turns, 'turnCost') + extras);
      near(T.cost, T.inputCost + T.outputCost + extras);
      const planning = computePlanning(cfg);
      near(planning.baseSession, T.cost);
      const current = planning.comparisonRows.find(row => row.modelId === model);
      near(current.effectiveSession, planning.effectiveSession);
      assert.ok(planning.monthlyLean <= planning.monthlyBlended);
      assert.ok(planning.monthlyHeavy >= planning.monthlyBlended);
      assert.ok(Number.isFinite(planning.costPerSuccessfulOutcome));
    }
  }
});

test('default estimate and monthly plan remain stable, with a fallback for zero weights', () => {
  const plan = computePlanning(defaults);
  near(plan.baseSession, 4.27694);
  near(plan.effectiveSession, 5.019882179);
  near(plan.monthlyBlended, 783.44384167672);
  for (const { cost, label } of plan.mixEntries) {
    near(plan.presetBudgetView.find(entry => entry.label === label).monthly, cost * plan.sessionsPerMonth);
  }
  const zeroWeights = Object.fromEntries(SESSION_MIX.map(entry => [entry.key, 0]));
  const empty = computePlanning({ ...defaults, ...zeroWeights });
  assert.equal(empty.dominantMix, null);
  assert.equal(empty.monthlyBlended, empty.monthlyCurrent);
  assert.equal(fmtMins(0.1), '<1 min');
});

test('sensitivity uses the same scenario and control bounds as the full planner', () => {
  const cfg = { ...defaults, model: 'gpt-5.4', provider: 'openai', interruptions: 4, parallelAgents: 2 };
  const costs = computeSensitivity(cfg);
  const base = computePlanning(cfg).effectiveSession;
  assert.ok(costs.turns > 0);
  for (const [key, value] of Object.entries(costs)) {
    const range = getSliderRange(key, cfg.provider);
    const change = (range.max - range.min) / 10;
    const cost = delta => computePlanning({ ...cfg, [key]: sliderValue(cfg[key] + delta, range) }).effectiveSession;
    near(value, Math.abs(cost(change) - cost(-change)) / base);
  }
});

test('line and bar hit testing handles endpoints and narrow charts', () => {
  assert.equal(chartPointIndex(62, 178, 4), 0);
  assert.equal(chartPointIndex(162, 178, 4), 3);
  assert.equal(chartPointIndex(82, 178, 4), 0);
  assert.equal(chartPointIndex(82, 178, 4, true), 1);
  assert.equal(chartPointIndex(80, 178, 1, true), 0);
  assert.equal(chartPointIndex(62, 78, 4), -1);
  assert.equal(chartPointIndex(163, 178, 4), -1);
});
