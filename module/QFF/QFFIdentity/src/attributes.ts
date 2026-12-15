import { createGrid, type ICellRendererParams } from "ag-grid-community";
import type { PersonalDetail, ProfileSnapshot } from "../../IdentityRepository/src/contracts.ts";
import { api, ApiError } from "./api.ts";
import { confirmAction, keepDialogFocus } from "./dialogs.ts";
import { clearFieldErrors, showFieldErrors, validateForm } from "./forms.ts";
import { identityGridTheme } from "./grid.ts";

const fields = ["label", "value"] as const;
const fieldFilter = () => ({ query: "", excluded: new Set<string>(), expanded: false });
const newFilters = () => ({ label: fieldFilter(), value: fieldFilter(), width: 280, open: false, focusNext: false });
const filters = new Map<string, ReturnType<typeof newFilters>>();
export function renderAttributes(container: HTMLElement, add: HTMLButtonElement, snapshot: ProfileSnapshot,
  editIcon: string, onSaved: () => Promise<void>, onDirty: (dirty: boolean) => void) {
  const { identity_id, details = [] } = snapshot.profile.identity;
  container.innerHTML = `
    <section class="attribute-layout">
      <div class="attribute-table"><div class="attribute-grid" aria-label="Attributes"></div>
        <div class="inline-feedback" hidden><span role="alert"></span><button>Discard edits</button></div>
      </div>
      <div class="attribute-divider" role="separator" tabindex="0" aria-label="Resize filters"
        aria-controls="attribute-filters" aria-orientation="vertical" aria-valuemin="200"
        title="Drag or use arrow keys to resize. Double-click to reset."></div>
      <aside id="attribute-filters" class="attribute-filters" aria-label="Filter attributes">
        <div class="attribute-filter-head">
          <input type="search" aria-label="Search filters" placeholder="Search filters…" />
          <button class="clear-filters text-button" type="button">Clear filters</button>
        </div>
      </aside>
      <button type="button" class="attribute-filter-tab" aria-controls="attribute-filters">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 5h18M6 12h12M10 19h4"/></svg>
        Filters<span hidden></span>
      </button>
    </section>
    <dialog aria-labelledby="attribute-title">
      <h2 id="attribute-title"></h2>
      <form novalidate>
        <label>Label<input name="label" required maxlength="120" autofocus /></label>
        <label>Value<textarea name="value" required maxlength="4000" rows="5"></textarea></label>
        <div role="alert" hidden></div>
        <div class="dialog-actions">
          <button type="button" class="danger-text">Delete</button>
          <button type="button" class="cancel">Cancel</button>
          <button type="submit" class="primary">Save</button>
        </div>
      </form>
    </dialog>`;
  const filter = filters.get(identity_id) ?? newFilters();
  filters.set(identity_id, filter);
  const side = container.querySelector<HTMLElement>(".attribute-filters")!;
  const toggle = container.querySelector<HTMLButtonElement>(".attribute-filter-tab")!;
  const search = side.querySelector("input")!;
  const clear = side.querySelector<HTMLButtonElement>(".clear-filters")!;
  const badge = toggle.querySelector("span")!;
  const active = () => fields.filter(f => filter[f].query.trim() || filter[f].excluded.size).length;
  const divider = container.querySelector<HTMLElement>(".attribute-divider")!;
  const layout = side.parentElement!;
  const maxWidth = () => Math.max(200, Math.min(560, layout.clientWidth - 380));
  function sizeFilters(width?: number) {
    const max = maxWidth();
    if (width !== undefined) filter.width = Math.round(Math.min(max, Math.max(200, width)));
    const actual = Math.min(max, filter.width);
    side.style.setProperty("--filter-width", actual + "px");
    divider.setAttribute("aria-valuemax", String(max));
    divider.setAttribute("aria-valuenow", String(actual));
  }
  const observer = new ResizeObserver(() => sizeFilters());
  observer.observe(layout);
  let start = 0;
  divider.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    start = side.offsetWidth + event.clientX;
    divider.setPointerCapture(event.pointerId);
  };
  divider.onpointermove = event => {
    if (divider.hasPointerCapture(event.pointerId)) sizeFilters(start - event.clientX);
  };
  divider.ondblclick = () => sizeFilters(280);
  divider.onkeydown = event => {
    if (event.key === "ArrowLeft") sizeFilters(side.offsetWidth + 16);
    else if (event.key === "ArrowRight") sizeFilters(side.offsetWidth - 16);
    else if (event.key === "Home") sizeFilters(200);
    else if (event.key === "End") sizeFilters(maxWidth());
    else return;
    event.preventDefault();
  };
  side.onkeydown = event => {
    if (event.key === "Escape") {
      filter.open = false;
      showFilters();
      toggle.focus();
    }
  };
  function showFilters() {
    divider.hidden = side.hidden = !filter.open;
    sizeFilters();
    toggle.title = filter.open ? "Collapse filters" : "Show filters";
    toggle.setAttribute("aria-expanded", String(filter.open));
  }
  toggle.onclick = () => { filter.open = !filter.open; showFilters(); };
  showFilters();
  const feedback = container.querySelector<HTMLElement>(".inline-feedback")!;
  function inlineError(text: string) {
    feedback.hidden = !text;
    feedback.querySelector("span")!.textContent = text;
  }
  const dialog = container.querySelector("dialog")!;
  const form = dialog.querySelector("form")!;
  const label = form.querySelector("input")!;
  const value = form.querySelector("textarea")!;
  const error = form.querySelector<HTMLElement>('[role="alert"]')!;
  const remove = form.querySelector<HTMLButtonElement>(".danger-text")!;
  keepDialogFocus(dialog);
  let selected: PersonalDetail | undefined;
  let saving = false;
  function open(row?: PersonalDetail) {
    selected = row;
    dialog.querySelector("h2")!.textContent = row ? "Edit attribute" : "Add attribute";
    label.value = row?.label ?? "";
    value.value = row?.value ?? "";
    remove.hidden = !row;
    error.hidden = true;
    clearFieldErrors(form);
    dialog.showModal();
  }
  add.onclick = () => open();
  add.disabled = details.length >= 50;
  if (add.disabled) add.title = "You can save up to 50 attributes.";
  form.oninput = () => { clearFieldErrors(form); onDirty(true); };
  dialog.oncancel = event => { if (saving) event.preventDefault(); };
  dialog.onclose = () => onDirty(false);
  form.querySelector<HTMLButtonElement>(".cancel")!.onclick = () => dialog.close();

  async function persist(next: PersonalDetail[], focusNext = false) {
    if (saving) return;
    saving = true;
    error.hidden = true;
    const controls = form.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLTextAreaElement>("input, textarea, button");
    controls.forEach(control => { control.disabled = true; });
    try {
      await api(`/profiles/${encodeURIComponent(identity_id)}/identity`, "PATCH", { details: next }, snapshot.identity_revision);
      const scrollTop = layout.querySelector(".ag-body-viewport")?.scrollTop;
      filter.focusNext = focusNext && next.length < 50;
      await onSaved();
      if (scrollTop) requestAnimationFrame(() => {
        const viewport = container.querySelector(".attribute-grid .ag-body-viewport");
        if (viewport) viewport.scrollTop = scrollTop;
      });
    } catch (e) {
      filter.focusNext = false;
      error.textContent = e instanceof ApiError && e.status === 412
        ? "This profile changed elsewhere. Copy your changes and reload the profile before trying again."
        : (e as Error).message;
      error.hidden = false;
      if (!dialog.open) inlineError(error.textContent);
    } finally {
      saving = false;
      controls.forEach(control => { control.disabled = false; });
    }
  }
  form.onsubmit = event => {
    event.preventDefault();
    if (!validateForm(form)) return;
    const entry = { label: label.value.trim(), value: value.value.trim() };
    const key = (s: string) => s.trim().normalize("NFKC").toLocaleLowerCase();
    if (details.some(row => row !== selected && key(row.label) === key(entry.label))) {
      showFieldErrors(form, { label: "This label is already in use." });
      return;
    }
    void persist(selected ? details.map(row => row === selected ? entry : row) : [...details, entry]);
  };
  remove.onclick = async () => {
    if (selected && await confirmAction({ title: "Delete attribute?", message: selected.label, confirmLabel: "Delete", danger: true }))
      await persist(details.filter(row => row !== selected));
  };

  const blank = { label: "", value: "" };
  let advance = false;
  let pending: PersonalDetail | undefined;
  const key = (s: string) => s.trim().normalize("NFKC").toLowerCase();
  const matches = (row: PersonalDetail) => fields.every(f => !filter[f].excluded.has(row[f]) && key(row[f]).includes(key(filter[f].query)));
  const grid = createGrid<PersonalDetail>(container.querySelector<HTMLElement>(".attribute-grid")!, {
    theme: identityGridTheme, rowHeight: 42, rowData: structuredClone(details), animateRows: false,
    pinnedBottomRowData: details.length < 50 ? [blank] : [], singleClickEdit: true, stopEditingWhenCellsLoseFocus: true,
    isExternalFilterPresent: () => active() > 0,
    doesExternalFilterPass: node => !!node.data && matches(node.data),
    defaultColDef: {
      editable: e => !saving && (!pending || pending === e.data) && (!e.node.rowPinned || details.length < 50),
      wrapText: true, autoHeight: true, suppressHeaderMenuButton: true,
      cellClassRules: { "attribute-empty": e => !!e.node.rowPinned && !e.value },
      suppressKeyboardEvent: ({ node, column, event, editing, api }) => {
        if (!node.rowPinned || !editing || event.isComposing || event.shiftKey || event.ctrlKey || event.metaKey
          || (event.key !== "Enter" && event.key !== "Tab")) return false;
        event.preventDefault();
        const fromLabel = column.getColId() === "label";
        advance = true;
        api.stopEditing();
        if (!blank.label?.trim() || !blank.value?.trim()) {
          const colKey = fromLabel && blank.label?.trim() ? "value" : "label";
          api.setFocusedCell(0, colKey, "bottom");
          api.startEditingCell({ rowIndex: 0, rowPinned: "bottom", colKey });
        }
        return true;
      },
    },
    columnDefs: [
      { field: "label", flex: 1, minWidth: 112, maxWidth: 330, cellEditorParams: { maxLength: 120 },
        cellRenderer: ({ data, node }: ICellRendererParams<PersonalDetail>) => {
          const span = document.createElement("span");
          span.textContent = data!.label;
          if (!node.rowPinned) {
            const button = document.createElement("button");
            button.className = "text-button";
            button.innerHTML = editIcon;
            button.setAttribute("aria-label", "Edit " + data!.label);
            button.onmousedown = e => e.stopPropagation();
            button.onclick = e => {
              e.stopPropagation();
              if (!pending && !saving) open(details[node.sourceRowIndex]);
            };
            span.prepend(button);
          }
          return span;
        } },
      { field: "value", flex: 2, minWidth: 132, cellEditorParams: { maxLength: 4000 } },
    ],
    onFirstDataRendered: ({ api }) => {
      if (!filter.focusNext) return;
      filter.focusNext = false;
      if (document.activeElement === document.body) api.setFocusedCell(0, "label", "bottom");
    },
    onCellEditingStarted: e => {
      onDirty(true);
      if (!e.node.rowPinned) return;
      const field = e.column.getColId();
      const input = layout.querySelector<HTMLInputElement>(`.ag-row-pinned [col-id="${field}"] input`);
      if (input) input.placeholder = "Add " + field;
    },
    onCellEditingStopped: e => {
      if (!e.data || saving) return;
      const focusNext = advance;
      advance = false;
      const index = e.node.sourceRowIndex;
      const entry = { label: e.data.label?.trim() ?? "", value: e.data.value?.trim() ?? "" };
      const prior = e.node.rowPinned ? { label: "", value: "" } : details[index];
      if (entry.label === prior.label && entry.value === prior.value) {
        pending = undefined; onDirty(false); inlineError(""); add.disabled = details.length >= 50; return;
      }
      pending = e.data; add.disabled = true;
      if (!entry.label || !entry.value) {
        if (e.node.rowPinned) return inlineError("");
        return inlineError("Enter both a label and a value.");
      }
      if (details.some((d, i) => (e.node.rowPinned || i !== index) && key(d.label) === key(entry.label)))
        return inlineError("This label is already in use.");
      inlineError("");
      void persist(e.node.rowPinned ? [...details, entry] : details.map((d, i) => i === index ? entry : d), focusNext);
    },
    overlayNoRowsTemplate: "<span>No attributes yet</span>",
  });
  const discard = feedback.querySelector("button")!;
  layout.addEventListener("keydown", event => {
    if (event.key === "Escape" && !saving && (event.target as Element).closest(".ag-row-pinned")) {
      event.preventDefault();
      event.stopPropagation();
      discard.click();
      grid.setFocusedCell(0, "label", "bottom");
    }
  }, true);
  discard.onclick = () => {
    grid.stopEditing(true);
    advance = false;
    pending = undefined;
    blank.label = blank.value = "";
    grid.setGridOption("rowData", structuredClone(details));
    grid.setGridOption("pinnedBottomRowData", details.length < 50 ? [blank] : []);
    grid.refreshCells({ force: true });
    add.disabled = details.length >= 50;
    onDirty(false); inlineError("");
  };
  function updateFilters() {
    const count = active();
    clear.disabled = badge.hidden = !count;
    badge.textContent = String(count);
    grid.onFilterChanged();
  }
  const sections = fields.map(field => {
    const state = filter[field];
    const name = field === "label" ? "Label" : "Value";
    const values = [...new Set(details.map(row => row[field]))].sort((a, b) => a.localeCompare(b));
    for (const value of state.excluded) if (!values.includes(value)) state.excluded.delete(value);
    const section = document.createElement("details");
    section.open = state.expanded;
    section.ontoggle = () => { state.expanded = section.open; };
    section.innerHTML = `<summary>${name}</summary><div><input type="search" aria-label="Filter ${field}s" placeholder="Filter ${field}s" /></div>`;
    const body = section.querySelector("div")!;
    const input = body.querySelector("input")!;
    input.value = state.query;
    const choices = ["Select all", ...values].map((value, i) => {
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.onchange = () => {
        for (const item of i ? [value] : values) {
          if (box.checked) state.excluded.delete(item);
          else state.excluded.add(item);
        }
        sync();
        updateFilters();
      };
      label.append(box, document.createTextNode(value));
      body.append(label);
      return box;
    });
    function sync() {
      choices[0].disabled = !values.length;
      choices[0].checked = !!values.length && !state.excluded.size;
      choices[0].indeterminate = state.excluded.size > 0 && state.excluded.size < values.length;
      values.forEach((value, i) => {
        choices[i + 1].checked = !state.excluded.has(value);
        choices[i + 1].parentElement!.hidden = !key(value).includes(key(state.query));
      });
    }
    input.oninput = () => { state.query = input.value; sync(); updateFilters(); };
    sync();
    side.append(section);
    return { section, field, reset() { input.value = state.query = ""; state.excluded.clear(); sync(); } };
  });
  search.oninput = () => {
    for (const { section, field } of sections) section.hidden = !field.includes(key(search.value));
  };
  clear.onclick = () => {
    search.value = "";
    for (const { section, reset } of sections) { section.hidden = false; reset(); }
    updateFilters();
    search.focus();
  };
  updateFilters();
  return () => { observer.disconnect(); grid.destroy(); dialog.close(); toggle.remove(); };
}
