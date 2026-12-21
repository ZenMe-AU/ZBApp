import { setupUsage } from "./usage.ts";
import { AllCommunityModule, ModuleRegistry, createGrid, themeQuartz } from 'ag-grid-community';
import type { Finding, ResearchResult } from '../../func/src/contracts.ts';
import { currentCandidates, updateRows, type Operation, type ResearchRow } from './state.ts';
import './style.css';
import { setupExperts } from './experts.ts';
import { setupSavedResearch } from './saved-research.ts';
import type { ResearchStep } from '../../func/src/saved-research.ts';
ModuleRegistry.registerModules([AllCommunityModule]);
const root = document.querySelector<HTMLDivElement>('#app')!;
const progressMarkup = `<div class="research-progress" data-state="idle">
  <div class="progress-track" role="progressbar" aria-label="Estimated research progress" aria-valuemin="0" aria-valuemax="100"><span class="progress-fill" aria-hidden="true"></span><span class="progress-label"></span><span class="progress-value"></span></div>
</div>`;
root.innerHTML = `
  <header class="app-header">
    <a class="brand" href="/" aria-label="QFF Expert home">QFF <strong>Expert</strong></a>
    <nav class="mode-tabs" aria-label="Workspace"><button id="expert-mode" type="button" aria-pressed="true">Expert</button><button id="research-mode" type="button" aria-pressed="false">Research</button></nav>
    <div class="research-actions" hidden><button id="browse-research" type="button">Saved research</button><button id="save-research" type="button" disabled>Save</button></div>
    <button id="ai-usage" type="button" aria-haspopup="dialog">AI usage</button>
    <button id="search-help" type="button" aria-label="Search help" aria-haspopup="dialog">ⓘ</button>
    <button id="reload-page" type="button" aria-label="Reload page" title="Reload page">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M21 10a9 9 0 1 0-1 6M21 4v6h-6" />
      </svg>
    </button>
  </header>
  <main>
    <section class="results-panel" aria-label="Search results">
      <div class="control-bar">
        <label id="criteria-label" for="criteria">Who are you looking for?</label>
        <section id="expert-editor" class="expert-editor" aria-label="Expert settings"></section>
        <div class="search-status">
          <div class="search-progress">${progressMarkup}</div>
          <span id="count" role="status" hidden></span>
        </div>
      <div class="selection-bar" id="selection-bar" hidden><span id="selection-count"></span><button id="clear-selection" type="button">Clear</button><button id="open-question" type="button">Ask selected twins</button></div>
        <div class="search-actions">
          <label for="operation" class="sr-only">Research action</label>
          <select id="operation" form="research-form" aria-describedby="action-help" title="Find people who match your criteria."><option value="search">New search</option><option value="expand">Find more people</option><option value="narrow">Narrow candidates</option></select>
          <span id="action-help" class="sr-only">Find people who match your criteria.</span>
          <label id="match-percentage-control" class="match-percentage" for="match-percentage" title="Minimum matching score. This setting overrides any match percentage in the search text.">Min. match <input id="match-percentage" form="research-form" type="number" min="0" max="100" step="1" value="80" required><span aria-hidden="true">%</span></label>
          <button class="primary" id="run" type="submit" form="research-form">Search</button>
        </div>
      </div>
      <form id="research-form" class="search-panel">
        <textarea id="criteria" required maxlength="6000" rows="1" placeholder="Search identities by interests, preferences or needs…"></textarea>
      </form>
      <div id="error" role="alert" hidden><span id="error-message"></span></div>
      <details id="research-trail" class="search-explanation" hidden><summary id="research-trail-title">Research trail</summary><ol id="research-trail-steps"></ol></details>
      <div id="grid" aria-label="Research findings"></div>
      <footer class="results-footer"><div id="activity" role="status" aria-live="polite"><span class="activity-dot" aria-hidden="true"></span><span id="status-text">Enter criteria to start a search.</span></div><span id="save-status" class="session-note"></span></footer>
    </section>
  </main>
  <dialog id="inspector" aria-labelledby="inspector-title">
    <header class="inspector-header"><div><p id="inspector-subtitle" class="muted"></p><h2 id="inspector-title">Identity details</h2></div><button id="close-inspector" class="close-button" type="button" aria-label="Close details">×</button></header>
    <nav class="inspector-tabs" id="inspector-tabs" aria-label="Detail view"><button id="findings-tab" type="button" aria-pressed="true">Findings</button><button id="question-tab" type="button" aria-pressed="false">Ask twin</button></nav>
    <div class="inspector-body">
      <p id="drawer-status" role="status" hidden></p><div id="drawer-error" role="alert" hidden></div>
      <section id="findings-pane"><div id="detail"></div></section>
      <section id="question-pane" hidden>
        <div id="question-results" class="twin-messages" role="region" aria-label="Digital twin conversation" tabindex="0"><div id="twin-thread"></div></div>
        <div class="twin-composer-shell"><form id="question-form" class="twin-composer">
          <label for="question" class="sr-only">Message digital twin</label><textarea id="question" maxlength="6000" required rows="1" placeholder="Message this digital twin…" aria-describedby="chat-keyboard-help"></textarea>
          <button class="primary" id="ask" type="submit" disabled aria-label="Send message" title="Send message"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg></button>
        </form><span id="chat-keyboard-help" class="sr-only">Enter to send. Shift and Enter for a new line.</span></div>
        <span id="chat-status" class="sr-only" role="status" aria-live="polite"></span>
      </section>
    </div>
  </dialog>
  <dialog id="research-library" aria-labelledby="library-title">
    <header class="library-header"><h2 id="library-title">Saved research</h2><button id="close-library" class="close-button" type="button" aria-label="Close saved research">×</button></header>
    <p id="library-error" role="alert" hidden></p>
    <form id="save-research-form" hidden><label for="research-name">Research name</label><input id="research-name" required maxlength="120" autocomplete="off"><p>Save the criteria, results and questions as a version you can reopen.</p><button type="submit" class="primary">Save</button></form>
    <div id="research-list"></div>
  </dialog>`;
