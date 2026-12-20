import { existsSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import axe from 'axe-core';
import { MODEL_ORDER, MODELS, SLIDER_KEYS, getSliderRange } from '../tools/cost-estimator/js/constants.js';

const travel = '/experiments/web/travel/';
const estimator = '/tools/cost-estimator/';

test.beforeEach(async ({ page, baseURL }) => {
  // All functionality must work when external fonts and scripts are unavailable.
  await page.route('**/*', route => {
    const { origin } = new URL(route.request().url());
    return origin === baseURL ? route.continue() : route.abort();
  });
});

test.afterEach(async ({ page }) => {
  expect((await page.pageErrors()).map(error => error.message)).toEqual([]);
});

async function checkWidths(page, widths) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(() => page.evaluate(() => {
      const root = document.documentElement;
      return root.scrollWidth - root.clientWidth;
    }), { message: `Page overflow at ${width}px` }).toBe(0);
  }
}

async function checkAccessibility(page) {
  await page.addScriptTag({ content: axe.source });
  const issues = await page.evaluate(async () => {
    const report = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return report.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) }));
  });
  expect(issues).toEqual([]);
}

test('homepage links to both tools, the actual drafts and local sections', async ({ page }) => {
  await page.goto('/');
  const links = await page.locator('a').evaluateAll(nodes => nodes.map(a => a.href));
  for (const project of [travel, estimator]) {
    expect(links).toContain(new URL(project, page.url()).href);
  }
  for (const href of links) {
    const url = new URL(href);
    if (url.hash) await expect(page.locator(url.hash)).toHaveCount(1);
    const file = url.pathname.split(/\/(?:blob|tree)\/master\//)[1];
    if (file) expect(existsSync(file), file).toBe(true);
  }
  await expect(page.locator('#terrain path')).not.toHaveCount(0);
  await expect(page.locator('.note-list a')).toHaveCount(4);
});

test('legacy design URLs lead to the homepage without scripts', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
  try {
    for (let i = 1; i <= 12; i++) {
      await page.goto('/design-' + i + '.html', { waitUntil: 'commit' });
      await page.waitForURL(baseURL + '/');
      await expect(page.locator('h1')).toContainText('Krzysztof Mazur');
    }
  } finally {
    await page.close();
  }
});

for (const path of ['/', travel, estimator]) {
  for (const colorScheme of ['light', 'dark']) {
    test(path + ' fits desktop and mobile in ' + colorScheme + ' mode', async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      const response = await page.goto(path);
      expect(response.ok()).toBe(true);
      await expect(page.locator('main')).toHaveCount(1);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
      await expect(page.locator('.site-nav a')).toHaveText(['Home', 'Tools', 'Notes', 'Archive']);
      await expect(page.locator('.brand')).toHaveJSProperty('href', new URL('/', page.url()).href);
      if (path === travel) await expect(page.getByRole('checkbox')).toHaveCount(84);
      if (path === estimator) await expect(page.locator('#sum-total')).toHaveText('$4.28');
      await checkWidths(page, [320, 390, 769, 920, 1280]);
      await checkAccessibility(page);
      await page.setViewportSize({ width: 375, height: 800 });
      await checkAccessibility(page);
    });
  }
}

test('theme persists across tools and the mobile navigation reaches each section', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 810 });
  await page.goto('/');
  const theme = page.getByRole('button', { name: 'Dark mode' });
  await theme.press('Enter');
  await expect(theme).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'Tools', exact: true }).click();
  await expect(page.locator('#tools')).toBeInViewport();
  await page.getByRole('link', { name: /Travel Checklist/ }).click();
  await expect(theme).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.site-nav a', { hasText: 'Notes' }).click();
  await expect(page.locator('#notes')).toBeInViewport();
  await page.getByRole('link', { name: /AI Cost Estimator/ }).click();
  await expect(theme).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.site-nav a', { hasText: 'Archive' }).click();
  await expect(page.locator('#archive')).toBeInViewport();
});

