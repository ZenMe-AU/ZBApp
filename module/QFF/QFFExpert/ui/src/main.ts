import { AllCommunityModule, ModuleRegistry, createGrid, themeQuartz } from 'ag-grid-community';
import type { Finding, ResearchResult } from '../../func/src/contracts.ts';
import { currentCandidates, statusLabel, updateRows, type Operation, type ResearchRow } from './state.ts';
import './style.css';
import { setupExperts } from './experts.ts';
import { setupSavedResearch } from './saved-research.ts';
import type { ResearchStep } from '../../func/src/saved-research.ts';
ModuleRegistry.registerModules([AllCommunityModule]);
const root = document.querySelector<HTMLDivElement>('#app')!;
const progressMarkup = `<div class="research-progress" data-state="idle">
  <div class="progress-caption"><span class="progress-label"></span></div>
  <div class="progress-track" role="progressbar" aria-label="Estimated research progress" aria-valuemin="0" aria-valuemax="100"><span class="progress-fill"></span><span class="progress-value"></span></div>
</div>`;
root.innerHTML = `
  <header class="app-header">
    <a class="brand" href="/" aria-label="QFF Expert home">QFF <strong>Expert</strong></a>
    <nav class="mode-tabs" aria-label="Workspace"><button id="expert-mode" type="button" aria-pressed="true">Expert</button><button id="research-mode" type="button" aria-pressed="false">Research</button></nav>
    <div class="research-actions" hidden><button id="browse-research" type="button">Saved research</button><button id="save-research" type="button" disabled>Save</button></div>
  </header>
  <main>
    <section class="results-panel" aria-labelledby="results-title">
      <div class="results-toolbar">
        <div class="results-title" id="results-heading"><h1 id="results-title">Identities</h1><span id="count">0</span></div>
      <div class="selection-bar" id="selection-bar" hidden><span id="selection-count"></span><button id="clear-selection" type="button">Clear</button><button id="open-question" type="button">Ask selected twins</button></div>
        <div class="table-tools"><label for="view" class="sr-only">Show</label><select id="view"><option value="candidates">Confirmed matches</option><option value="all">All reviewed identities</option><option value="match">Matches</option><option value="insufficient_info">Missing info</option><option value="no_match">Not a match</option><option value="error">Failed checks</option></select></div>
      </div>
      <section id="expert-editor" class="expert-editor" aria-label="Expert agent settings"></section>
      <form id="research-form" class="search-panel">
        <label id="criteria-label" for="criteria" class="sr-only">Expert definition</label>
        <textarea id="criteria" required maxlength="6000" rows="1" placeholder="Search identities by interests, preferences or needs…"></textarea>
        <label for="operation" class="sr-only">Research action</label>
        <select id="operation" aria-describedby="action-help" title="Search all fixture identities."><option value="search">New search</option><option value="expand">Find more people</option><option value="narrow">Narrow candidates</option></select>
        <span id="action-help" class="sr-only">Search all fixture identities.</span>
        <label id="match-percentage-control" class="match-percentage" for="match-percentage" title="Minimum matching score. This setting overrides any match percentage in the search text.">Min. match <input id="match-percentage" type="number" min="0" max="100" step="1" value="80" required><span aria-hidden="true">%</span></label>
        <button class="primary" id="run" type="submit">Search</button>
      </form>
      <div id="expert-save-prompt" class="expert-save-prompt" hidden><span id="expert-save-question" role="status">Do you want to save this agent?</span><div><button id="offer-save-expert" type="button">Save agent</button><button id="dismiss-save-expert" type="button">Not now</button></div></div>
      <div class="search-progress">${progressMarkup}</div>
      <div id="error" role="alert" hidden><div class="error-content"><span id="error-message"></span><ul id="error-reasons" hidden></ul></div><button id="view-failures" type="button" hidden>View failed</button></div>
      <details id="search-explanation" class="search-explanation" hidden><summary>Search interpretation &amp; performance</summary><div id="search-details"></div></details>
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
      <section id="findings-pane"><div id="detail"></div><button id="ask-this" type="button">Ask this twin</button></section>
      <section id="question-pane" hidden>
        <form id="question-form"><p id="question-target" class="question-target"></p><label for="question">Follow-up question</label><textarea id="question" maxlength="6000" required rows="4" placeholder="What would influence their decision?"></textarea><button class="primary" id="ask" type="submit" disabled>Send question</button></form>
        ${progressMarkup}
        <div id="question-results"></div>
      </section>
    </div>
  </dialog>
  <dialog id="research-library" aria-labelledby="library-title">
    <header class="library-header"><h2 id="library-title">Saved research</h2><button id="close-library" class="close-button" type="button" aria-label="Close saved research">×</button></header>
    <p id="library-error" role="alert" hidden></p>
    <form id="save-research-form" hidden><label for="research-name">Research name</label><input id="research-name" required maxlength="120" autocomplete="off"><p>Save the criteria, results and questions as a version you can reopen.</p><button type="submit" class="primary">Save</button></form>
    <div id="research-list"></div>
  </dialog>`;
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const criteria = el<HTMLTextAreaElement>('criteria'), operation = el<HTMLSelectElement>('operation'), view = el<HTMLSelectElement>('view');
const compact = window.matchMedia('(max-width: 700px)');
let mode: 'expert' | 'research' = 'expert';
let steps: ResearchStep[] = [];
const workspaces = new Map<string, { rows: ResearchRow[]; steps: ResearchStep[]; criteria: string; status: string }>();
let rows: ResearchRow[] = [], selected: string[] = [], focused: string | undefined, busy = false, questionSelection = '';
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
    { field: 'status', headerName: 'Finding', width: 125, minWidth: 110, cellClass: 'finding-cell', cellRenderer: (p: { data?: ResearchRow }) => {
      const badge = document.createElement('span'); if (!p.data) return badge;
      badge.className = `status-badge ${p.data.error ? 'error' : p.data.status}`;
      badge.textContent = p.data.error ? 'Check failed' : statusLabel[p.data.status]; return badge;
    } },
    { colId: 'score', headerName: 'Score', width: 105, minWidth: 85, valueGetter: p => p.data?.findings.filter(f => f.origin === 'matcher').at(-1)?.evaluation?.score, valueFormatter: p => p.value === undefined ? '—' : `${p.value}%` },
    { field: 'summary', headerName: 'Match summary', flex: 1, minWidth: 260, cellClass: 'summary-cell', cellRenderer: (p: { value?: string }) => preview(p.value) },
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
    <strong>Searching…</strong><span>Checking identities and their saved evidence.</span>
  </div>`,
  overlayNoRowsTemplate: '<div class="empty-grid"><strong>No results yet</strong><span>Enter search criteria above to begin.</span></div>',
  onRowClicked: event => { if (event.data && !(event.event?.target as HTMLElement)?.closest('.ag-selection-checkbox, input')) openFinding(event.data.identity_id); },
  onSelectionChanged: () => { selected = grid.getSelectedRows().map(r => r.identity_id); selectionChanged(); },
});
function fitColumns() {
  grid.setColumnsVisible(['summary'], !compact.matches);
  grid.setColumnsVisible(['twin_reply'], !compact.matches && rows.some(r => !!r.twin_reply));
  grid.applyColumnState({ state: [{ colId: 'display_name', flex: compact.matches ? 1 : null, width: 210 }, { colId: 'status', width: compact.matches ? 110 : 125 }] });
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
  el('findings-pane').hidden = mode !== 'findings'; el('question-pane').hidden = mode !== 'question';
  el('findings-tab').setAttribute('aria-pressed', String(mode === 'findings'));
  el('question-tab').setAttribute('aria-pressed', String(mode === 'question'));
  el<HTMLButtonElement>('findings-tab').disabled = !focused;
  el('inspector-tabs').hidden = !focused;
  const person = rows.find(r => r.identity_id === focused);
  el('inspector-title').textContent = mode === 'findings' ? person?.display_name || 'Identity details' : 'Ask digital twins';
  el('inspector-subtitle').textContent = mode === 'findings' ? `${person?.identity_id || ''} · ${person?.error ? 'Check failed' : person ? statusLabel[person.status] : ''}` : `${selected.length} selected`;
}
function openFinding(id: string) {
  focused = id; renderDetail(); selectionChanged(); setInspectorMode('findings');
  if (!inspector.open) inspector.showModal();
}
function openQuestion() {
  setInspectorMode('question');
  if (!inspector.open) inspector.showModal();
  el('question').focus();
}
function selectionChanged() {
  const key = [...selected].sort().join('|');
  if (key !== questionSelection) { el('question-results').replaceChildren(); el('drawer-error').hidden = true; questionSelection = key; }
  el('selection-bar').hidden = !selected.length;
  el('results-heading').hidden = !!selected.length;
  el('selection-count').textContent = `${selected.length} selected`;
  el('question-target').textContent = selected.length
    ? rows.filter(r => selected.includes(r.identity_id)).map(r => r.display_name).join(', ')
    : 'Select identities in the table to ask a question.';
  el<HTMLButtonElement>('ask').disabled = busy || !selected.length;
  el<HTMLButtonElement>('open-question').disabled = busy || !selected.length;
  el<HTMLButtonElement>('ask-this').disabled = busy || !focused;
  el<HTMLButtonElement>('question-tab').disabled = busy || !focused;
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
el('ask-this').addEventListener('click', askFocusedTwin);
function renderRows() {
  const trail = el('research-trail'); trail.hidden = mode !== 'research' || !steps.length;
  if (mode === 'research') {
    el('research-trail-title').textContent = `Research trail · ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`;
    const list = el('research-trail-steps'); list.replaceChildren();
    const labels: Record<Operation, string> = { search: 'Search', expand: 'Find more people', narrow: 'Narrow candidates', ask: 'Ask twins' };
    for (const step of steps) { const item = addText(list, 'li', ''); addText(item, 'strong', labels[step.operation]); addText(item, 'p', step.question || step.criteria); }
  }
  const visible = rows.filter(r => view.value === 'all' || (view.value === 'candidates' ? (mode === 'expert' ? r.status === 'match' && !r.error : r.status !== 'no_match') : view.value === 'error' ? r.status === 'error' || !!r.error : r.status === view.value));
  grid.setGridOption('overlayNoRowsTemplate', rows.some(r => r.status === 'error' || r.error) && ['candidates', 'match'].includes(view.value) ? '<div class="empty-grid"><strong>No confirmed matches yet</strong><span>Some checks failed. Review Failed checks before drawing a conclusion.</span></div>' : rows.length && !['candidates', 'match'].includes(view.value) ? '<div class="empty-grid"><strong>No identities in this view</strong><span>Try another filter or run a new search.</span></div>' : steps.length ? '<div class="empty-grid"><strong>No matching identities found.</strong><span>Review Missing info or adjust the definition.</span></div>' : mode === 'expert' ? '<div class="empty-grid"><strong>Run an expert to find matches</strong><span>Choose a saved agent or describe who your expert should find.</span></div>' : '<div class="empty-grid"><strong>Start a research question</strong><span>Search, refine your candidates, then ask their digital twins.</span></div>');
  // Recreate an already-visible empty state when switching workspaces or filters.
  if (!busy) grid.hideOverlay();
  grid.setGridOption('rowData', visible);
  fitColumns();
  grid.refreshCells({ force: true });
  el('count').textContent = String(visible.length);
  selected = grid.getSelectedRows().map(r => r.identity_id); selectionChanged(); renderDetail();
}
function addText(parent: HTMLElement, tag: string, text: string, className = '') {
  const node = document.createElement(tag); node.textContent = text; node.className = className; parent.append(node); return node;
}
function showFinding(parent: HTMLElement, f: Finding) {
  const meta = addText(parent, 'div', '', 'finding-meta');
  addText(meta, 'span', f.origin === 'matcher' ? 'Matching result' : 'Digital twin response');
  addText(meta, 'span', new Date(f.observed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
  if (f.status === 'error') addText(parent, 'h3', 'Why this check failed');
  addText(parent, 'p', f.summary, 'finding-summary');
  if (f.evaluation) {
    const e = f.evaluation;
    addText(parent, 'p', `Score ${e.score}% · threshold ${e.threshold}% · evidence coverage ${e.coverage}%`, 'evaluation-score');
    addText(parent, 'p', `Required conditions: ${e.required_status.replace('_', ' ')}. Score measures fulfilled known conditions, not probability.`);
    const table = document.createElement('table'); table.className = 'condition-table';
    const head = table.createTHead().insertRow(); for (const label of ['Condition', 'Requirement', 'Assessment']) addText(head, 'th', label);
    const body = table.createTBody();
    for (const c of e.conditions) {
      const row = body.insertRow(), label = row.insertCell(); addText(label, 'strong', c.label); addText(label, 'p', c.reason); if (c.definition_quote) addText(label, 'blockquote', `Definition: “${c.definition_quote}”`);
      row.insertCell().textContent = c.requirement + (c.applicable ? '' : ' · alternative');
      const result = row.insertCell(); addText(result, 'strong', c.status.replace('_', ' ')); addText(result, 'p', c.explanation);
      for (const evidence of c.evidence) addText(result, 'blockquote', evidence.quote);
    }
    parent.append(table);
  }
  if (f.unknowns.length) {
    const gaps = addText(parent, 'section', '', 'missing-section'); addText(gaps, 'h3', 'Still unknown');
    const list = document.createElement('ul'); for (const gap of f.unknowns) addText(list, 'li', gap); gaps.append(list);
  }
  if (f.evidence.length) {
    const evidence = document.createElement('details'); evidence.className = 'evidence-section';
    addText(evidence, 'summary', `Supporting evidence (${f.evidence.length})`);
    for (const item of f.evidence) {
      const quote = addText(evidence, 'blockquote', item.quote);
      addText(quote, 'cite', item.source_identity_id ? `Reported by ${item.source_identity_id} · unverified` : item.kind === 'observation' ? 'External observation · unverified' : 'Saved identity information');
    }
    parent.append(evidence);
  }
  const context = document.createElement('details'); context.className = 'source-details'; addText(context, 'summary', 'Search & source details');
  addText(context, 'p', `Criteria: ${f.criteria}`, 'finding-criteria');
  if (f.question) addText(context, 'p', `Question: ${f.question}`, 'finding-criteria');
  addText(context, 'p', `Checked ${new Date(f.observed_at).toLocaleString()}`, 'finding-criteria');
  for (const item of f.evidence) addText(context, 'p', item.source_id, 'revision');
  if (f.revision) addText(context, 'p', `Source revision: ${f.revision}${f.input_revision ? ` · Observations: ${f.input_revision}` : ''}`, 'revision');
  parent.append(context);
}
function renderDetail() {
  const row = rows.find(r => r.identity_id === focused); if (!row) return;
  const detail = el('detail'); detail.replaceChildren();
  showFinding(detail, row.findings.at(-1)!);
  if (row.findings.length > 1) {
    const history = document.createElement('details'); history.className = 'history-section'; addText(history, 'summary', `Earlier findings (${row.findings.length - 1})`);
    for (const f of row.findings.slice(0, -1).reverse()) { const section = document.createElement('section'); section.className = 'earlier-finding'; showFinding(section, f); history.append(section); }
    detail.append(history);
  }
  if (inspector.open) setInspectorMode(inspectorMode);
}
const help: Record<string, string> = { search: 'Search all fixture identities.', expand: 'Add new matches. Keep your existing candidates.', narrow: 'Check current candidates against a new condition.' };
operation.addEventListener('change', () => { if (!busy) showProgress(0, '', 'idle'); el('action-help').textContent = help[operation.value]; operation.title = help[operation.value]; el('run').textContent = operation.value === 'search' ? 'Search' : operation.value === 'expand' ? 'Find more' : 'Narrow'; });
view.addEventListener('change', renderRows);
el('view-failures').addEventListener('click', () => { view.value = 'error'; renderRows(); });
function reportError(message: string, showFailures = false, failures: Finding[] = []) {
  el('error-message').textContent = message; el('view-failures').hidden = !showFailures; el('error').hidden = false;
  const reasons = el('error-reasons'); reasons.replaceChildren(); reasons.hidden = !failures.length;
  for (const finding of failures) {
    const name = rows.find(row => row.identity_id === finding.identity_id)?.display_name || finding.display_name;
    addText(reasons, 'li', `${name}${name !== finding.identity_id ? ` (${finding.identity_id})` : ''}: ${finding.summary}`);
  }
  if (inspector.open) {
    el('drawer-error').textContent = message; el('drawer-error').hidden = false;
    if (failures.length) el('drawer-error').append(reasons.cloneNode(true));
    el('drawer-error').querySelector('ul')?.removeAttribute('id');
  }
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
    operation.value = 'search'; operation.dispatchEvent(new Event('change'));
    focused = undefined; inspector.close(); el('detail').replaceChildren(); el('question-results').replaceChildren(); grid.deselectAll();
    view.value = 'candidates'; renderRows(); el('error').hidden = true;
    el('status-text').textContent = `Loaded ${steps.length} saved steps. Run a new search or question for current information.`;
  },
});
criteria.addEventListener('input', () => {
  if (!busy) showProgress(0, '', 'idle');
  if (mode === 'research') savedResearch.changed();
});
el('question').addEventListener('input', () => { if (!busy) showProgress(0, '', 'idle'); });
const experts = setupExperts(el('expert-editor'), criteria, () => busy, () => { showProgress(0, '', 'idle'); rows = []; steps = []; renderRows(); el('search-explanation').hidden = true; el('status-text').textContent = 'Agent ready. Run it to check current matches.'; });
function displayMode() {
  root.dataset.mode = mode;
  el('results-title').textContent = mode === 'expert' ? 'Expert matches' : 'Research findings';
  el('grid').setAttribute('aria-label', mode === 'expert' ? 'Expert matches' : 'Research findings');
  el('run').textContent = mode === 'expert' ? 'Run expert' : 'Search';
  view.options[0].textContent = mode === 'expert' ? 'Confirmed matches' : 'Candidates';
  el('expert-editor').hidden = mode !== 'expert'; operation.hidden = mode === 'expert';
  root.querySelector<HTMLElement>('.research-actions')!.hidden = mode === 'expert'; el('save-status').hidden = mode === 'expert';
  el('expert-mode').setAttribute('aria-pressed', String(mode === 'expert')); el('research-mode').setAttribute('aria-pressed', String(mode === 'research'));
  el('criteria-label').textContent = mode === 'expert' ? 'Expert definition' : 'Search criteria';
  criteria.placeholder = mode === 'expert' ? 'Describe your expertise, who you want to find, and their required or preferred needs…' : 'Search identities by interests, preferences or needs…';
  criteria.rows = mode === 'expert' ? 1 : 2; grid.setColumnsVisible(['score'], mode === 'expert'); experts.refresh();
}
for (const next of ['expert', 'research'] as const) el(`${next}-mode`).addEventListener('click', () => {
  if (busy || mode === next) return;
  workspaces.set(mode, { rows, steps, criteria: criteria.value, status: el('status-text').textContent || '' }); mode = next;
  const saved = workspaces.get(mode); rows = saved?.rows || []; steps = saved?.steps || []; criteria.value = saved?.criteria || '';
  el('status-text').textContent = saved?.status || (mode === 'expert' ? 'Choose an agent or describe who it should find.' : 'Enter a research question to begin.');
  operation.value = 'search'; operation.dispatchEvent(new Event('change')); focused = undefined; inspector.close();
  view.value = 'candidates'; el('error').hidden = true; el('search-explanation').hidden = true; showProgress(0, '', 'idle'); displayMode(); renderRows();
});
displayMode(); renderRows();
async function run(action: Operation, body: unknown) {
  if (busy) return;
  if (mode === 'expert' && action === 'search') experts.startSearch();
  busy = true; experts.refresh(); savedResearch.refresh(); el('error').hidden = true; el('drawer-error').hidden = true;
  if (action !== 'ask') grid.setGridOption('loading', true);
  const started = Date.now();
  const runLabel = el('run').textContent;
  if (action === 'ask') el('ask').textContent = 'Asking…';
  else el('run').textContent = mode === 'expert' ? 'Running…' : action === 'narrow' ? 'Checking…' : 'Searching…';
  const label = action === 'search' || action === 'expand' ? 'Comparing saved information across fixture identities' : 'Asking digital twins and checking their evidence';
  let percent = 1;
  const progressLabel = action === 'ask' ? 'Asking twins…' : action === 'narrow' ? 'Checking candidates…' : 'Searching identities…';
  const tick = () => {
    const elapsed = Date.now() - started;
    // shortcut: the API returns only final results; replace this labelled estimate when it exposes completed counts.
    percent = Math.min(90, Math.round(1 + 89 * (1 - Math.exp(-elapsed / 45000))));
    showProgress(percent, percent === 90 ? 'Still working…' : progressLabel, 'working');
    const text = `${label}… ${Math.floor(elapsed / 1000)}s`;
    el('status-text').textContent = text; el('drawer-status').textContent = text;
  };
  el('drawer-status').hidden = false;
  tick(); const timer = setInterval(tick, 1000);
  el('activity').classList.add('working'); root.setAttribute('aria-busy', 'true');
  for (const id of ['run', 'operation', 'criteria', 'question']) (el(id) as HTMLInputElement).disabled = true;
  selectionChanged();
  try {
    const response = await fetch(mode === 'expert' && action === 'search' ? '/api/v1/experts/search' : `/api/v1/research/${action === 'search' || action === 'expand' ? 'search' : 'query'}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Research could not be completed. Previous findings have been kept.');
    const result = data as ResearchResult;
    rows = updateRows(rows, result.findings, action);
    if (action === 'search') steps = [];
    const input = body as { criteria: string; question?: string };
    steps.push({ operation: action, criteria: input.criteria.trim(), ...(input.question ? { question: input.question } : {}), completed_at: new Date().toISOString(), result });
    if (mode === 'research') { if (action === 'search') savedResearch.reset(); else savedResearch.changed(); }
    if (action === 'search') { focused = undefined; el('detail').replaceChildren(); el('question-results').replaceChildren(); inspector.close(); }
    if (action !== 'ask') view.value = 'candidates'; renderRows();
    if (action === 'ask') {
      const answers = el('question-results'); answers.replaceChildren();
      for (const finding of result.findings) { const section = addText(answers, 'section', '', 'twin-answer'); addText(section, 'h3', rows.find(r => r.identity_id === finding.identity_id)?.display_name || finding.display_name); showFinding(section, finding); }
    }
    if (action === 'search') {
      const detail = el('search-details'); detail.replaceChildren(); el('search-explanation').hidden = !result.metrics && !result.plan;
      if (result.plan) {
        addText(detail, 'p', result.plan.target); addText(detail, 'p', result.plan.interpretation);
        const labels = new Map(result.findings.flatMap(f => f.evaluation?.conditions || []).map(c => [c.id, c.label]));
        const describe = (value: unknown, depth = 0): string => {
          if (value === null) return 'No required conditions';
          if (typeof value === 'string') return labels.get(value) || value;
          if (!value || typeof value !== 'object' || depth > 5) return 'Unavailable';
          const gate = value as { all?: unknown[]; any?: unknown[] }, parts = gate.all || gate.any;
          return Array.isArray(parts) ? `(${parts.map(x => describe(x, depth + 1)).join(gate.all ? ' AND ' : ' OR ')})` : 'Unavailable';
        };
        addText(detail, 'p', `Required: ${describe(result.plan.required)}`);
      }
      if (result.metrics) for (const [key, value] of Object.entries(result.metrics)) addText(detail, 'p', `${key.replaceAll('_', ' ')}: ${value}${key.endsWith('_ms') ? ' ms' : ''}`, 'metric');
      if (result.warnings?.length) reportError(result.warnings.join(' '));
    }
    if (mode === 'expert' && action === 'search') experts.afterSearch();
    const failures = result.findings.filter(f => f.status === 'error').length;
    el('status-text').textContent = `${result.total_identities} ${result.total_identities === 1 ? 'identity' : 'identities'} ${action === 'search' || action === 'expand' ? 'reviewed' : 'queried'} · ${rows.filter(r => r.status === 'match').length} matches · ${rows.filter(r => r.status === 'insufficient_info').length} need more info`;
    showProgress(100, failures ? 'Completed with failed checks' : result.warnings?.length ? 'Completed — questions need retry' : 'Completed', failures || result.warnings?.length ? 'warning' : 'complete');
    if (failures) reportError(`${failures} identity check${failures === 1 ? '' : 's'} failed.`, true, result.findings.filter(f => f.status === 'error'));
  } catch (error) { showProgress(percent, 'Stopped — retry when ready', 'failed'); reportError(error instanceof Error ? error.message : 'Research failed. Previous findings have been kept.'); el('status-text').textContent = 'Research stopped. Previous findings are still available.'; }
  finally {
    grid.setGridOption('loading', false);
    clearInterval(timer); el('run').textContent = runLabel; el('ask').textContent = 'Send question'; el('drawer-status').hidden = true; busy = false; el('activity').classList.remove('working'); root.removeAttribute('aria-busy');
    for (const id of ['run', 'operation', 'criteria', 'question']) (el(id) as HTMLInputElement).disabled = false;
    selectionChanged(); savedResearch.refresh(); experts.refresh();
  }
}
el('research-form').addEventListener('submit', event => {
  event.preventDefault(); const action = mode === 'expert' ? 'search' : operation.value as Operation;
  if (action === 'narrow') {
    const ids = currentCandidates(rows).map(r => r.identity_id);
    if (!ids.length) return reportError('Run a search first so there are candidates to narrow.');
    void run(action, { criteria: criteria.value, identity_ids: ids, question: 'Does this person meet these criteria? Explain the supporting evidence, contradictions and missing information.' });
  } else void run(action, mode === 'expert' ? { criteria: experts.searchCriteria(), match_threshold: experts.matchThreshold() } : { criteria: criteria.value });
});
el('question-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!criteria.value.trim()) return reportError('Enter the research criteria before asking the twins.');
  if (selected.length) void run('ask', { criteria: mode === 'expert' ? experts.searchCriteria() : criteria.value, question: el<HTMLTextAreaElement>('question').value, identity_ids: selected });
});
