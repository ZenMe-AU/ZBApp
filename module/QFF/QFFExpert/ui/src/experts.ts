import type { ExpertAgent } from '../../func/src/agents.ts';
export function setupExperts(host: HTMLElement, criteria: HTMLTextAreaElement, busy: () => boolean, changed: () => void, reportError: (message: string) => void) {
  host.innerHTML = `<div class="expert-picker"><label for="expert-choice" class="sr-only">Saved expert</label><select id="expert-choice"><option value="">Saved experts</option></select><button id="new-expert" type="button" aria-label="Reset expert">Reset</button><button id="edit-expert" type="button">Save Expert</button><span id="expert-note" role="status"></span></div>
    <dialog id="expert-save-dialog" aria-labelledby="expert-save-title">
      <header class="library-header"><h2 id="expert-save-title">Save Expert</h2><button id="close-expert-save" type="button" class="close-button" aria-label="Close save expert">×</button></header>
      <form id="expert-save-form">
        <label for="expert-name">Expert name</label>
        <input id="expert-name" required maxlength="120" autocomplete="off" placeholder="e.g. Brisbane student housing">
        <label for="expert-criteria">Matching criteria</label>
        <textarea id="expert-criteria" required maxlength="6000" rows="5"></textarea>
        <p id="expert-save-error" role="alert" hidden></p>
        <div class="expert-save-actions"><button id="delete-expert" type="button" hidden>Delete Expert</button><button id="cancel-expert-save" type="button">Cancel</button><button id="save-expert" class="primary" type="submit">Save Expert</button></div>
      </form>
    </dialog>`;
  const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const choice = el<HTMLSelectElement>('expert-choice'), name = el<HTMLInputElement>('expert-name'), note = el('expert-note');
  const editorCriteria = el<HTMLTextAreaElement>('expert-criteria');
  const dialog = el<HTMLDialogElement>('expert-save-dialog'), error = el('expert-save-error');
  const threshold = el<HTMLInputElement>('match-percentage');
  threshold.addEventListener('input', () => {
    if (busy()) return;
    changed(); refresh();
  });
  let agents: ExpertAgent[] = [], current: ExpertAgent | undefined, id: string = crypto.randomUUID(), saving = false, loading = false;
  const dirty = () => criteria.value.trim() !== (current?.definition || '') || threshold.valueAsNumber !== (current?.match_threshold ?? 80);
  async function request(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
    const response = await fetch(`/api/v1/experts${path}`, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json(); if (!response.ok) throw new Error(data.error || 'The Expert definition could not be saved or loaded.'); return data;
  }
  function options() {
    choice.replaceChildren(new Option('Saved experts', ''), ...agents.map(a => new Option(a.name, a.expert_id))); choice.value = current?.expert_id || '';
  }
  criteria.addEventListener('input', () => { if (!host.hidden) { note.textContent = ''; refresh(); } });
  async function load(next: string) {
    if (busy() || saving || loading) { choice.value = current?.expert_id || ''; return; }
    if (dirty() && !window.confirm('Discard the unsaved changes to this Expert definition?')) { choice.value = current?.expert_id || ''; return; }
    loading = true; refresh();
    try {
      const loaded: ExpertAgent | undefined = next ? await request(`/${encodeURIComponent(next)}`) : undefined;
      current = loaded; id = loaded?.expert_id || crypto.randomUUID(); criteria.value = loaded?.definition || ''; threshold.value = String(loaded?.match_threshold ?? 80);
      choice.value = loaded?.expert_id || ''; note.textContent = ''; changed(); criteria.focus();
    } catch (e) { choice.value = current?.expert_id || ''; reportError((e as Error).message); note.textContent = 'Couldn’t load this expert. Please try again.'; }
    finally { loading = false; refresh(); }
  }
  choice.addEventListener('change', () => void load(choice.value)); el('new-expert').addEventListener('click', () => void load(''));
  function openSave() {
    if (busy() || saving || loading) return;
    name.value = current?.name || ''; editorCriteria.value = criteria.value; error.hidden = true;
    el('expert-save-title').textContent = current ? 'Save Expert changes' : 'Save Expert';
    el('delete-expert').hidden = !current;
    dialog.showModal(); name.focus();
  }
  el('edit-expert').addEventListener('click', openSave);
  for (const button of ['close-expert-save', 'cancel-expert-save']) el(button).addEventListener('click', () => { if (!saving) dialog.close(); });
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  dialog.addEventListener('close', () => criteria.focus());
  el<HTMLFormElement>('expert-save-form').addEventListener('submit', async event => {
    event.preventDefault(); if (busy() || saving || loading) return;
    const definition = editorCriteria.value;
    if (!name.value.trim() || !definition.trim() || !threshold.validity.valid) { error.textContent = 'Enter an expert name, matching criteria and a match percentage from 0 to 100.'; error.hidden = false; return; }
    saving = true; refresh(); error.hidden = true; el('save-expert').textContent = 'Saving…';
    try {
      current = await request('', { expert_id: id, expected_revision: current?.revision || 0, name: name.value, definition, match_threshold: threshold.valueAsNumber });
      const criteriaChanged = criteria.value.trim() !== current!.definition;
      criteria.value = current!.definition; if (criteriaChanged) changed();
      agents = [...agents.filter(a => a.expert_id !== id), current!]; options(); note.textContent = 'Expert saved'; dialog.close();
    } catch (e) { reportError((e as Error).message); error.textContent = 'Couldn’t save this expert. Please try again. Your changes are still here.'; error.hidden = false; }
    finally { saving = false; el('save-expert').textContent = 'Save Expert'; refresh(); }
  });
  el('delete-expert').addEventListener('click', async () => {
    if (!current || busy() || saving || loading || !window.confirm(`Delete “${current.name}”?`)) return;
    saving = true; refresh(); error.hidden = true;
    try {
      await request(`/${encodeURIComponent(current.expert_id)}`, { expected_revision: current.revision }, 'DELETE');
      agents = agents.filter(a => a.expert_id !== current!.expert_id);
      current = undefined; id = crypto.randomUUID(); criteria.value = ''; threshold.value = '80';
      options(); changed(); note.textContent = 'Expert deleted'; dialog.close();
    } catch (e) { reportError((e as Error).message); error.textContent = 'Couldn’t delete this expert. Please try again.'; error.hidden = false; }
    finally { saving = false; refresh(); }
  });
  function refresh() {
    const disabled = busy() || saving || loading;
    for (const input of host.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, textarea, select, button')) input.disabled = disabled;
    criteria.disabled = disabled;
    el('match-percentage-control').hidden = host.hidden;
    threshold.disabled = disabled || Boolean(host.hidden);
    for (const id of ['run', 'expert-mode', 'research-mode']) el<HTMLButtonElement>(id).disabled = disabled;
  }
  void request('').then(data => { agents = data.agents; options(); }).catch(e => { reportError(e.message); note.textContent = 'Saved experts are unavailable. Please reload to try again.'; });
  return { refresh, matchThreshold() { return threshold.valueAsNumber; } };
}
