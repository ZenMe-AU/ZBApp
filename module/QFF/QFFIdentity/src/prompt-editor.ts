import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { keepDialogFocus } from "./dialogs.ts";

const files = ["buddy", "classification", "profile-organizer", "digital-twin"];
type Draft = { text: string; revision: string; original: string };
const drafts = new Map<string, Draft>();
const icon = (path: string) => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;

class PromptPane extends HTMLElement {
  view?: EditorView;
  resize?: ResizeObserver;
  disconnectedCallback() { this.resize?.disconnect(); this.view?.destroy(); }
}
if (!customElements.get("qff-prompt-pane")) customElements.define("qff-prompt-pane", PromptPane);

export function mountPromptEditor(panel: HTMLElement, mode: "settings" | "buddy" | "twin" = "settings", actions?: HTMLElement) {
  const advanced = mode === "settings";
  panel.className = "prompt-editor";
  panel.innerHTML = `${advanced ? `<aside aria-label="Prompt files">
    <strong>Explorer</strong>
    ${files.map(file => `<button data-file="${file}">${icon("M4 20V4h11l5 5v11H4Zm10-16v6h6M8 14h8M8 17h5")}${file}.md</button>`).join("")}
    <strong>Outline</strong><nav aria-label="Jump to paragraph"></nav></aside>` : ""}
    <div class="prompt-main"><div class="prompt-bar">
      <button aria-label="Toggle files" title="Toggle files">${icon("M3 4h18v16H3zM9 4v16")}</button>
      <button aria-label="Find" title="Find (Ctrl/⌘ F)">${icon("M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6")}</button>
      <button aria-label="Word wrap" aria-pressed="true" title="Word wrap">${icon("M3 6h18M3 11h14a4 4 0 0 1 0 8h-5m3-3-3 3 3 3M3 16h4")}</button>
      <button aria-label="Reload" title="Reload file">${icon("M21 11a9 9 0 1 0-2 7M21 4v7h-7")}</button>
      <button class="primary" title="Save &amp; Reload (Ctrl/⌘ S)" disabled>Save &amp; Reload</button>
    </div><qff-prompt-pane></qff-prompt-pane>
    <div class="prompt-status"><span role="status"></span><span>Shared across identities</span><span></span></div></div>`;
  const pane = panel.querySelector<PromptPane>("qff-prompt-pane")!;
  const status = panel.querySelector<HTMLElement>('[role="status"]')!;
  const cursor = panel.querySelector<HTMLElement>(".prompt-status span:last-child")!;
  const bar = panel.querySelector<HTMLElement>(".prompt-bar")!;
  const outline = panel.querySelector("nav")!;
  const [toggle, find, wrap, reload, save] = panel.querySelectorAll<HTMLButtonElement>(".prompt-bar button");
  const buttons = [...panel.querySelectorAll<HTMLButtonElement>("[data-file]")];
  let file = mode === "twin" ? "digital-twin" : "buddy";
  let draft: Draft | undefined;
  const wrapping = new Compartment();
  const editable = new Compartment();
  let wrapped = true;
  const narrow = () => panel.clientWidth < 680;
  function showFiles(show: boolean) {
    panel.classList.toggle("show-files", show);
    toggle.setAttribute("aria-expanded", String(show));
  }
  let compact = narrow();
  if (actions) actions.append(bar);
  toggle.hidden = !advanced;
  showFiles(advanced && !compact);
  pane.resize = new ResizeObserver(() => {
    if (compact !== narrow()) {
      compact = narrow();
      showFiles(advanced && !compact);
    }
  });
  pane.resize.observe(panel);
  toggle.onclick = () => showFiles(!panel.classList.contains("show-files"));
  function refresh(message?: string) {
    const dirty = draft && draft.text !== draft.original;
    save.disabled = !dirty || !draft?.text.trim();
    status.textContent = message ?? (dirty ? "Unsaved changes" : "Markdown");
    for (const button of buttons) {
      button.setAttribute("aria-current", String(button.dataset.file === file));
      button.classList.toggle("modified", drafts.has(button.dataset.file!));
    }
  }
  function drawOutline(state: EditorState) {
    outline.replaceChildren();
    for (let i = 1; i <= state.doc.lines; i++) {
      const line = state.doc.line(i);
      if (!line.text.trim()) continue;
      const button = document.createElement("button");
      button.textContent = line.text.trim().slice(0, 80);
      button.title = line.text.slice(0, 180);
      button.onclick = () => {
        if (narrow()) showFiles(false);
        view.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: "start" }) });
        view.focus();
      };
      outline.append(button);
    }
  }
  function position(state: EditorState) {
    const pos = state.selection.main.head, line = state.doc.lineAt(pos);
    cursor.textContent = `Ln ${line.number}, Col ${pos - line.from + 1}`;
  }
  const stateFor = (doc: string) => EditorState.create({ doc, extensions: [
    lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), history(), search({ top: true }),
    EditorView.contentAttributes.of({ "aria-label": "Prompt text", spellcheck: "false" }),
    wrapping.of(wrapped ? EditorView.lineWrapping : []), editable.of(EditorState.readOnly.of(!draft)),
    keymap.of([{ key: "Mod-s", run: () => { save.click(); return true; } }, ...searchKeymap, ...historyKeymap, ...defaultKeymap]),
    EditorView.updateListener.of(update => {
      if (update.selectionSet || update.docChanged) position(update.state);
      if (!update.docChanged || !draft) return;
      draft.text = update.state.doc.toString();
      if (draft.text === draft.original) drafts.delete(file);
      else drafts.set(file, draft);
      refresh();
      if (advanced) drawOutline(update.state);
    })
  ] });
  const view = pane.view = new EditorView({ parent: pane, state: stateFor("") });
  find.onclick = () => openSearchPanel(view);
  wrap.onclick = () => {
    wrapped = !wrapped;
    wrap.setAttribute("aria-pressed", String(wrapped));
    view.dispatch({ effects: wrapping.reconfigure(wrapped ? EditorView.lineWrapping : []) });
  };
  function display() {
    view.setState(stateFor(draft?.text ?? ""));
    position(view.state);
    if (advanced) drawOutline(view.state);
    panel.dataset.promptFile = file;
    refresh();
  }
  async function load(write = false) {
    for (const button of [...buttons, reload, save]) button.disabled = true;
    view.dispatch({ effects: editable.reconfigure(EditorState.readOnly.of(true)) });
    status.textContent = write ? "Saving…" : "Loading…";
    try {
      const response = await fetch("/__qff/prompts/" + file, {
        method: write ? "PUT" : "GET", headers: { "X-QFF-Editor": "1", "X-QFF-Revision": draft?.revision ?? "" },
        body: write ? draft?.text : undefined
      });
      const result = await response.json();
      if (!response.ok) {
        refresh(response.status === 409 ? "File changed. Copy your edits before reloading."
          : response.status === 422 && result.marker ? "Keep exactly one " + result.marker + " in the prompt."
          : response.status === 413 ? "Prompt exceeds 128 KB." : "Couldn’t open or save this prompt. Try again.");
        return;
      }
      drafts.delete(file);
      const text = result.text.replace(/\r\n?/g, "\n");
      draft = { revision: result.revision, text, original: text };
      if (!pane.isConnected) return;
      if (!write || text !== view.state.doc.toString()) display();
      refresh(write ? "Saved. Applies on the next request." : undefined);
    } catch {
      refresh("Couldn’t reach the local prompt editor.");
    } finally {
      if (pane.isConnected) view.dispatch({ effects: editable.reconfigure(EditorState.readOnly.of(!draft)) });
      for (const button of [...buttons, reload]) button.disabled = false;
    }
  }
  function open(name: string) {
    if (!advanced && name !== file) return;
    file = name;
    draft = drafts.get(file);
    if (narrow()) showFiles(false);
    display();
    if (!draft) void load();
  }
  for (const button of buttons) button.onclick = () => open(button.dataset.file!);
  reload.onclick = () => {
    if (!draft || draft.text === draft.original || window.confirm("Discard your edits and reload the saved prompt?")) void load();
  };
  save.onclick = () => void load(true);
  open(file);
}
export function openTwinPrompt() {
  const dialog = document.createElement("dialog");
  dialog.className = "twin-prompt";
  dialog.setAttribute("aria-label", "Digital Twin prompt");
  dialog.innerHTML = '<div class="dialog-header"><h2>View Prompt</h2><button class="icon-button" aria-label="Close prompt">×</button></div><section></section>';
  dialog.querySelector("button")!.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  keepDialogFocus(dialog);
  dialog.showModal();
  mountPromptEditor(dialog.querySelector("section")!, "twin");
}