test('mobile checklist filters, undo and theme work without browser storage', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {
    get() { throw new DOMException('Storage blocked', 'SecurityError'); },
  }));
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(travel);
  await expect(page.locator('#storage')).toContainText('storage unavailable');
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.filter-bar')).toHaveJSProperty('open', false);
  await page.locator('.filter-bar summary').click();
  await page.getByRole('button', { name: 'International', exact: true }).click();
  await page.getByRole('checkbox', { name: /Passport/ }).check();
  await page.getByRole('button', { name: 'Clear all checks' }).click();
  await expect(page.locator('.progress-label')).toHaveText('0/84 packed');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.progress-label')).toHaveText('1/84 packed');
  await expect(page.getByRole('checkbox', { name: /Passport/ })).toBeChecked();
  await checkWidths(page, [320, 390]);
});

test('checklist persists progress, filters by tag and text, and copies both lists', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: text => { window.copied = text; } } });
  });
  await page.goto(travel);
  const wallet = page.getByRole('checkbox', { name: /Wallet/ });
  await wallet.check();
  await page.reload();
  await expect(wallet).toBeChecked();
  await expect(page.locator('.progress-label')).toHaveText('1/84 packed');
  await page.getByRole('button', { name: 'hide packed' }).click();
  await expect(wallet).toBeHidden();
  await page.getByRole('button', { name: 'International', exact: true }).click();
  await page.getByRole('searchbox').fill('passport');
  await expect(page.getByRole('checkbox')).toHaveCount(1);
  const documents = page.getByRole('button', { name: /Documents/ });
  await documents.press('Enter');
  await expect(documents).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await documents.press('Space');
  await page.getByRole('button', { name: 'copy list' }).click();
  const text = await page.evaluate(() => window.copied);
  expect(text).toContain('[x] Wallet (1)');
  expect(text).toContain('[ ] Passport (1)');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('button', { name: 'Clear all checks' }).click();
  await expect(wallet).not.toBeChecked();
  await page.reload();
  await expect(page.locator('.progress-label')).toHaveText('0/84 packed');
  await checkWidths(page, [320, 390, 768, 1280]);
  await checkAccessibility(page);
});

test('checklist remains usable when storage reads or writes are blocked', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() { throw new DOMException('Storage blocked', 'SecurityError'); },
    });
  });
  await page.goto(travel);
  await expect(page.locator('#storage')).toContainText('storage unavailable');
  await page.getByRole('checkbox', { name: /Wallet/ }).check();
  await expect(page.locator('.progress-label')).toHaveText('1/84 packed');
  await expect(page.locator('#storage')).toContainText('storage unavailable');
});

test('invalid checklist data offers a retry without exposing destructive controls', async ({ page }) => {
  await page.route('**/travel/data.json', route => route.fulfill({ json: {} }), { times: 1 });
  await page.goto(travel);
  await expect(page.locator('#clear')).toBeHidden();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.progress-label')).toHaveText('0/84 packed');
});

test('estimator handles malformed shared settings, provider changes and reloads', async ({ page }) => {
  const hash = btoa(JSON.stringify({ turns: 10000000, model: 'constructor', effort: 'invalid' }));
  await page.goto(estimator + '#' + hash);
  await expect(page.locator('#turns')).toHaveValue('200');
  await expect(page.locator('#summary-sentence')).toContainText('Sonnet');
  await page.locator('[data-preset="feature"]').click();
  await expect(page.locator('#turns')).toHaveValue('35');
  const provider = page.locator('[data-provider="openai"].provider-btn');
  await provider.click();
  await expect(provider).toBeFocused();
  await page.locator('[data-model="gpt-5.4-mini"]').click();
  await expect(page.locator('#execSessions')).toBeEnabled();
  await expect(page.locator('#autoCompact')).toBeDisabled();
  await expect(page.locator('[data-val="1000000"]')).toBeDisabled();
  await page.locator('#sec-extras summary').click();
  await page.locator('#execSessions').fill('3');
  await page.locator('#budgetInput').fill('99.5');
  await page.locator('#sess-up').click();
  await page.reload();
  await expect(page.locator('.model-btn.active')).toHaveAttribute('data-model', 'gpt-5.4-mini');
  await expect(page.locator('#execSessions')).toHaveValue('3');
  await expect(page.locator('#budgetInput')).toHaveValue('99.5');
  await expect(page.locator('#sess-count')).toHaveText('5');
  await page.locator('.provider-btn[data-provider="anthropic"]').click();
  await expect(page.locator('#autoCompact')).toBeChecked();
  await expect(page.locator('#execSessions')).toHaveValue('0');
  await expect(page.locator('#pricing-box')).toContainText('Anthropic');
  await expect(page.locator('[data-sens="turns"]')).toHaveText('HIGH');
});

