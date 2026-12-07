import type { MissingInfoRow } from "./missing-info.mjs";

declare const agGrid: { createGrid(element: HTMLElement, options: Record<string, unknown>): any };

export function missingInfoText(row: Pick<MissingInfoRow, "question" | "missingInformation" | "reason">) {
  const info = row.missingInformation?.trim() || row.question;
  const reason = row.reason?.trim();
  const sentence = (text: string) => /[.!?]$/.test(text) ? text : `${text}.`;
  const firstPerson = (text: string) => /^I(?:\b|['’])/i.test(text);
  const description = firstPerson(info) ? sentence(info) : `I need to clarify “${info}”.`;
  if (!reason || reason === "Not recorded for this request.") return `${description} I don't have a recorded reason for this request.`;
  return `${description} ${firstPerson(reason) ? sentence(reason) : `My recorded reason: ${sentence(reason)}`}`;
}

export function createMissingInfoView(inspect: (detail: any) => void) {
  const panel = document.querySelector<HTMLElement>("#missing-info-panel")!;
  const grid = document.querySelector<HTMLElement>("#missing-info-grid")!;
  const notice = document.querySelector<HTMLElement>("#missing-info-status")!;
  let api, run = "", agent = "", active = false, version = 0, loadedAt = 0, pending = false;
  let rows: MissingInfoRow[] = [], errors: Array<{ identityId: string; displayName: string; message: string }> = [];
  let selected = "", failure = "", signature = "";
  const date = (value: string) => new Date(value).toLocaleString();
  const details = (row?: MissingInfoRow) => inspect(row ? {
    title: "Missing Info details", actorLabel: `${row.displayName} (${row.identityId})`, kindLabel: row.status,
    time: date(row.addedAt), questionId: row.questionId,
    text: `Profile\n${row.displayName} (${row.identityId})\n\nMissing info\n${missingInfoText(row)}\n\nOriginal question\n${row.question}\n\nBuddy question\n${row.buddyQuestion || "Not prepared yet"}\n\nBuddy preparation\n${row.preparation}\n\nAdded\n${date(row.addedAt)}`,
  } : { title: "Missing Info details", kindLabel: "Saved question", text: "Select a row to see the missing information, reason, original question and Buddy wording." });
  function render() {
    panel.hidden = !active;
    if (!active) return;
    const visible = rows.filter(row => !agent || row.identityId === agent);
    const issues = errors.filter(error => !agent || error.identityId === agent);
    notice.textContent = failure || (issues.length ? `${issues.map(e => `${e.displayName} (${e.identityId}): ${e.message}`).join(" ")} Retrying automatically.` : pending && !loadedAt ? "Loading saved questions…" : "");
    notice.hidden = !notice.textContent;
    notice.setAttribute("role", failure || issues.length ? "alert" : "status");
    if (!api) {
      api = agGrid.createGrid(grid, {
        columnDefs: [
          { field: "displayName", headerName: "Profile", width: 180, valueGetter: ({ data }) => `${data.displayName} (${data.identityId})`, wrapText: true, autoHeight: true },
          { field: "missingInformation", headerName: "Missing info", flex: 1, minWidth: 280, wrapText: true, autoHeight: true, valueGetter: ({ data }) => missingInfoText(data) },
          { field: "addedAt", headerName: "Added", width: 185, sort: "desc", valueFormatter: ({ value }) => date(value) },
          { field: "status", headerName: "Status", width: 110 },
          { field: "preparation", headerName: "Buddy", width: 120 },
        ],
        defaultColDef: { sortable: true, filter: true, resizable: true },
        rowData: [], getRowId: ({ data }) => data.id, animateRows: false,
        pagination: true, paginationPageSize: 50, paginationPageSizeSelector: false,
        rowSelection: { mode: "singleRow", checkboxes: false, enableClickSelection: true },
        overlayNoRowsTemplate: '<span>No saved questions to show.</span>',
        onRowClicked: ({ data }) => { selected = data.id; details(data); },
        onCellKeyDown: ({ event, data }) => { if (event.key === "Enter") { selected = data.id; details(data); } },
      });
    }
    api.setGridOption("loading", pending && !loadedAt);
    const nextSignature = JSON.stringify(visible);
    if (signature !== nextSignature) { signature = nextSignature; api.setGridOption("rowData", visible); }
    details(visible.find(row => row.id === selected));
  }
  async function refresh() {
    if (!active || pending || Date.now() - loadedAt < 5_000) return;
    const current = version;
    pending = true; render();
    try {
      const response = await fetch(`/api/missing-info?run=${encodeURIComponent(run)}`, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load Missing Info.");
      if (current !== version) return;
      rows = data.rows; errors = data.errors; failure = "";
    } catch (error) {
      if (current !== version) return;
      failure = `${error instanceof Error ? error.message : "Could not load Missing Info."}${rows.length ? " Showing previously loaded questions." : ""} Retrying automatically.`;
    } finally {
      if (current === version) { pending = false; loadedAt = Date.now(); render(); }
    }
  }
  return {
    render(next: { active: boolean; run: string; agent: string }) {
      if (run !== next.run) { version++; run = next.run; rows = []; errors = []; failure = ""; selected = ""; loadedAt = 0; pending = false; }
      active = next.active; agent = next.agent; render();
      if (active) void refresh();
    },
    refresh,
  };
}
