import type { Definition, ResearchSnapshot, SaveRequest } from '../../func/src/saved-research.ts';

export function setupSavedResearch(options: {
  snapshot: () => ResearchSnapshot;
  restore: (snapshot: ResearchSnapshot) => void;
  busy: () => boolean;
  reportError: (message: string) => void;
  setBusy: (busy: boolean) => void;
}) {
  const dialog = document.querySelector<HTMLDialogElement>('#research-library')!;
  const title = document.querySelector<HTMLElement>('#library-title')!;
  const list = document.querySelector<HTMLElement>('#research-list')!;
  const form = document.querySelector<HTMLFormElement>('#save-research-form')!;
  const name = document.querySelector<HTMLInputElement>('#research-name')!;
  const error = document.querySelector<HTMLElement>('#library-error')!;
  const save = document.querySelector<HTMLButtonElement>('#save-research')!;
  const browse = document.querySelector<HTMLButtonElement>('#browse-research')!;
  const status = document.querySelector<HTMLElement>('#save-status')!;
  let active: Definition | undefined, openedVersion = 0, dirty = false;
  let pending: { key: string; request: SaveRequest } | undefined;
  let newDefinitionId = crypto.randomUUID();
  const showError = (e: unknown) => {
    options.reportError(e instanceof Error ? e.message : String(e));
    error.textContent = 'Couldn’t save or load this research. Please try again. Your current results have been kept.'; error.hidden = false;
  };
  function refresh() {
    save.disabled = options.busy() || !options.snapshot().steps.length || (!!active && !dirty);
    browse.disabled = options.busy();
    status.textContent = active ? `${active.name} · v${openedVersion}${dirty ? ' · Unsaved changes' : ' · Saved'}` : options.snapshot().steps.length ? 'Not saved' : '';
    status.title = status.textContent;
  }
  async function request(path: string, body?: unknown) {
    const response = await fetch(`/api/v1/research/saved${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', ...(body ? { body: JSON.stringify(body) } : {}) });
    const value = await response.json();
    if (!response.ok) throw new Error(value.error || 'Could not save or load research. Your current results have been kept.');
    return value;
  }
  function showForm() {
    title.textContent = 'Save research'; list.hidden = true; form.hidden = false; error.hidden = true;
    name.value = active?.name || options.snapshot().criteria.slice(0, 120);
    if (!dialog.open) dialog.showModal(); name.focus();
  }
  save.addEventListener('click', showForm);
  document.querySelector('#close-library')!.addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (options.busy() || !name.value.trim()) return;
    const payload = structuredClone(options.snapshot());
    const content = { definition_id: active?.definition_id || newDefinitionId, expected_revision: active?.revision || 0, name: name.value.trim(), payload };
    const key = JSON.stringify(content);
    if (!pending || pending.key !== key) pending = { key, request: { ...content, snapshot_id: crypto.randomUUID() } };
    error.hidden = true; options.setBusy(true); refresh();
    const submit = form.querySelector<HTMLButtonElement>('button[type=submit]')!; submit.disabled = true; submit.textContent = 'Saving…';
    try {
      const saved: Definition = await request('', pending.request);
      const ownRevision = saved.revisions.find(r => r.snapshot_id === pending!.request.snapshot_id);
      if (!ownRevision) throw new Error('The save could not be confirmed. Retry using the same save request.');
      active = saved; openedVersion = ownRevision.revision; dirty = false; pending = undefined; dialog.close();
    } catch (e) { showError(e); }
    finally { options.setBusy(false); submit.disabled = false; submit.textContent = 'Save'; refresh(); }
  });
  browse.addEventListener('click', async () => {
    title.textContent = 'Saved research'; form.hidden = true; list.hidden = false; error.hidden = true; list.textContent = 'Loading…';
    dialog.showModal(); options.setBusy(true); refresh();
    try {
      const data: { definitions: Definition[] } = await request(''); list.replaceChildren();
      if (!data.definitions.length) { list.textContent = 'No saved research yet. Run a search, then choose Save.'; return; }
      for (const definition of data.definitions) {
        const item = document.createElement('section'); item.className = 'saved-research-item';
        const heading = document.createElement('h3'); heading.textContent = definition.name;
        const meta = document.createElement('p'); meta.textContent = `Saved ${new Date(definition.updated_at).toLocaleString()}`;
        const controls = document.createElement('div'); controls.className = 'saved-research-controls';
        const versions = document.createElement('select'); versions.setAttribute('aria-label', `Version of ${definition.name}`);
        for (const revision of [...definition.revisions].reverse()) {
          const option = document.createElement('option'); option.value = revision.snapshot_id;
          option.textContent = `Version ${revision.revision} · ${revision.execution_count} steps`; versions.append(option);
        }
        const open = document.createElement('button'); open.type = 'button'; open.textContent = 'Open'; open.setAttribute('aria-label', `Open ${definition.name}`);
        open.addEventListener('click', async () => {
          if (options.busy()) return;
          if (dirty && !window.confirm('Replace the current unsaved results? Cancel to save them first.')) return;
          options.setBusy(true); refresh(); error.hidden = true; open.disabled = true; open.textContent = 'Opening…';
          try {
            const saved = await request(`/${definition.definition_id}?snapshot_id=${encodeURIComponent(versions.value)}`);
            // Reconstruct successfully before replacing the currently visible dataset.
            options.restore(saved.snapshot.payload);
            active = saved.definition; openedVersion = saved.opened_revision; pending = undefined; dirty = false; dialog.close();
          } catch (e) { showError(e); }
          finally { options.setBusy(false); open.disabled = false; open.textContent = 'Open'; refresh(); }
        });
        controls.append(versions, open); item.append(heading, meta, controls); list.append(item);
      }
    } catch (e) { list.textContent = ''; showError(e); }
    finally { options.setBusy(false); refresh(); }
  });
  window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
  refresh();
  return {
    refresh,
    changed() { dirty = options.snapshot().steps.length > 0; refresh(); },
    reset() { active = undefined; openedVersion = 0; newDefinitionId = crypto.randomUUID(); pending = undefined; dirty = options.snapshot().steps.length > 0; refresh(); },
  };
}