test('estimator controls match simulation bounds and work on mobile for all models', async ({ page }) => {
  await page.goto(estimator);
  await expect(page.locator('.sc-avg')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('#sum-total')).toHaveText('$4.28');
  await expect(page.locator('#sum-monthly')).toHaveText('$783');
  await checkWidths(page, [320, 390, 861, 1024, 1440]);
  await checkAccessibility(page);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.locator('.sidebar > summary').click();
  const inputs = await page.locator('input[type="range"]').evaluateAll(nodes => nodes.map(el => ({
    id: el.id, min: +el.min, max: +el.max, step: +(el.step || 1), labels: el.labels.length,
  })));
  expect(inputs.map(input => input.id).sort()).toEqual([...SLIDER_KEYS].sort());
  for (const input of inputs) {
    const { min, max, step } = getSliderRange(input.id, 'anthropic');
    expect(input).toMatchObject({ min, max, step, labels: 1 });
  }
  await page.locator('.section, .pricing-details, .details-summary').evaluateAll(nodes => nodes.forEach(el => { el.open = true; }));
  await checkAccessibility(page);
  for (const id of MODEL_ORDER) {
    await page.locator(`.provider-btn[data-provider="${MODELS[id].provider}"]`).click();
    await page.locator(`[data-model="${id}"]`).click();
    await expect(page.locator('#summary-sentence')).toContainText(MODELS[id].name);
    await expect(page.locator('body')).not.toContainText(/NaN|undefined|Infinity/);
    await checkWidths(page, [320]);
  }
});

test('turn details work from the keyboard and chart, including compactions', async ({ page }) => {
  await page.goto(estimator);
  await page.locator('[data-preset="feature"]').click();
  const inspect = page.locator('#inspect-turn');
  await inspect.focus();
  await inspect.selectOption({ label: 'Turn 19' });
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Turn 19');
  await expect(dialog).toContainText('COMPACTION');
  await expect(dialog.locator('tbody tr')).toHaveCount(7);
  await expect(dialog.locator('.anatomy-meta')).toContainText('API calls: 6');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(inspect).toBeFocused();
  await page.locator('#chart-perturn').click({ position: { x: 63, y: 120 } });
  await expect(dialog).toContainText('Turn 1 Anatomy');
  await page.getByRole('button', { name: 'Close turn details' }).click();
  await expect(dialog).toBeHidden();
});

test('share provides the current link if clipboard access fails', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await page.goto(estimator);
  await page.locator('#shareBtn').click();
  await expect(page.locator('#shareLink')).toBeFocused();
  await expect(page.locator('#shareLink')).toHaveValue(page.url());
});

test('estimator navigation and theme changes preserve the current shared link', async ({ page }) => {
  await page.goto(estimator);
  await page.locator('[data-preset="review"]').click();
  const url = page.url();
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await page.locator('.back-top').click();
  await expect(page.locator('.brand')).toBeFocused();
  await page.locator('.skip-link').press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await expect(page).toHaveURL(url);
  await page.reload();
  await expect(page.locator('#turns')).toHaveValue('12');
});