const usage = setupUsage(document.getElementById('ai-usage') as HTMLButtonElement);
const helpDialog = document.createElement('dialog');
helpDialog.className = 'info-dialog';
helpDialog.setAttribute('aria-label', 'Search help');
helpDialog.innerHTML = '<h2>Search help</h2><p>Describe the interests, wishes or goals you want to find. Say which conditions are required and which are optional.</p><p>The score measures confirmed conditions out of all applicable conditions. Unknown information does not count as a match. Required conditions must be confirmed. Private attributes cannot be evaluated.</p><p>Save Expert keeps a reusable search. Open a saved expert and choose Save Expert to change its name or criteria.</p><button type="button">Close</button>';
document.body.append(helpDialog);
document.getElementById('search-help')!.onclick = () => helpDialog.showModal();
helpDialog.querySelector('button')!.onclick = () => helpDialog.close();
helpDialog.addEventListener('close', () => document.getElementById('search-help')!.focus());
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const criteria = el<HTMLTextAreaElement>('criteria'), operation = el<HTMLSelectElement>('operation');
const compact = window.matchMedia('(max-width: 700px)');
let mode: 'expert' | 'research' = new URL(location.href).searchParams.get('view') === 'research' ? 'research' : 'expert';
el('reload-page').addEventListener('click', () => window.location.reload());
let steps: ResearchStep[] = [];
const workspaces = new Map<string, { rows: ResearchRow[]; steps: ResearchStep[]; criteria: string; status: string }>();
let rows: ResearchRow[] = [], selected: string[] = [], focused: string | undefined, busy = false, questionSelection = '';
let pendingQuestion: { question: string; criteria: string; ids: string[]; error?: string } | undefined;
const questionDrafts = new Map<string, string>();
const grid = createGrid<ResearchRow>(el('grid'), {
  theme: themeQuartz.withParams({ accentColor: '#116e63', fontFamily: '-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif', fontSize: 14, spacing: 6, borderColor: '#e3e7e5', headerBackgroundColor: '#f7f8f8', headerTextColor: '#65716b', rowBorder: { color: '#edf0ee' } }),
  animateRows: false, rowData: [], getRowId: p => p.data.identity_id,
  rowSelection: { mode: 'multiRow', selectAll: 'filtered', enableClickSelection: false },
  rowHeight: compact.matches ? 96 : 64, headerHeight: 40,
  selectionColumnDef: { width: 42, minWidth: 42, maxWidth: 42 },
  defaultColDef: { sortable: true, resizable: true, wrapText: true },
  columnDefs: [
    { field: 'display_name', headerName: 'Name', width: 210, minWidth: 120, cellClass: 'name-cell', cellRenderer: (p: { data?: ResearchRow }) => {
      const wrap = document.createElement('div'), name = document.createElement('button'), summary = document.createElement('span');
      wrap.className = 'identity-cell';
      name.className = 'identity-link'; name.textContent = p.data?.display_name || ''; name.addEventListener('click', event => { event.stopPropagation(); if (p.data) openFinding(p.data.identity_id); });
      summary.className = 'identity-preview'; summary.textContent = p.data?.summary || ''; wrap.append(name, summary); return wrap;
    } },
    { colId: 'score', headerName: 'Match', width: 105, minWidth: 85, valueGetter: p => p.data?.findings.filter(f => f.origin === 'matcher').at(-1)?.evaluation?.score, valueFormatter: p => p.value === undefined ? '—' : `${p.value}%` },
    { field: 'summary', headerName: 'Why they match', flex: 1, minWidth: 260, cellClass: 'summary-cell', cellRenderer: (p: { value?: string }) => preview(p.value) },
    { field: 'twin_reply', headerName: 'Latest twin answer', flex: 1, minWidth: 260, cellClass: 'summary-cell', cellRenderer: (p: { value?: string }) => preview(p.value), hide: true },
  ],
  loading: false,
  overlayLoadingTemplate: `<div class="empty-grid loading-grid" role="status">
    <svg class="loading-gear" viewBox="0 0 24 24" width="36" height="36" aria-hidden="true" fill="currentColor">
      <defs><rect id="gear-tooth" x="10" y="1" width="4" height="5" rx="1" /></defs>
      ${[0, 45, 90, 135, 180, 225, 270, 315].map(angle => `<use href="#gear-tooth" transform="rotate(${angle} 12 12)" />`).join('')}
      <circle cx="12" cy="12" r="6.5" fill="none" stroke="currentColor" stroke-width="3" />
      <circle cx="12" cy="12" r="2" />
    </svg>
    <strong>Searching…</strong><span>Finding people who fit your criteria.</span>
  </div>`,
  overlayNoRowsTemplate: '<div class="empty-grid"><strong>No results yet</strong><span>Enter search criteria above to begin.</span></div>',
  onRowClicked: event => { if (event.data && !(event.event?.target as HTMLElement)?.closest('.ag-selection-checkbox, input')) openFinding(event.data.identity_id); },
  onSelectionChanged: () => { selected = grid.getSelectedRows().map(r => r.identity_id); selectionChanged(); },
});
function fitColumns() {
  grid.setColumnsVisible(['summary'], !compact.matches);
  grid.setColumnsVisible(['twin_reply'], !compact.matches && rows.some(r => !!r.twin_reply));
  grid.applyColumnState({ state: [{ colId: 'display_name', flex: compact.matches ? 1 : null, width: 210 }] });
  grid.setGridOption('rowHeight', compact.matches ? 96 : 64);
  grid.resetRowHeights();
}
compact.addEventListener('change', fitColumns);
fitColumns();
function preview(value?: string) {
  const node = document.createElement('span'); node.className = 'cell-preview'; node.textContent = value || '—'; return node;
}
const inspector = el<HTMLDialogElement>('inspector');
let inspectorMode: 'findings' | 'question' = 'findings';
function setInspectorMode(mode: 'findings' | 'question') {
  inspectorMode = mode;
  inspector.dataset.view = mode;
  el('findings-pane').hidden = mode !== 'findings'; el('question-pane').hidden = mode !== 'question';
  el('findings-tab').setAttribute('aria-pressed', String(mode === 'findings'));
  el('question-tab').setAttribute('aria-pressed', String(mode === 'question'));
  el<HTMLButtonElement>('findings-tab').disabled = !focused;
  el('inspector-tabs').hidden = !focused;
  const person = rows.find(r => r.identity_id === focused);
  const target = rows.find(r => r.identity_id === selected[0]);
  el('inspector-title').textContent = mode === 'findings' ? person?.display_name || 'Identity details' : selected.length === 1 ? target?.display_name || 'Digital twin' : 'Ask digital twins';
  el('inspector-subtitle').textContent = mode === 'findings' ? 'Match details' : selected.length === 1 ? 'Digital twin' : `${selected.length} digital twins`;
}
function openFinding(id: string) {
  focused = id; renderDetail(); selectionChanged(); setInspectorMode('findings');
  if (!inspector.open) inspector.showModal();
}
function openQuestion() {
  // AG Grid emits selection events asynchronously; settle the recipient before opening the composer.
  selected = grid.getSelectedRows().map(r => r.identity_id); selectionChanged();
  setInspectorMode('question');
  if (!inspector.open) inspector.showModal();
  renderConversation(true); resizeQuestion();
  el('question').focus();
}
function selectionChanged() {
  const key = `${mode}:${[...selected].sort().join('|')}`;
  if (key !== questionSelection) {
    questionDrafts.set(questionSelection, el<HTMLTextAreaElement>('question').value);
    el<HTMLTextAreaElement>('question').value = questionDrafts.get(key) || '';
    el('drawer-error').hidden = true; questionSelection = key;
  }
  el('selection-bar').hidden = !selected.length;
  el('selection-count').textContent = `${selected.length} selected`;
  el<HTMLTextAreaElement>('question').placeholder = selected.length > 1 ? 'Message selected digital twins…' : 'Message this digital twin…';
  el<HTMLButtonElement>('ask').disabled = busy || !selected.length;
  el<HTMLButtonElement>('open-question').disabled = busy || !selected.length;
  el<HTMLButtonElement>('question-tab').disabled = busy || !focused;
  renderConversation();
  if (inspector.open && inspectorMode === 'question') setInspectorMode('question');
}
el('close-inspector').addEventListener('click', () => inspector.close());
el('findings-tab').addEventListener('click', () => setInspectorMode('findings'));
el('question-tab').addEventListener('click', askFocusedTwin);
el('open-question').addEventListener('click', () => { focused = undefined; openQuestion(); });
el('clear-selection').addEventListener('click', () => grid.deselectAll());
function askFocusedTwin() {
  if (!focused || busy) return;
  grid.deselectAll(); grid.getRowNode(focused)?.setSelected(true); openQuestion();
}
function resetResultSort() {
  grid.applyColumnState({ state: [{ colId: 'score', sort: mode === 'expert' ? 'desc' : null }], defaultState: { sort: null } });
}
function renderRows() {
  const trail = el('research-trail'); trail.hidden = mode !== 'research' || !steps.length;
  if (mode === 'research') {
    el('research-trail-title').textContent = `Research trail · ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`;
    const list = el('research-trail-steps'); list.replaceChildren();
    const labels: Record<Operation, string> = { search: 'Search', expand: 'Find more people', narrow: 'Narrow candidates', ask: 'Ask twins' };
    for (const step of steps) { const item = addText(list, 'li', ''); addText(item, 'strong', labels[step.operation]); addText(item, 'p', step.question || step.criteria); }
  }
  // A failed follow-up does not revoke a confirmed match; a failed narrowing cannot confirm the new criteria.
  const visible = rows.filter(r => r.status === 'match' && (!r.error || [...steps].reverse().find(step => step.result.findings.includes(r.findings.at(-1)!))?.operation === 'ask'));
  grid.setGridOption('overlayNoRowsTemplate', steps.at(-1)?.result.complete === false ? '<div class="empty-grid"><strong>Search incomplete</strong><span>We couldn’t finish checking everyone. Please try again.</span></div>' : steps.at(-1)?.result.plan?.conditions?.length === 0 ? '<div class="empty-grid"><strong>Search by preferences</strong><span>Describe the interests or intentions you want to find.</span></div>' : steps.length ? '<div class="empty-grid"><strong>No confirmed matches yet</strong><span>Adjust your criteria or try another search.</span></div>' : mode === 'expert' ? '<div class="empty-grid"><strong>Find the right people</strong><span>Describe who you’re looking for, or choose a saved expert.</span></div>' : '<div class="empty-grid"><strong>Start a research question</strong><span>Search, refine your candidates, then ask their digital twins.</span></div>');
  // Recreate an already-visible empty state when switching workspaces.
  if (!busy) grid.hideOverlay();
  grid.setGridOption('rowData', visible);
  fitColumns();
  grid.refreshCells({ force: true });
  el('count').textContent = `${visible.length} ${visible.length === 1 ? 'match' : 'matches'}`;
  el('count').hidden = busy || !steps.length;
  selected = grid.getSelectedRows().map(r => r.identity_id); selectionChanged(); renderDetail();
}
function addText(parent: HTMLElement, tag: string, text: string, className = '') {
  const node = document.createElement(tag); node.textContent = text; node.className = className; parent.append(node); return node;
}
function resizeQuestion() {
  const field = el<HTMLTextAreaElement>('question');
  field.style.height = 'auto'; field.style.height = `${Math.min(140, Math.max(44, field.scrollHeight))}px`;
}
function renderConversation(follow = false) {
  const messages = el('question-results'), thread = el('twin-thread');
  const top = messages.scrollTop, nearBottom = messages.scrollHeight - top - messages.clientHeight < 100;
  // Reuse saved Research steps; selecting another twin never shows someone else's replies.
  thread.replaceChildren();
  let detailIndex = 0;
  const turn = (question: string) => {
    const article = addText(thread, 'article', '', 'twin-turn');
    addText(addText(article, 'div', '', 'twin-question'), 'p', question);
    return article;
  };
  const reply = (article: HTMLElement, id: string, name?: string) => {
    const answer = addText(article, 'div', '', 'twin-answer');
    addText(answer, 'strong', `${rows.find(r => r.identity_id === id)?.display_name || name || 'Digital twin'} · Digital twin`, 'twin-speaker');
    return answer;
  };
  const retry = (parent: HTMLElement, question: string, criteria: string, id: string) => {
    addText(parent, 'p', 'This twin couldn’t reply. Please try again.', 'twin-chat-error');
    const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Try again'; button.disabled = busy;
    button.addEventListener('click', () => void run('ask', { question, criteria, identity_ids: [id] })); parent.append(button);
  };
  for (const step of steps.filter(s => s.operation === 'ask')) {
    const findings = step.result.findings.filter(f => selected.includes(f.identity_id));
    if (!findings.length || !step.question) continue;
    const article = turn(step.question);
    for (const f of findings) {
      const answer = reply(article, f.identity_id, f.display_name);
      if (f.status === 'error') { retry(answer, step.question, step.criteria, f.identity_id); continue; }
      addText(answer, 'p', f.summary, 'twin-reply');
      if (!f.evidence.length && !f.unknowns.length) continue;
      const actions = addText(answer, 'div', '', 'twin-answer-actions');
      const details = (label: string, count: number) => {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'twin-detail-toggle';
        addText(button, 'span', label); addText(button, 'span', String(count), 'twin-detail-count');
        const panel = addText(answer, 'section', '', 'twin-answer-panel'); panel.id = `twin-answer-detail-${detailIndex++}`; panel.hidden = true;
        button.id = `${panel.id}-toggle`; button.setAttribute('aria-expanded', 'false'); button.setAttribute('aria-controls', panel.id);
        panel.setAttribute('aria-labelledby', button.id);
        button.addEventListener('click', () => { panel.hidden = !panel.hidden; button.setAttribute('aria-expanded', String(!panel.hidden)); });
        actions.append(button); return panel;
      };
      if (f.evidence.length) {
        const evidence = details('Sources', f.evidence.length), list = addText(evidence, 'ol', '', 'twin-source-list');
        for (const source of f.evidence) {
          const item = addText(list, 'li', '');
          addText(item, 'span', source.kind === 'observation' || source.source_identity_id ? 'External observation · unverified' : source.kind === 'preference' ? 'Saved preference' : 'Saved identity information', 'twin-source-label');
          addText(item, 'blockquote', source.quote);
        }
      }
      if (f.unknowns.length) {
        const gaps = details('Missing info', f.unknowns.length), list = addText(gaps, 'ul', '', 'twin-gap-list');
        for (const gap of f.unknowns) addText(list, 'li', gap);
      }
    }
  }
  const pendingIds = pendingQuestion?.ids.filter(id => selected.includes(id)) || [];
  if (pendingQuestion && pendingIds.length) {
    const article = turn(pendingQuestion.question);
    for (const id of pendingIds) {
      const answer = reply(article, id);
      if (pendingQuestion.error) retry(answer, pendingQuestion.question, pendingQuestion.criteria, id);
      else {
        const thinking = addText(answer, 'div', '', 'twin-thinking');
        thinking.innerHTML = '<span class="twin-typing" aria-hidden="true"><i></i><i></i><i></i></span><span>Preparing a response…</span>';
      }
    }
  }
  if (!thread.childElementCount) {
    const empty = addText(thread, 'div', '', 'twin-empty');
    addText(empty, 'h3', 'What would you like to explore?');
    addText(empty, 'p', selected.length === 1 ? 'Ask about their interests or explore a scenario.' : 'Each digital twin replies for the person it represents.');
  }
  messages.scrollTop = follow || nearBottom ? messages.scrollHeight : top;
}
function showFinding(parent: HTMLElement, f: Finding) {
  if (!f.evaluation) addText(parent, 'p', f.summary, 'finding-summary');
  if (f.evaluation) {
    const e = f.evaluation;
    addText(parent, 'p', `${e.score}% match`, 'evaluation-score');
    addText(parent, 'p', `Known information for this match: ${e.coverage}%. Minimum match: ${e.threshold}%.`, 'evaluation-context');
    addText(parent, 'p', e.required_status === 'matched' ? 'Required conditions met.' : e.required_status === 'unknown' ? 'Some required conditions are not yet known.' : 'Required conditions not met.', 'evaluation-context');
    const tableFor = (conditions: typeof e.conditions) => {
      const table = document.createElement('table'); table.className = 'condition-table';
      const head = table.createTHead().insertRow(); for (const label of ['Your criteria', 'What we know']) addText(head, 'th', label);
      const body = table.createTBody();
      for (const c of conditions) {
        const row = body.insertRow(), label = row.insertCell(); addText(label, 'strong', c.label);
        addText(label, 'span', (c.requirement === 'required' ? 'Required' : 'Preferred'), 'condition-requirement');
        const result = row.insertCell(); addText(result, 'strong', { matched: 'Matched', not_matched: 'Unmatched', unknown: 'Unknown' }[c.status], `condition-status ${c.status}`); addText(result, 'p', c.explanation);
        if (c.evidence.length) {
          const evidence = document.createElement('details'); evidence.className = 'condition-evidence'; addText(evidence, 'summary', 'View evidence');
          for (const item of c.evidence) addText(evidence, 'blockquote', item.quote);
          result.append(evidence);
        }
      }
      return table;
    };
    parent.append(tableFor(e.conditions.filter(c => c.applicable)));
    const alternatives = e.conditions.filter(c => !c.applicable);
    if (alternatives.length) {
      const other = document.createElement('details'); other.className = 'alternative-conditions';
      addText(other, 'summary', `Other ways to match (${alternatives.length} criteria)`);
      addText(other, 'p', 'These belong to a different alternative and are not used for this match.', 'finding-criteria');
      other.append(tableFor(alternatives)); parent.append(other);
    }
  }
  if (f.unknowns.length) {
    const gaps = addText(parent, 'section', '', 'missing-section'); addText(gaps, 'h3', 'Still unknown');
    const list = document.createElement('ul'); for (const gap of f.unknowns) addText(list, 'li', gap); gaps.append(list);
  }
  if (!f.evaluation && f.evidence.length) {
    const evidence = document.createElement('details'); evidence.className = 'evidence-section';
    addText(evidence, 'summary', `Supporting evidence (${f.evidence.length})`);
    for (const item of f.evidence) {
      const quote = addText(evidence, 'blockquote', item.quote);
      addText(quote, 'cite', item.source_identity_id ? 'Reported by another person · unverified' : item.kind === 'observation' ? 'External observation · unverified' : 'Saved identity information');
    }
    parent.append(evidence);
  }
  const context = document.createElement('details'); context.className = 'source-details'; addText(context, 'summary', 'About this match');
  if (!f.evaluation) addText(context, 'p', `Search: ${f.criteria}`, 'finding-criteria');
  if (f.evaluation) {
    addText(context, 'p', 'Match measures confirmed conditions out of all applicable conditions. Unknown conditions do not increase the score. It is not a probability.', 'finding-criteria');
    for (const condition of f.evaluation.conditions) {
      addText(context, 'strong', condition.label); addText(context, 'p', condition.reason, 'finding-criteria');
      if (condition.definition_quote) addText(context, 'blockquote', `Your request: “${condition.definition_quote}”`);
    }
  }
  if (f.question) addText(context, 'p', `Question: ${f.question}`, 'finding-criteria');
  addText(context, 'p', `Checked ${new Date(f.observed_at).toLocaleString()}`, 'finding-criteria');
  parent.append(context);
}
function renderDetail() {
  const row = rows.find(r => r.identity_id === focused); if (!row) return;
  const detail = el('detail'); detail.replaceChildren();
  const findings = row.findings.filter(f => f.status !== 'error');
  if (!findings.length) return;
  showFinding(detail, findings.at(-1)!);
  if (findings.length > 1) {
    const history = document.createElement('details'); history.className = 'history-section'; addText(history, 'summary', `Earlier findings (${findings.length - 1})`);
    for (const f of findings.slice(0, -1).reverse()) { const section = document.createElement('section'); section.className = 'earlier-finding'; showFinding(section, f); history.append(section); }
    detail.append(history);
  }
  if (inspector.open) setInspectorMode(inspectorMode);
}
const help: Record<string, string> = { search: 'Find people who match your criteria.', expand: 'Add new matches. Keep your existing candidates.', narrow: 'Check current candidates against a new condition.' };
operation.addEventListener('change', () => { if (!busy) showProgress(0, '', 'idle'); el('action-help').textContent = help[operation.value]; operation.title = help[operation.value]; el('run').textContent = operation.value === 'search' ? 'Search' : operation.value === 'expand' ? 'Find more' : 'Narrow'; });
function logSearch(result: ResearchResult, operation: Operation, durationMs?: number) {
  // Developer diagnostics stay out of the rendered UI. Do not log full profiles or evidence payloads.
  console.groupCollapsed(`[QFF Expert] ${operation} · ${result.request_id}`);
  console.info('[QFF Expert] Search diagnostics', {
    request_id: result.request_id, complete: result.complete, duration_ms: durationMs,
    total_identities: result.total_identities, metrics: result.metrics,
    counts: Object.fromEntries(['match', 'no_match', 'insufficient_info', 'error'].map(status => [status, result.findings.filter(f => f.status === status).length])),
  });
  if (result.plan) console.info('[QFF Expert] Search interpretation', result.plan);
  console.table(result.findings.map(f => ({ identity_id: f.identity_id, status: f.status, score: f.evaluation?.score })));
  const errors = result.findings.filter(f => f.status === 'error').map(f => ({ identity_id: f.identity_id, reason: f.summary }));
  if (errors.length || result.warnings?.length) console.warn('[QFF Expert] Search issues', { request_id: result.request_id, errors, warnings: result.warnings || [] });
  console.groupEnd();
}
function reportError(message: string) {
  console.error('[QFF Expert] Request error', { workspace: mode, message });
}
function notifyUser(message: string) {
  el('error-message').textContent = message; el('error').hidden = false;
  if (inspector.open) { el('drawer-error').textContent = message; el('drawer-error').hidden = false; }
}
function showProgress(percent: number, label: string, state: 'idle' | 'working' | 'complete' | 'warning' | 'failed') {
  for (const progress of root.querySelectorAll<HTMLElement>('.research-progress')) {
    progress.dataset.state = state;
    progress.querySelector<HTMLElement>('.progress-label')!.textContent = label;
    progress.querySelector<HTMLElement>('.progress-value')!.textContent = `${state === 'working' || state === 'failed' ? 'Estimated · ' : ''}${percent}%`;
    const track = progress.querySelector<HTMLElement>('.progress-track')!;
    track.setAttribute('aria-label', state === 'working' || state === 'failed' ? 'Estimated research progress' : 'Research progress');
    track.setAttribute('aria-valuenow', String(percent));
    track.setAttribute('aria-valuetext', `${label}: ${percent}%${state === 'working' || state === 'failed' ? ' estimated; not a count of completed identities' : ''}`);
    progress.querySelector<HTMLElement>('.progress-fill')!.style.transform = `scaleX(${percent / 100})`;
  }
}
const savedResearch = setupSavedResearch({
  snapshot: () => ({ version: 1, criteria: criteria.value.trim(), steps }),
  reportError,
  busy: () => busy,
  setBusy(value) {
    busy = value;
    for (const id of ['run', 'operation', 'criteria', 'question']) (el(id) as HTMLInputElement).disabled = value;
    selectionChanged();
  },
  restore(snapshot) {
    showProgress(0, '', 'idle');
    const restored = snapshot.steps.reduce((current, step) => updateRows(current, step.result.findings, step.operation), [] as ResearchRow[]);
    rows = restored; steps = snapshot.steps; criteria.value = snapshot.criteria;
    for (const step of steps) logSearch(step.result, step.operation);
    operation.value = 'search'; operation.dispatchEvent(new Event('change'));
    focused = undefined; pendingQuestion = undefined; questionDrafts.clear(); inspector.close(); el('detail').replaceChildren(); grid.deselectAll();
    renderRows(); el('error').hidden = true; resizeCriteria();
    el('status-text').textContent = `Loaded ${steps.length} saved steps. Run a new search or question for current information.`;
  },
});
function resizeCriteria() {
  criteria.style.height = 'auto';
  criteria.style.height = `${Math.max(44, criteria.scrollHeight + 2)}px`;
}
window.addEventListener('resize', () => { resizeCriteria(); resizeQuestion(); });
criteria.addEventListener('input', () => {
  resizeCriteria();
  if (!busy) showProgress(0, '', 'idle');
  if (mode === 'research') savedResearch.changed();
});
el('question').addEventListener('input', resizeQuestion);
el('question').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault(); if (!busy) el<HTMLFormElement>('question-form').requestSubmit();
  }
});
const experts = setupExperts(el('expert-editor'), criteria, () => busy, () => { showProgress(0, '', 'idle'); rows = []; steps = []; pendingQuestion = undefined; renderRows(); resizeCriteria(); el('status-text').textContent = 'Expert ready. Run it to check current matches.'; }, reportError);
function displayMode() {
  root.dataset.mode = mode;
  resetResultSort();
  el('grid').setAttribute('aria-label', mode === 'expert' ? 'Expert matches' : 'Research findings');
  el('run').textContent = 'Search';
  el('expert-editor').hidden = mode !== 'expert'; operation.hidden = mode === 'expert';
  root.querySelector<HTMLElement>('.research-actions')!.hidden = mode === 'expert'; el('save-status').hidden = mode === 'expert';
  el('expert-mode').setAttribute('aria-pressed', String(mode === 'expert')); el('research-mode').setAttribute('aria-pressed', String(mode === 'research'));
  el('criteria-label').textContent = mode === 'expert' ? 'Who are you looking for?' : 'What would you like to explore?';
  criteria.placeholder = mode === 'expert' ? 'Describe their interests, wants or preferences…' : 'Explore preferences or refine your search…';
  criteria.rows = mode === 'expert' ? 1 : 2; grid.setColumnsVisible(['score'], mode === 'expert'); experts.refresh(); resizeCriteria();
}
for (const next of ['expert', 'research'] as const) el(`${next}-mode`).addEventListener('click', () => {
  if (busy || mode === next) return;
  workspaces.set(mode, { rows, steps, criteria: criteria.value, status: el('status-text').textContent || '' }); mode = next;
  const url = new URL(location.href);
  if ((url.searchParams.get('view') || 'expert') !== mode) {
    url.searchParams.set('view', mode);
    history.pushState(null, '', url);
  }
  const saved = workspaces.get(mode); rows = saved?.rows || []; steps = saved?.steps || []; criteria.value = saved?.criteria || '';
  el('status-text').textContent = saved?.status || (mode === 'expert' ? 'Choose an expert or describe who it should find.' : 'Enter a research question to begin.');
  operation.value = 'search'; operation.dispatchEvent(new Event('change')); focused = undefined; pendingQuestion = undefined; inspector.close();
  el('error').hidden = true; showProgress(0, '', 'idle'); displayMode(); renderRows();
});
window.addEventListener('popstate', () => {
  if (busy) { location.reload(); return; }
  el(new URL(location.href).searchParams.get('view') === 'research' ? 'research-mode' : 'expert-mode').click();
});
displayMode(); renderRows();
async function run(action: Operation, body: unknown) {
  if (busy) return;
  const input = body as { criteria: string; question?: string; identity_ids?: string[] };
  if (action === 'ask') {
    pendingQuestion = { criteria: input.criteria, question: input.question!, ids: [...input.identity_ids!] };
    el<HTMLTextAreaElement>('question').value = ''; questionDrafts.delete(questionSelection); resizeQuestion();
    el('chat-status').textContent = 'Digital twin is responding.';
  } else pendingQuestion = undefined;
  busy = true; el('count').hidden = true; experts.refresh(); savedResearch.refresh(); el('error').hidden = true; el('drawer-error').hidden = true;
  if (action !== 'ask') grid.setGridOption('loading', true);
  const started = Date.now();
  const runLabel = el('run').textContent;
  if (action !== 'ask') el('run').textContent = action === 'narrow' ? 'Checking…' : 'Searching…';
  const label = action === 'search' || action === 'expand' ? 'Finding matches' : 'Asking digital twins';
  let percent = 1;
  const progressLabel = action === 'ask' ? 'Asking twins…' : action === 'narrow' ? 'Checking candidates…' : 'Searching…';
  const tick = () => {
    const elapsed = Date.now() - started;
    // shortcut: the API returns only final results; replace this labelled estimate when it exposes completed counts.
    percent = Math.min(90, Math.round(1 + 89 * (1 - Math.exp(-elapsed / 45000))));
    if (action !== 'ask') showProgress(percent, percent === 90 ? 'Still working…' : progressLabel, 'working');
    const text = `${label}… ${Math.floor(elapsed / 1000)}s`;
    el('status-text').textContent = text; el('drawer-status').textContent = text;
  };
  el('drawer-status').hidden = action === 'ask';
  tick(); const timer = setInterval(tick, 1000);
  el('activity').classList.add('working'); root.setAttribute('aria-busy', 'true');
  for (const id of ['run', 'operation', 'criteria', 'question']) (el(id) as HTMLInputElement).disabled = true;
  selectionChanged();
  if (action === 'ask') renderConversation(true);
  try {
    const response = await fetch(mode === 'expert' && action === 'search' ? '/api/v1/experts/search' : `/api/v1/research/${action === 'search' || action === 'expand' ? 'search' : 'query'}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Research could not be completed. Previous findings have been kept.');
    const result = data as ResearchResult;
    logSearch(result, action, Date.now() - started);
    usage.record(result);
    rows = updateRows(rows, result.findings, action);
    if (action === 'search') { steps = []; resetResultSort(); }
    steps.push({ operation: action, criteria: input.criteria.trim(), ...(input.question ? { question: input.question } : {}), completed_at: new Date().toISOString(), result });
    if (mode === 'research') { if (action === 'search') savedResearch.reset(); else savedResearch.changed(); }
    if (action === 'search') { focused = undefined; el('detail').replaceChildren(); inspector.close(); }
    pendingQuestion = undefined;
    if (action === 'ask') {
      el<HTMLTextAreaElement>('question').value = ''; questionDrafts.delete(questionSelection); resizeQuestion();
      el('chat-status').textContent = result.complete ? 'Digital twin response received.' : 'Some twins couldn’t reply. You can try again.';
    }
    renderRows();
    el('status-text').textContent = !result.complete ? 'Some checks couldn’t be completed. Please try again. Any confirmed matches are shown below.' : result.plan?.conditions?.length === 0 ? 'Enter a preference to find matches.' : 'Select a match to explore its criteria or ask its twin.';
    showProgress(100, '', result.complete ? 'complete' : 'warning');
  } catch (error) {
    showProgress(percent, '', 'failed');
    reportError(error instanceof Error ? error.message : String(error));
    const previousMatches = rows.some(row => row.status === 'match');
    if (action === 'ask' && pendingQuestion) {
      pendingQuestion.error = 'unavailable'; el('chat-status').textContent = 'The twin couldn’t reply. You can try again.';
    } else notifyUser(`We couldn’t complete this request. Please try again.${previousMatches ? ' Your previous matches are still available.' : ''}`);
    el('status-text').textContent = previousMatches ? 'Previous confirmed matches are still available.' : 'Please try your search again.';
  }
  finally {
    grid.setGridOption('loading', false);
    clearInterval(timer); el('run').textContent = runLabel; el('drawer-status').hidden = true; busy = false; el('activity').classList.remove('working'); root.removeAttribute('aria-busy');
    for (const id of ['run', 'operation', 'criteria', 'question']) (el(id) as HTMLInputElement).disabled = false;
    renderRows(); savedResearch.refresh(); experts.refresh();
    if (action === 'ask' && inspector.open && inspectorMode === 'question') el('question').focus({ preventScroll: true });
  }
}
el('research-form').addEventListener('submit', event => {
  event.preventDefault(); const action = mode === 'expert' ? 'search' : operation.value as Operation;
  if (action === 'narrow') {
    const ids = currentCandidates(rows).map(r => r.identity_id);
    if (!ids.length) return notifyUser('Run a search first so there are candidates to narrow.');
    void run(action, { criteria: criteria.value, identity_ids: ids, question: 'Does this person meet these criteria? Explain the supporting evidence, contradictions and missing information.' });
  } else void run(action, { criteria: criteria.value, ...(mode === 'expert' ? { match_threshold: experts.matchThreshold() } : {}) });
});
el('question-form').addEventListener('submit', event => {
  event.preventDefault();
  if (busy || !el<HTMLTextAreaElement>('question').value.trim()) return;
  if (!criteria.value.trim()) return notifyUser('Enter the research criteria before asking the twins.');
  if (selected.length) void run('ask', { criteria: criteria.value, question: el<HTMLTextAreaElement>('question').value, identity_ids: selected });
});
