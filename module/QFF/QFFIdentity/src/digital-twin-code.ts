import { keepDialogFocus } from './dialogs.ts';

export function openTwinCode() {
  if (!import.meta.env.DEV || document.querySelector('.twin-code')) return;
  const opener = document.activeElement as HTMLElement | null;
  const dialog = document.createElement('dialog');
  dialog.className = 'twin-code';
  dialog.setAttribute('aria-labelledby', 'twin-code-title');
  dialog.innerHTML = `<div class="dialog-header"><h2 id="twin-code-title">Digital Twin test code</h2><button type="button" aria-label="Close test code">×</button></div>
    <p class="twin-code-intro">Read-only developer view. Mock tests use fake data and a fake AI. The Azure comparison uses fake data with the real model and incurs API usage. Opening this viewer runs neither test.</p>
    <div class="twin-code-controls"><label>File <select aria-label="Test source file">
      <option value="guide">How to run the tests</option>
      <option value="mock">Mock model tests · flow.test.ts</option>
      <option value="fixture">Fake Repository · http-fixture.ts</option>
      <option value="benchmark">Azure comparison · compare-flows.ts</option>
      <option value="results">Recorded comparison results</option>
      <option value="agent">IDT tool loop · agent.ts</option>
      <option value="preferences">Repository · read-preferences.ts</option>
      <option value="schemas">Tool data models · schemas.ts</option>
    </select></label><label><input type="checkbox" checked data-wrap> Wrap lines</label><button type="button" data-reload>Reload</button></div>
    <p class="twin-code-path"></p><p role="status" aria-live="polite"></p>
    <pre tabindex="0" aria-label="Source code" class="twin-code-content wrap"><code></code></pre>`;
  keepDialogFocus(dialog);
  document.body.append(dialog);
  const select = dialog.querySelector('select')!;
  const code = dialog.querySelector('code')!;
  const path = dialog.querySelector<HTMLElement>('.twin-code-path')!;
  const status = dialog.querySelector<HTMLElement>('[role="status"]')!;
  const controller = new AbortController();
  let sequence = 0;
  async function load() {
    const current = ++sequence;
    status.textContent = 'Loading source…'; code.textContent = ''; path.textContent = '';
    try {
      const response = await fetch(`/__idt-code?file=${encodeURIComponent(select.value)}`, { cache: 'no-store', signal: controller.signal });
      const data = await response.json();
      if (!response.ok || typeof data.content !== 'string' || typeof data.path !== 'string') throw Error('Source file could not be loaded.');
      if (current !== sequence || controller.signal.aborted) return;
      code.textContent = data.content; path.textContent = data.path;
      status.textContent = `${data.content.split('\n').length} lines · Read only`;
    } catch {
      if (current === sequence && !controller.signal.aborted) status.textContent = 'Source file could not be loaded. Try Reload.';
    }
  }
  select.onchange = () => void load();
  dialog.querySelector<HTMLButtonElement>('[data-reload]')!.onclick = () => void load();
  dialog.querySelector<HTMLInputElement>('[data-wrap]')!.onchange = event => dialog.querySelector('pre')!.classList.toggle('wrap', (event.target as HTMLInputElement).checked);
  dialog.querySelector<HTMLButtonElement>('[aria-label="Close test code"]')!.onclick = () => dialog.close();
  dialog.addEventListener('close', () => { controller.abort(); dialog.remove(); if (opener?.isConnected) opener.focus(); }, { once: true });
  dialog.showModal(); void load();
}
