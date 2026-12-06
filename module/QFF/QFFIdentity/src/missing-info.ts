import { AllCommunityModule, ModuleRegistry, createGrid, themeQuartz, type GridApi } from "ag-grid-community";
import { api } from "./api.ts";
import type { MissingInfoRow } from "../../IdentityRepository/src/missing-info.ts";

ModuleRegistry.registerModules([AllCommunityModule]);
type Page = { rows: MissingInfoRow[]; total: number; offset: number; limit: number; preparation: { pending: number; failed: number; processing: number } };
const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const date = (value: string | null) => value ? new Date(value).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" }) : "—";

export function renderMissingInfo(container: HTMLElement, id: string, openBuddy: (questionId?: string) => void): () => void {
  let grid: GridApi<MissingInfoRow> | undefined, disposed = false, generation = 0, searchTimer: ReturnType<typeof setTimeout> | undefined;
  let status = "open", search = "", selected: MissingInfoRow | undefined, pending = 0;
  let activePanel: "details" | "filters" | undefined;
  const path = `/profiles/${encodeURIComponent(id)}/missing-info/questions`;
  container.innerHTML = `<section class="missing-info" aria-label="Missing Info">
    <div class="missing-toolbar"><button data-missing="refresh" class="text-button">Refresh</button><button class="primary" data-missing="talk">Discuss with Buddy</button><span class="missing-preparation" role="status" hidden></span></div>
    <p class="missing-error" role="alert" hidden></p>
    <div class="missing-grid-layout">
      <div class="missing-grid" aria-label="Questions to discuss with Buddy"></div>
      <aside class="missing-filter-panel" id="missing-filters" aria-label="Question details and filters" hidden>
        <section class="missing-question-detail" aria-label="Question details" hidden></section>
        <div class="missing-filters">
        <details open><summary>Question</summary><div class="missing-filter-body"><label>Search questions<input type="search" maxlength="200" placeholder="Search questions…" /></label></div></details>
        <details open><summary>Status</summary><div class="missing-filter-body">
          <label><input type="radio" name="missing-status" value="open" checked />Unanswered</label>
          <label><input type="radio" name="missing-status" value="resolved" />Answered</label>
          <label><input type="radio" name="missing-status" value="all" />All</label>
        </div></details>
        <button class="text-button" data-missing="clear">Clear filters</button>
        </div>
      </aside>
      <div class="missing-panel-tabs" role="group" aria-label="Question panel">
        <button class="missing-filter-toggle" data-panel="details" aria-expanded="false" aria-controls="missing-filters">Details</button>
        <button class="missing-filter-toggle" data-panel="filters" aria-expanded="false" aria-controls="missing-filters">Filters</button>
      </div>
    </div>
  </section>`;
  const layout = container.querySelector<HTMLElement>(".missing-grid-layout")!;
  const panel = container.querySelector<HTMLElement>(".missing-filter-panel")!;
  const detail = container.querySelector<HTMLElement>(".missing-question-detail")!;
  const filters = container.querySelector<HTMLElement>(".missing-filters")!;
  const preparation = container.querySelector<HTMLElement>(".missing-preparation")!;
  function showPanel(which?: "details" | "filters") {
    activePanel = which; panel.hidden = !which;
    detail.hidden = which !== "details"; filters.hidden = which !== "filters";
    layout.classList.toggle("is-filter-open", !!which);
    container.querySelectorAll<HTMLButtonElement>("[data-panel]").forEach(button => button.setAttribute("aria-expanded", String(button.dataset.panel === which)));
  }
  function showDetails() {
    detail.innerHTML = selected ? `<h2>Question details</h2><p class="missing-detail-question">${escape(selected.question)}</p><dl>
      <dt>Priority</dt><dd>${selected.priority}</dd><dt>Request count</dt><dd>${selected.request_count}</dd>
      <dt>Status</dt><dd>${selected.status === "resolved" ? "Answered" : "Unanswered"}</dd>
      <dt>Last requested</dt><dd>${escape(date(selected.last_requested))}</dd><dt>Last answered</dt><dd>${escape(date(selected.last_answered))}</dd></dl>`
      : '<h2>Question details</h2><p>Select a question to see its details.</p>';
  }
  showDetails();
  container.querySelectorAll<HTMLButtonElement>("[data-panel]").forEach(button => button.onclick = () => {
    const which = button.dataset.panel as "details" | "filters"; showPanel(activePanel === which ? undefined : which);
  });
  const alert = container.querySelector<HTMLElement>(".missing-error")!;
  const searchInput = container.querySelector<HTMLInputElement>('input[type="search"]')!;
  const talk = container.querySelector<HTMLButtonElement>('[data-missing="talk"]')!;
  const reset = () => { generation++; selected = undefined; grid?.deselectAll(); showDetails(); grid?.paginationGoToFirstPage(); grid?.purgeInfiniteCache(); };
  panel.onkeydown = event => { if (event.key === "Escape") { const previous = activePanel; showPanel(); container.querySelector<HTMLButtonElement>(`[data-panel="${previous}"]`)?.focus(); } };
  container.querySelector<HTMLButtonElement>('[data-missing="refresh"]')!.onclick = reset;
  container.querySelector<HTMLButtonElement>('[data-missing="clear"]')!.onclick = () => {
    clearTimeout(searchTimer); search = ""; searchInput.value = ""; status = "open";
    container.querySelector<HTMLInputElement>('input[value="open"]')!.checked = true; reset();
  };
  searchInput.oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { search = searchInput.value.trim(); reset(); }, 250); };
  container.querySelectorAll<HTMLInputElement>('input[name="missing-status"]').forEach(input => input.onchange = () => { status = input.value; reset(); });
  talk.onclick = async () => {
    const chosen = selected?.id;
    talk.disabled = true;
    try {
      if (!chosen && pending) {
        talk.textContent = "Preparing a question…";
        const result = await api<{ status: string }>(`/profiles/${encodeURIComponent(id)}/missing-info/prepare`, "POST", {}, undefined, 130000);
        if (disposed) return;
        if (result.status !== "ready") throw new Error(result.status === "processing" ? "Buddy is still preparing a question. Refresh shortly." : "Buddy couldn't prepare a question. Your requests are saved; try Discuss with Buddy again.");
      }
      if (!disposed) openBuddy(chosen);
    } catch (error) { if (!disposed) { alert.textContent = (error as Error).message; alert.hidden = false; } }
    finally { if (!disposed) { talk.disabled = false; talk.textContent = "Discuss with Buddy"; } }
  };
  grid = createGrid<MissingInfoRow>(container.querySelector<HTMLElement>(".missing-grid")!, {
    theme: themeQuartz.withParams({ accentColor: "#116e63", fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif", fontSize: 13, spacing: 6, borderColor: "#dbe4e1" }),
    defaultColDef: { sortable: true, resizable: true, suppressHeaderMenuButton: true },
    columnDefs: [
      { field: "question", headerName: "Question", flex: 1, minWidth: 260, wrapText: true, tooltipField: "question" },
      { field: "priority", headerName: "Priority", width: 100, sort: "desc" },
      { field: "request_count", headerName: "Request Count", headerTooltip: "Number of distinct source requests addressed by this question", width: 130 },
      { field: "status", headerName: "Status", width: 125, valueFormatter: p => p.value === "resolved" ? "Answered" : "Unanswered" },
      { field: "last_requested", headerName: "Last Requested", width: 185, valueFormatter: p => date(p.value) },
      { field: "last_answered", headerName: "Last Answered", headerTooltip: "When saved information last confirmed an answer", width: 185, valueFormatter: p => date(p.value) },
    ],
    rowModelType: "infinite", cacheBlockSize: 50, maxBlocksInCache: 2, maxConcurrentDatasourceRequests: 1,
    pagination: true, paginationPageSize: 50, paginationPageSizeSelector: false,
    rowHeight: 76, animateRows: false, enableBrowserTooltips: true,
    rowSelection: { mode: "singleRow", checkboxes: false, enableClickSelection: true },
    getRowId: p => p.data.id,
    onSelectionChanged: event => { selected = event.api.getSelectedRows()[0]; showDetails(); if (selected) showPanel("details"); },
    onPaginationChanged: event => { if (event.newPage) { selected = undefined; event.api.deselectAll(); showDetails(); } },
    onRowDoubleClicked: event => { if (event.data) openBuddy(event.data.id); },
    datasource: { async getRows(params) {
      const current = generation;
      const sort = params.sortModel[0];
      const query = new URLSearchParams({ offset: String(params.startRow), limit: "50", status, search,
        sort: sort?.colId ?? "priority", direction: sort?.sort ?? "desc" });
      try {
        const result = await api<Page>(`${path}?${query}`);
        if (disposed) return;
        if (current !== generation) { params.failCallback(); return; }
        alert.hidden = true; alert.textContent = "";
        pending = result.preparation.pending;
        preparation.hidden = !pending;
        preparation.textContent = !pending ? "" : result.preparation.failed
          ? `${pending} question${pending === 1 ? "" : "s"} still need Buddy's review. Discuss with Buddy to retry.`
          : `${pending} question${pending === 1 ? "" : "s"} still need Buddy's review.`;
        params.successCallback(result.rows, result.total);
        if (!result.total) grid?.showNoRowsOverlay(); else grid?.hideOverlay();
      } catch (error) {
        if (disposed) return;
        if (current !== generation) { params.failCallback(); return; }
        alert.textContent = `${(error as Error).message} Use Refresh to retry.`; alert.hidden = false; params.failCallback();
      }
    } },
    overlayNoRowsTemplate: '<span>No questions to show.</span>',
  });
  return () => { disposed = true; clearTimeout(searchTimer); grid?.destroy(); };
}
