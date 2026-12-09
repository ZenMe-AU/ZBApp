// Focused UI verification: controlled responses, no AI calls or source writes.
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 }, reducedMotion: width === 390 ? 'reduce' : 'no-preference' });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.clock.install();
    let pending;
    await page.route(/\/api\/v1\/research\/(search|query)$/, async route => {
      const reply = await new Promise(resolve => { pending = resolve; });
      await route.fulfill({ status: reply.status || 200, json: reply.body });
    });
    await page.goto(process.env.QFF_EXPERT_UI_URL || 'http://127.0.0.1:5191');
    await page.locator('#research-mode').click();
    const result = {
      request_id: 'synthetic', complete: true, total_identities: 1,
      findings: [{ identity_id: 'AA', display_name: 'Test identity', origin: 'matcher', criteria: 'Golf', status: 'match', summary: 'Enjoys golf.',
        evidence: [{ source_id: 'preference:1', quote: 'Enjoys golf.' }], unknowns: [], observed_at: new Date().toISOString() }],
    };
    const mainProgress = page.locator('.search-progress .research-progress');
    const track = mainProgress.getByRole('progressbar');
    await page.locator('#criteria').fill('Golf');
    await expect(mainProgress).not.toBeVisible();
    assert.equal((await page.locator('.search-progress').boundingBox()).height, 0, 'Idle progress must not leave a gap');
    const before = await page.locator('#grid').boundingBox();
    await page.locator('#run').click();
    await expect.poll(() => !!pending).toBe(true);
    await expect(track).toHaveAttribute('aria-valuenow', '1');
    await expect(page.locator('.loading-gear')).toBeVisible();
    await expect(page.getByText('No results yet', { exact: true })).not.toBeVisible();
    await expect(mainProgress).toContainText('Estimated');
    await expect(page.locator('#run')).toBeDisabled();
    const runningY = (await page.locator('#grid').boundingBox()).y;
    assert.equal(runningY, before.y + (await mainProgress.boundingBox()).height);
    await page.clock.fastForward(15000);
    assert(Number(await track.getAttribute('aria-valuenow')) > 1);
    assert.equal((await page.locator('#grid').boundingBox()).y, runningY);
    const animation = await page.locator('.loading-gear').evaluate(e => getComputedStyle(e).animationName);
    assert.equal(animation, width === 390 ? 'none' : 'gear-turn');
    await page.screenshot({ path: `/tmp/qff-expert-progress-${width}.png` });
    await page.clock.fastForward(600000);
    await expect(track).toHaveAttribute('aria-valuenow', '90');
    await expect(mainProgress).toContainText('Still working');
    pending({ body: result }); pending = undefined;
    await expect(mainProgress).toHaveAttribute('data-state', 'complete');
    await expect(page.locator('.loading-gear')).not.toBeVisible();
    await expect(track).toHaveAttribute('aria-valuenow', '100');
    const bar = await track.boundingBox(), number = await mainProgress.locator('.progress-value').boundingBox();
    assert(Math.abs((bar.x + bar.width / 2) - (number.x + number.width / 2)) < 1);
    assert(Math.abs((bar.y + bar.height / 2) - (number.y + number.height / 2)) < 1);
    await page.screenshot({ path: `/tmp/qff-progress-centered-${width}.png` });
    await expect(page.locator('#run')).toBeEnabled();
    await page.clock.fastForward(5000);
    await expect(track).toHaveAttribute('aria-valuenow', '100');
    // Completed Research now reveals its collapsed trail beneath the progress row.
    assert.equal((await page.locator('#grid').boundingBox()).y, runningY + (await page.locator('#research-trail').boundingBox()).height);

    // A new request starts over; a failure never advances to 100 or discards prior rows.
    await page.locator('#run').click();
    await expect.poll(() => !!pending).toBe(true);
    await expect(track).toHaveAttribute('aria-valuenow', '1');
    await page.clock.fastForward(5000);
    pending({ status: 503, body: { error: 'Synthetic unavailable service' } }); pending = undefined;
    await expect(mainProgress).toHaveAttribute('data-state', 'failed');
    await expect(page.locator('.loading-gear')).not.toBeVisible();
    const stopped = await track.getAttribute('aria-valuenow'); assert(Number(stopped) < 100);
    await page.clock.fastForward(10000);
    await expect(track).toHaveAttribute('aria-valuenow', stopped);
    await expect(page.getByRole('button', { name: 'Test identity', exact: true })).toBeVisible();

    // Follow-up queries show the same progress within the drawer, including partial failure.
    await page.getByRole('button', { name: 'Test identity', exact: true }).click();
    await page.locator('#ask-this').click();
    await page.locator('#question').fill('What supports that?');
    await page.locator('#ask').click();
    await expect.poll(() => !!pending).toBe(true);
    const drawer = page.locator('#question-pane .research-progress');
    await expect(drawer).toContainText('Estimated');
    await expect(drawer.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
    const failure = { ...result.findings[0], origin: 'idt', status: 'error', summary: 'Could not check this identity.', evidence: [] };
    pending({ body: { ...result, complete: false, findings: [failure] } }); pending = undefined;
    await expect(drawer).toHaveAttribute('data-state', 'warning');
    await expect(drawer).toContainText('Completed with failed checks');
    await expect(page.locator('#error-reasons')).toContainText('Test identity (AA): Could not check this identity.');
    await expect(page.locator('#drawer-error')).toContainText('Could not check this identity.');
    await expect(page.locator('#question-results')).toContainText('Why this check failed');
    await expect(drawer.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    if (width === 390) assert.equal(await drawer.locator('.progress-fill').evaluate(e => getComputedStyle(e).transitionDuration), '0s');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.locator('#close-inspector').click();
    await page.locator('#run').click();
    await expect.poll(() => !!pending).toBe(true);
    await expect(page.locator('.loading-gear')).toBeVisible();
    pending({ body: { request_id: 'empty', complete: true, total_identities: 0, findings: [] } }); pending = undefined;
    await expect(page.getByText('No matching identities found.', { exact: true })).toBeVisible();
    await expect(page.locator('.loading-gear')).not.toBeVisible();
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS: estimated progress, long waits, success, retry, failure, drawer, stable table, desktop/mobile and reduced motion.');
} finally { await browser.close(); }
