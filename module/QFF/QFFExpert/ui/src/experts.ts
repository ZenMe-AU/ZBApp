import type { ExpertAgent } from '../../func/src/agents.ts';
export function setupExperts(host: HTMLElement, criteria: HTMLTextAreaElement, busy: () => boolean, changed: () => void) {
  host.innerHTML = `<div class="expert-picker"><label for="expert-choice" class="sr-only">Expert agent</label><select id="expert-choice"><option value="">Saved agents</option></select><button id="new-expert" type="button" aria-label="New agent">New</button><button id="edit-expert" type="button">Save Agent</button><span id="expert-note" role="status"></span></div>
    <dialog id="expert-save-dialog" aria-labelledby="expert-save-title">
      <header class="library-header"><h2 id="expert-save-title">Save agent</h2><button id="close-expert-save" type="button" class="close-button" aria-label="Close save agent">×</button></header>
      <form id="expert-save-form"><label for="expert-name">Agent name</label><input id="expert-name" required maxlength="120" autocomplete="off" placeholder="e.g. Brisbane student housing"><label for="agent-purpose" class="expert-purpose-label">Purpose</label><input id="agent-purpose" maxlength="1000" placeholder="What should this agent help you achieve?"><label for="expert-purpose" class="expert-purpose-label">Matching criteria</label><textarea id="expert-purpose" required maxlength="6000" rows="5"></textarea><p id="expert-save-error" role="alert" hidden></p><div class="expert-save-actions"><button id="cancel-expert-save" type="button">Cancel</button><button id="save-expert" class="primary" type="submit">Save agent</button></div></form>
    </dialog>`;
  const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const choice = el<HTMLSelectElement>('expert-choice'), name = el<HTMLInputElement>('expert-name'), purpose = el<HTMLInputElement>('agent-purpose'), note = el('expert-note');
  const dialog = el<HTMLDialogElement>('expert-save-dialog'), prompt = el('expert-save-prompt'), error = el('expert-save-error');
  const threshold = el<HTMLInputElement>('match-percentage');
  try {
    const stored = localStorage.getItem('qff-expert-match-percentage');
    if (stored !== null && stored.trim() && Number.isInteger(Number(stored)) && Number(stored) >= 0 && Number(stored) <= 100) threshold.value = stored;
  } catch { /* Browser storage is optional; the setting still works for this session. */ }
  threshold.addEventListener('input', () => {
    if (busy()) return;
    changed();
    if (!threshold.validity.valid) return;
    try { localStorage.setItem('qff-expert-match-percentage', threshold.value); } catch { /* Keep the session value. */ }
  });
  let agents: ExpertAgent[] = [], current: ExpertAgent | undefined, id: string = crypto.randomUUID(), saving = false, loading = false, searched = '', dismissed = '';
  const dirty = () => criteria.value.trim() !== (current?.definition || '');
  async function request(path: string, body?: unknown) {
    const response = await fetch(`/api/v1/experts${path}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json(); if (!response.ok) throw new Error(data.error || 'The Expert definition could not be saved or loaded.'); return data;
  }
  function options() {
    choice.replaceChildren(new Option('Saved agents', ''), ...agents.map(a => new Option(a.name, a.expert_id))); choice.value = current?.expert_id || '';
  }
  criteria.addEventListener('input', () => { if (!host.hidden) { note.textContent = ''; refresh(); } });
  async function load(next: string) {
    if (busy() || saving || loading) { choice.value = current?.expert_id || ''; return; }
    if (dirty() && !window.confirm('Discard the unsaved changes to this Expert definition?')) { choice.value = current?.expert_id || ''; return; }
    loading = true; refresh();
    try {
      const loaded: ExpertAgent | undefined = next ? await request(`/${encodeURIComponent(next)}`) : undefined;
      current = loaded; id = loaded?.expert_id || crypto.randomUUID(); criteria.value = loaded?.definition || ''; searched = dismissed = '';
      choice.value = loaded?.expert_id || ''; note.textContent = ''; changed(); criteria.focus();
    } catch (e) { choice.value = current?.expert_id || ''; note.textContent = (e as Error).message; }
    finally { loading = false; refresh(); }
  }
  choice.addEventListener('change', () => void load(choice.value)); el('new-expert').addEventListener('click', () => void load(''));
  function openSave() {
    if (busy() || saving || loading) return;
    name.value = current?.name || ''; purpose.value = current?.purpose || ''; el<HTMLTextAreaElement>('expert-purpose').value = criteria.value; error.hidden = true;
    el('expert-save-title').textContent = current ? 'Save agent changes' : 'Save agent';
    dialog.showModal(); name.focus();
  }
  el('offer-save-expert').addEventListener('click', openSave); el('edit-expert').addEventListener('click', openSave);
  el('dismiss-save-expert').addEventListener('click', () => { dismissed = criteria.value.trim(); refresh(); criteria.focus(); });
  for (const button of ['close-expert-save', 'cancel-expert-save']) el(button).addEventListener('click', () => { if (!saving) dialog.close(); });
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  dialog.addEventListener('close', () => { if (prompt.hidden) criteria.focus(); });
  el<HTMLFormElement>('expert-save-form').addEventListener('submit', async event => {
    event.preventDefault(); if (busy() || saving || loading) return;
    const definition = el<HTMLTextAreaElement>('expert-purpose').value;
    if (!name.value.trim() || !definition.trim()) { error.textContent = 'Enter an agent name and matching criteria.'; error.hidden = false; return; }
    saving = true; refresh(); error.hidden = true; el('save-expert').textContent = 'Saving…';
    try {
      const previousPurpose = current?.purpose || '';
      current = await request('', { expert_id: id, expected_revision: current?.revision || 0, name: name.value, purpose: purpose.value, definition });
      const purposeChanged = criteria.value.trim() !== current!.definition || previousPurpose !== (current!.purpose || '');
      criteria.value = current!.definition; if (purposeChanged) changed();
      agents = [...agents.filter(a => a.expert_id !== id), current!]; options(); searched = dismissed = ''; note.textContent = 'Agent saved'; dialog.close();
    } catch (e) { error.textContent = (e as Error).message; error.hidden = false; }
    finally { saving = false; el('save-expert').textContent = 'Save agent'; refresh(); }
  });
  function refresh() {
    const disabled = busy() || saving || loading;
    for (const input of host.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, textarea, select, button')) input.disabled = disabled;
    criteria.disabled = disabled;
    el('match-percentage-control').hidden = host.hidden;
    threshold.disabled = disabled || Boolean(host.hidden);
    for (const id of ['run', 'expert-mode', 'research-mode']) el<HTMLButtonElement>(id).disabled = disabled;
    prompt.hidden = host.hidden || disabled || !dirty() || !searched || searched !== criteria.value.trim() || dismissed === searched;
    el('expert-save-question').textContent = current ? 'Do you want to save these agent changes?' : 'Do you want to save this agent?';
  }
  void request('').then(data => { agents = data.agents; options(); }).catch(e => { note.textContent = e.message; });
  return { refresh, matchThreshold() { return threshold.valueAsNumber; }, searchCriteria() { return current?.purpose?.trim() ? `Agent purpose: ${current.purpose.trim()}\n\nMatching criteria: ${criteria.value.trim()}` : criteria.value; }, afterSearch() { searched = criteria.value.trim(); }, startSearch() { searched = ''; } };
}
