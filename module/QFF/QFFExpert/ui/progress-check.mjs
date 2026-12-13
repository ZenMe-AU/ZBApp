// Controlled UI responses: no paid AI calls or identity writes.
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 }, reducedMotion: width === 390 ? 'reduce' : 'no-preference' });
    const errors = [], logs = []; page.on('pageerror', e => errors.push(e.message));
    page.on('console', async message => { if (message.text().includes('[QFF Expert]')) logs.push(await Promise.all(message.args().map(arg => arg.jsonValue()))); });
    await page.clock.install();
    await page.route('**/api/v1/experts', route => route.fulfill({ json: { agents: [] } }));
    let pending;
    await page.route(/\/api\/v1\/(experts\/search|research\/query)$/, async route => {
      const reply = await new Promise(resolve => { pending = resolve; });
      await route.fulfill({ status: reply.status || 200, json: reply.body });
    });
    await page.goto(process.env.QFF_EXPERT_UI_URL || 'http://127.0.0.1:5191');
    const matched = { identity_id: 'AA', display_name: 'Test identity', origin: 'matcher', criteria: 'Golf', status: 'match', summary: 'Enjoys golf.',
      evidence: [{ source_id: 'preference:1', quote: 'Enjoys golf.' }], unknowns: [], observed_at: new Date().toISOString(),
      evaluation: { score: 80, threshold: 80, coverage: 80, required_status: 'matched', conditions: ['matched', 'not_matched', 'unknown'].map((status, i) => ({ id: String(i), label: `Condition ${i}`, requirement: i ? 'optional' : 'required', applicable: true, status, reason: 'Synthetic condition', explanation: status, evidence: [] })) } };
    matched.evaluation.conditions.push({ id: 'other', label: 'Student-only alternative', requirement: 'required', applicable: false, status: 'unknown', reason: 'Different audience', explanation: 'Not recorded', evidence: [] });
    const failed = { ...matched, identity_id: 'DD', display_name: 'Failed identity', status: 'error', summary: 'SYNTHETIC_CITATION_ERROR', evaluation: undefined, evidence: [] };
    const result = { request_id: 'synthetic', complete: false, total_identities: 4, metrics: { total_ms: 5391, ai_matching_ms: 4073, embedding_query_ms: 852, vector_search_ms: 284, candidate_collection_ms: 13, missing_info_recording_ms: 74, repository_retrieval_ms: 95, ai_calls: 1, embedding_calls: 1, plan_cache_hit: 1, prompt_tokens: 123, completion_tokens: 45, total_tokens: 168 },
      plan: { target: 'Golf companions', interpretation: 'Confirmed interests only', required: '0' }, warnings: ['SYNTHETIC_REGISTRATION_WARNING'],
      findings: [matched, { ...matched, identity_id: 'BB', display_name: 'Unmatched identity', status: 'no_match' }, { ...matched, identity_id: 'CC', display_name: 'Unknown identity', status: 'insufficient_info', unknowns: ['Golf interest is unknown'] }, failed] };
    const mainProgress = page.locator('.search-progress .research-progress'), track = mainProgress.getByRole('progressbar');
    const question = page.locator('#criteria');
    await question.fill('Golf');
    await expect(page.locator('#edit-expert')).toHaveText('Save Expert');
    await expect(page.getByRole('heading', { name: 'Expert matches' })).toHaveCount(0);
    await expect(mainProgress).not.toBeVisible();
    const field = await question.boundingBox(), form = await page.locator('#research-form').boundingBox();
    const padding = await page.locator('#research-form').evaluate(e => { const s = getComputedStyle(e); return parseFloat(s.paddingLeft) + parseFloat(s.paddingRight); });
    assert(Math.abs(field.width - (form.width - padding)) < 2, 'Question uses the full form width');
    const initialHeight = field.height;
    await question.fill('Golf\nWeekend games\nNear Brisbane\nBeginner friendly');
    assert((await question.boundingBox()).height > initialHeight, 'Question grows with content');
    assert.equal(await question.evaluate(e => getComputedStyle(e).resize), 'vertical');
    await question.evaluate(e => { e.style.height = '200px'; });
    assert((await page.locator('.control-bar').boundingBox()).y >= (await question.boundingBox()).y + 200, 'Resizing pushes controls safely below');
    await question.fill('Golf');
    const before = await page.locator('#grid').boundingBox();
    await page.locator('#run').click();
    await expect.poll(() => !!pending).toBe(true);
    await expect(track).toHaveAttribute('aria-valuenow', '1');
    await expect(page.locator('.loading-gear')).toBeVisible();
    await expect(mainProgress).toContainText('Estimated');
    await expect(page.locator('#run')).toBeDisabled();
    const runningY = (await page.locator('#grid').boundingBox()).y;
    if (width === 1440) {
      const save = await page.locator('#edit-expert').boundingBox(), progress = await mainProgress.boundingBox();
      assert(progress.x >= save.x + save.width && Math.abs(progress.y - save.y) < 5, 'Progress sits beside Save Expert');
      assert.equal(runningY, before.y, 'Inline progress leaves the table in place');
    }
    await page.clock.fastForward(15000);
    assert(Number(await track.getAttribute('aria-valuenow')) > 1);
    assert.equal((await page.locator('#grid').boundingBox()).y, runningY);
    assert.equal(await page.locator('.loading-gear').evaluate(e => getComputedStyle(e).animationName), width === 390 ? 'none' : 'gear-turn');
    await page.screenshot({ path: `/tmp/qff-expert-progress-${width}.png` });
    await page.clock.fastForward(600000);
    await expect(track).toHaveAttribute('aria-valuenow', '90');
    pending({ body: result }); pending = undefined;
    await expect(mainProgress).toHaveAttribute('data-state', 'warning');
    await expect(mainProgress).not.toBeVisible();
    await expect(page.locator('#count')).toHaveText('1 match');
    await expect(page.locator('.ag-row[row-id]')).toHaveCount(1);
    await expect(page.locator('#search-explanation, #toggle-diagnostics')).toHaveCount(0);
    await expect(page.locator('#status-text')).toContainText('Some checks couldn’t be completed');
    assert.doesNotMatch(await page.locator('body').innerText(), /SYNTHETIC_|Failed identity|Unknown identity|Unmatched identity|Completed|100%/);
    await expect(page.getByRole('button', { name: 'Not now', exact: true })).toHaveCount(0);
    await page.screenshot({ path: `/tmp/qff-expert-results-${width}.png` });
    await expect.poll(() => JSON.stringify(logs)).toContain('SYNTHETIC_CITATION_ERROR');
    const diagnostics = logs.find(row => row[0] === '[QFF Expert] Search diagnostics')[1];
    assert.equal(diagnostics.request_id, 'synthetic');
    assert.equal(diagnostics.total_identities, 4);
    assert.equal(diagnostics.metrics.prompt_tokens, 123);
    assert.equal(diagnostics.metrics.completion_tokens, 45);
    assert.equal(diagnostics.metrics.total_tokens, 168);
    assert.equal(diagnostics.metrics.ai_matching_ms, 4073);
    assert.equal(diagnostics.metrics.plan_cache_hit, 1);
    assert.deepEqual(diagnostics.counts, { match: 1, no_match: 1, insufficient_info: 1, error: 1 });
    assert(JSON.stringify(logs).includes('SYNTHETIC_REGISTRATION_WARNING'));
    assert(!JSON.stringify(logs).includes('Enjoys golf.'), 'Console avoids profile evidence payloads');
    assert.doesNotMatch(await page.locator('body').textContent(), /SYNTHETIC_|Failed checks|Search diagnostics|SYNTHETIC_CITATION_ERROR/);
    await page.getByRole('button', { name: 'Test identity', exact: true }).click();
    assert.deepEqual(await page.locator('#detail .condition-status:visible').allTextContents(), ['Matched', 'Unmatched', 'Unknown']);
    await expect(page.locator('#detail')).toContainText('Known information for this match: 80%.');
    await expect(page.locator('#detail')).not.toContainText('of your criteria have known information');
    await expect(page.locator('.alternative-conditions').getByText('Student-only alternative', { exact: true })).not.toBeVisible();
    await page.locator('.alternative-conditions > summary').click();
    await expect(page.locator('.alternative-conditions').getByText('Student-only alternative', { exact: true })).toBeVisible();
    await page.locator('.alternative-conditions > summary').click();
    assert(await page.locator('.inspector-body').evaluate(e => e.scrollWidth <= e.clientWidth), 'Criteria details fit the mobile drawer');
    await page.screenshot({ path: `/tmp/qff-expert-customer-detail-${width}.png` });
    await page.locator('#question-tab').click();
    await page.locator('#question').fill('What supports that?'); await page.locator('#ask').click();
    await expect.poll(() => !!pending).toBe(true);
    const drawer = page.locator('.twin-thinking');
    await expect(drawer).toBeVisible();
    pending({ body: { ...result, request_id: 'failed-question', findings: [{ ...failed, identity_id: 'AA', display_name: 'Test identity', origin: 'idt' }] } }); pending = undefined;
    await expect(drawer).not.toBeVisible();
    await expect(page.locator('.twin-chat-error')).toContainText('Please try again');
    await expect(page.locator('#question-results')).not.toContainText('SYNTHETIC_CITATION_ERROR');
    await expect(page.locator('.ag-row[row-id]')).toHaveCount(1);
    await expect(page.locator('.ag-row .identity-link')).toHaveText('Test identity');
    await expect(page.locator('.ag-header-cell[col-id="status"]')).toHaveCount(0);
    const composer = page.locator('#question'), send = page.getByRole('button', { name: 'Send message', exact: true });
    await expect(composer).toHaveValue('');
    await expect(page.locator('.twin-question')).toContainText('What supports that?');
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await expect.poll(() => !!pending).toBe(true);
    await expect(drawer).toBeVisible();
    await expect(send).toBeDisabled();
    assert.equal(await page.locator('.twin-typing i').first().evaluate(e => getComputedStyle(e).animationName), width === 390 ? 'none' : 'twin-dot');
    await expect(page.locator('#question-pane [role=progressbar]')).toHaveCount(0);
    const composerY = (await page.locator('#question-form').boundingBox()).y;
    const twin = { ...matched, evaluation: undefined, origin: 'idt', question: 'What supports that?', summary: 'Their saved preference confirms an interest in golf.', evidence: [{ source_id: 'preference:1', kind: 'preference', quote: 'Enjoys golf.' }] };
    pending({ body: { request_id: 'chat-retry', complete: true, total_identities: 1, findings: [twin] } }); pending = undefined;
    await expect(page.locator('.twin-reply')).toContainText('interest in golf');
    await expect(composer).toBeFocused();
    assert.equal((await page.locator('#question-form').boundingBox()).y, composerY, 'Answer length does not move the composer');
    await expect(page.locator('.twin-answer-panel blockquote')).not.toBeVisible();
    await page.getByRole('button', { name: 'Sources 1', exact: true }).click();
    await expect(page.locator('.twin-answer-panel blockquote')).toContainText('Enjoys golf.');
    await composer.fill('What do they enjoy'); await composer.press('Shift+Enter'); await composer.press('End'); await composer.press('x');
    assert((await composer.inputValue()).includes('\n'), 'Shift+Enter adds a line without sending');
    assert.equal(pending, undefined);
    await composer.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    assert.equal(pending, undefined, 'IME confirmation must not submit');
    await composer.fill('What other golf preferences are recorded?'); await composer.press('Enter');
    await expect.poll(() => !!pending).toBe(true);
    await expect(page.locator('.twin-reply')).toHaveCount(1);
    pending({ body: { request_id: 'chat-next', complete: true, total_identities: 1, findings: [{ ...twin, summary: 'No further golf preferences are confirmed.\n\n' + 'Only recorded preferences are used. '.repeat(50) }] } }); pending = undefined;
    await expect(page.locator('.twin-reply')).toHaveCount(2);
    await expect(page.locator('.twin-question')).toHaveCount(3);
    assert.equal((await page.locator('#question-form').boundingBox()).y, composerY, 'Long replies scroll within the thread');
    assert(await page.locator('#question-results').evaluate(e => e.scrollHeight > e.clientHeight));
    assert(await page.locator('#question-pane').evaluate(e => e.scrollWidth <= e.clientWidth));
    await page.screenshot({ path: `/tmp/qff-expert-twin-chat-${width}.png` });
    await page.locator('#close-inspector').click();
    await page.getByRole('button', { name: 'Test identity', exact: true }).click(); await page.locator('#question-tab').click();
    await expect(page.locator('.twin-reply')).toHaveCount(2);
    await page.locator('#findings-tab').click();
    await expect(page.locator('#detail')).not.toContainText('SYNTHETIC_CITATION_ERROR');
    await page.locator('#close-inspector').click();
    // Transport failures preserve earlier matches; their technical message stays in the developer console.
    await page.locator('#run').click(); await expect.poll(() => !!pending).toBe(true);
    pending({ status: 503, body: { error: 'SYNTHETIC_TRANSPORT_ERROR' } }); pending = undefined;
    await expect(mainProgress).toHaveAttribute('data-state', 'failed');
    await expect(mainProgress).not.toBeVisible();
    await expect(page.locator('#error')).toContainText('Please try again');
    assert.doesNotMatch(await page.locator('body').innerText(), /SYNTHETIC_/);
    await expect(page.locator('.ag-row[row-id]')).toHaveCount(1);
    await expect.poll(() => JSON.stringify(logs)).toContain('SYNTHETIC_TRANSPORT_ERROR');
    // A fully known selected branch must not imply every alternative was confirmed.
    const parent = { ...matched, evaluation: { ...matched.evaluation, score: 100, coverage: 100, conditions: [
      ...['Parent', 'Brisbane CBD investment intent'].map((label, i) => ({ id: `p${i}`, label, requirement: 'required', applicable: true, status: 'matched', reason: 'Selected branch', explanation: 'Recorded', evidence: [] })),
      { id: 'student', label: 'Student status', requirement: 'required', applicable: false, status: 'unknown', reason: 'Other audience', explanation: 'Not recorded', evidence: [] },
    ] } };
    await page.locator('#run').click(); await expect.poll(() => !!pending).toBe(true);
    pending({ body: { ...result, complete: true, total_identities: 1, findings: [parent] } }); pending = undefined;
    await page.getByRole('button', { name: 'Test identity', exact: true }).click();
    await expect(page.locator('.evaluation-score')).toHaveText('100% match');
    await expect(page.locator('#detail')).toContainText('Known information for this match: 100%.');
    assert.deepEqual(await page.locator('#detail .condition-status:visible').allTextContents(), ['Matched', 'Matched']);
    await expect(page.locator('#detail')).not.toContainText('100% of your criteria');
    await page.locator('#close-inspector').click();
    // All-failed / empty responses cannot become ordinary rows or claim a completed negative search.
    for (const findings of [[failed], []]) {
      await page.locator('#run').click(); await expect.poll(() => !!pending).toBe(true);
      pending({ body: { request_id: 'empty', total_identities: findings.length, complete: !findings.length, findings } }); pending = undefined;
      await expect(mainProgress).toHaveAttribute('data-state', findings.length ? 'warning' : 'complete');
      await expect(page.locator('.ag-row[row-id]')).toHaveCount(0);
      await expect(page.getByText(findings.length ? 'Search incomplete' : 'No confirmed matches yet', { exact: true })).toBeVisible();
      await expect(mainProgress).not.toBeVisible();
      assert.doesNotMatch(await page.locator('body').innerText(), /SYNTHETIC_/);
    }
    // Group messages remain attributed; an individual view contains only that twin's replies.
    await page.locator('#run').click(); await expect.poll(() => !!pending).toBe(true);
    pending({ body: { request_id: 'group', complete: true, total_identities: 2, findings: [matched, { ...matched, identity_id: 'BB', display_name: 'Second person' }] } }); pending = undefined;
    await expect(page.locator('.ag-row[row-id]')).toHaveCount(2);
    for (const id of ['AA', 'BB']) await page.locator(`.ag-row[row-id="${id}"] input[type=checkbox]`).check();
    await page.locator('#open-question').click(); await composer.fill('Which preferences support this?'); await send.click();
    await expect.poll(() => !!pending).toBe(true);
    await expect(page.locator('.twin-thinking')).toHaveCount(2);
    pending({ body: { request_id: 'group-chat', complete: true, total_identities: 2, findings: [twin, { ...twin, identity_id: 'BB', display_name: 'Second person', summary: 'Second person enjoys golf too.' }] } }); pending = undefined;
    await expect(page.locator('.twin-reply')).toHaveCount(2);
    await page.locator('#close-inspector').click(); await page.getByRole('button', { name: 'Test identity', exact: true }).click(); await page.locator('#question-tab').click();
    await expect(page.locator('#inspector-title')).toHaveText('Test identity');
    await expect(page.locator('.twin-reply')).toHaveCount(1);
    await expect(page.locator('#question-results')).not.toContainText('Second person');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'No horizontal overflow');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS: matches-only results, console diagnostics, progress, failures, criteria details; chat turns, retry, recipient isolation, keyboard/IME, fixed composer, long replies, desktop/mobile and reduced motion.');
} finally { await browser.close(); }
