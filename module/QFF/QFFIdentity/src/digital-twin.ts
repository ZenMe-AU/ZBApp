import { readTwinStream, progressLabel } from "./digital-twin-stream.ts";
/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import type { TwinAnswer, TwinMessage, TwinView, TwinProgress } from "../../IDT/func/src/contracts.ts";
import { keepDialogFocus } from "./dialogs.ts";
import { icon } from "./icons.ts";
import { historyKey, newExploration, parseHistory, type Turn, type Exploration, type ChatHistory } from "./digital-twin-history.ts";

const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const explorations = new Map<string, ChatHistory>();
const unreadableHistories = new Set<string>();
export function clearTwinProfile(id: string) {
  explorations.delete(id);
  unreadableHistories.delete(id);
  try { localStorage.removeItem(historyKey(id)); } catch { /* Browser storage may be disabled. */ }
}

export function renderDigitalTwin(root: HTMLElement, id: string) {
  let storageError = "";
  let history = explorations.get(id);
  if (!history) {
    try { const saved = localStorage.getItem(historyKey(id)); if (saved) history = parseHistory(saved, id); }
    catch { unreadableHistories.add(id); }
  }
  if (unreadableHistories.has(id)) storageError = "Saved chats could not be loaded. New chats are kept only until you reload; existing browser data has not been overwritten.";
  if (!history) { const chat = newExploration(); history = { chats: [chat], selected: chat.chatId }; }
  explorations.set(id, history);
  const chatHistory = history;
  let state = chatHistory.chats.find(chat => chat.chatId === chatHistory.selected)!;
  function persist() {
    if (unreadableHistories.has(id) || explorations.get(id) !== chatHistory) return;
    try { localStorage.setItem(historyKey(id), JSON.stringify({ version: 1, identity_id: id, history: chatHistory })); storageError = ""; }
    catch { storageError = "Chats could not be saved in this browser. Keep this page open to retain your latest messages."; }
    if (!disposed) root.querySelector<HTMLElement>("[data-twin-storage]")?.replaceChildren(storageError);
  }
  const actions = document.querySelector<HTMLElement>("#page-actions")!;
  actions.innerHTML = `<button type="button" class="icon-button twin-history-button" data-twin-history aria-label="Chat history" aria-haspopup="dialog" aria-controls="twin-history" aria-expanded="false" title="Chat history"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M13 9h4M13 13h4"/></svg></button><button type="button" class="icon-button twin-settings-button" data-twin-settings aria-label="Digital twin settings" aria-haspopup="dialog" title="Digital twin settings"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9m4 0h3M4 17h3m4 0h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg></button><button type="button" class="buddy-new" data-twin-new aria-label="New chat" title="New chat"><span aria-hidden="true">+</span><span class="buddy-new-label">New chat</span></button>`;
  if (import.meta.env.DEV) {
    const prompt = document.createElement("button");
    prompt.type = "button";
    prompt.textContent = "View Prompt";
    prompt.setAttribute("aria-haspopup", "dialog");
    prompt.onclick = () => void import("./prompt-editor.ts").then(m => m.openTwinPrompt());
    const code = document.createElement("button");
    code.type = "button";
    code.textContent = "View test code";
    code.setAttribute("aria-haspopup", "dialog");
    code.onclick = () => void import("./digital-twin-code.ts").then(m => m.openTwinCode());
    actions.prepend(prompt, code);
  }
  const historyButton = actions.querySelector<HTMLButtonElement>("[data-twin-history]")!;
  const newButton = actions.querySelector<HTMLButtonElement>("[data-twin-new]")!;
  const settingsButton = actions.querySelector<HTMLButtonElement>("[data-twin-settings]")!;
  const controller = new AbortController();
  let disposed = false, busy = false, view: TwinView | undefined, loadError = "", loading = false;
  const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const progress = new WeakMap<Turn, TwinProgress[]>();
  const endpoint = `/idt-api/v1/twin/${encodeURIComponent(id)}`;
  async function request<T extends TwinView>(path: string, body?: unknown, onProgress?: (event: TwinProgress) => void): Promise<T> {
    let response: Response;
    try {
      response = await fetch(path, { method: body ? "POST" : "GET", cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(260000)]),
        headers: { "Content-Type": "application/json", ...(onProgress ? { Accept: "application/x-ndjson" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    } catch { throw new Error("Cannot connect to IDT. Check that the digital twin service is running, then retry."); }
    const data = response.ok && response.headers.get("content-type")?.includes("application/x-ndjson")
      ? await readTwinStream(response, onProgress ?? (() => {})) as T
      : await response.json().catch(() => null);
    if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "The IDT request failed. Please retry.");
    if (data?.identity_id !== id || typeof data?.display_name !== "string") throw new Error("IDT returned a different or invalid identity. Please reload this view.");
    return data as T;
  }
  root.innerHTML = `<section class="twin-workspace" aria-label="Digital twin exploration">
    <p class="twin-storage-notice" data-twin-storage role="status">${escape(storageError)}</p>
    <div class="twin-conversation">
      <div class="twin-messages" role="region" aria-label="Digital twin conversation" tabindex="0"><div class="twin-thread"></div></div>
      <div class="buddy-composer-shell"><form class="twin-composer buddy-compose"><label><span class="sr-only">Explore a scenario</span>
        <textarea id="twin-message" maxlength="6000" rows="1" placeholder="Message your digital twin…" required></textarea></label><button class="primary buddy-send" type="submit">${icon("send")}<span class="sr-only">Send</span></button>
      </form></div>
    </div><span class="sr-only" data-twin-live role="status" aria-live="polite"></span>
    <dialog id="twin-history" class="twin-history" aria-labelledby="twin-history-title">
      <div class="dialog-header"><h2 id="twin-history-title">Your chats</h2><button type="button" class="icon-button" data-twin-history-close aria-label="Close chat history">×</button></div>
      <button type="button" class="twin-history-new" data-twin-new><span aria-hidden="true">+</span> New chat</button>
      <p class="twin-history-note">Saved in this browser · ${escape(id)}</p>
      <div class="twin-history-list" aria-label="Previous digital twin chats"></div>
    </dialog>
    <dialog class="twin-settings" aria-labelledby="twin-settings-title">
      <div class="dialog-header"><h2 id="twin-settings-title">Digital twin settings</h2><button type="button" class="icon-button" data-twin-close aria-label="Close digital twin settings">×</button></div>
      <label class="twin-scope"><input type="checkbox" data-twin-profile>Use profile details</label>
      <p>Include your profile details alongside saved preferences and external observations. Changing this starts a new exploration.</p>
      <p data-twin-coverage></p>
      <p>Chats are saved in this browser for the selected profile. Replies are simulations; no offers are sent or accepted.</p>
      <div class="dialog-actions"><button type="button" data-twin-close>Cancel</button><button type="button" class="primary" data-twin-apply>Apply</button></div>
    </dialog>
  </section>`;
  const composer = $<HTMLTextAreaElement>("#twin-message");
  const historyPanel = $<HTMLDialogElement>("#twin-history");
  keepDialogFocus(historyPanel);
  historyPanel.addEventListener("close", () => {
    historyButton.setAttribute("aria-expanded", "false");
    if (!disposed) historyButton.focus({ preventScroll: true });
  });
  historyPanel.addEventListener("click", event => {
    if (event.target !== historyPanel) return;
    const bounds = historyPanel.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) historyPanel.close();
  });
  const settings = $<HTMLDialogElement>(".twin-settings");
  keepDialogFocus(settings);
  settings.addEventListener("close", () => { if (!disposed) settingsButton.focus({ preventScroll: true }); });
  settings.addEventListener("click", event => { if (event.target === settings) {
    const bounds = settings.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) settings.close();
  } });
  composer.value = state.draft;
  function activity(turn: Turn) {
    const events = progress.get(turn) ?? [];
    if (!events.length) return "";
    return `<details class="twin-evidence twin-activity"><summary>Activity details</summary><ul>${events.map(event => `<li>${escape(progressLabel(event))}${event.stage === "tool" ? ` <code>${escape(event.tool)}</code> · ${escape(event.status)}` : ""}</li>`).join("")}</ul></details>`;
  }
  function thinking(turn: Turn) {
    const event = progress.get(turn)?.at(-1);
    return `<p class="twin-thinking buddy-thinking"><span class="buddy-typing" aria-hidden="true"><i></i><i></i><i></i></span><span>${escape(event ? progressLabel(event) : "Preparing a response…")}</span></p>`;
  }
  function draw(follow = false) {
    if (disposed) return;
    const messages = $(".twin-messages"), top = messages.scrollTop;
    const status = loading ? "Loading the latest digital twin…" : loadError || view?.reason || "";
    $(".twin-thread").innerHTML = `${status ? `<div class="twin-notice" ${loadError ? 'role="alert"' : ""}><p>${escape(status)}</p>${loadError || (view && !view.available) ? '<button type="button" data-twin-refresh>Retry connection</button>' : ""}</div>` : ""}
      ${!state.turns.length ? `<div class="twin-empty"><h2>${view ? `${escape(view.display_name)}’s digital twin` : "Explore your digital twin"}</h2><p>What would you like to explore?</p></div>` : ""}
      ${state.turns.map((turn, index) => `<article class="twin-turn"><div class="twin-question"><p>${escape(turn.question)}</p></div>
        ${turn.result ? `<div class="twin-answer"><strong>Digital twin · ${escape(turn.result.display_name)}</strong><span class="twin-result-label">${({ grounded: "Based on saved evidence", uncertain: "Uncertain / conditional", general: "General guidance", private: "Private information" })[turn.result.status]}</span>
          <p>${escape(turn.result.reply)}</p>${turn.result.unknowns.length ? `<div class="twin-unknowns"><strong>Still needed</strong><ul>${turn.result.unknowns.map(item => `<li>${escape(item)}</li>`).join("")}</ul></div>` : ""}
          ${turn.result.persistence?.status === "failed" ? `<p class="twin-notice" role="status">${escape(turn.result.persistence.message)}${index === state.turns.length - 1 ? ' <button type="button" class="text-button" data-twin-retry-learning>Retry saving follow-up</button>' : ""}</p>` : ""}
          ${turn.result.evidence.length ? `<details class="twin-evidence"><summary>Sources used (${turn.result.evidence.length})</summary>${turn.result.evidence.map(source => `<div><strong>${source.kind === "observation" ? `External observation · ${escape(source.source_identity_id)} · ${escape(source.created_at)}` : source.kind === "preference" ? "Saved preference" : "Saved profile information"}</strong><blockquote>${escape(source.quote)}</blockquote>${source.kind === "observation" ? "<p>Reported by an external source; not a confirmed identity fact.</p>" : ""}</div>`).join("")}<p>Source snapshot: ${escape(new Date(turn.result.computed_at).toLocaleString())}</p></details>` : ""}</div>`
          : turn.error ? `<div class="twin-notice" role="alert"><p>${escape(turn.error)}</p>${index === state.turns.length - 1 ? '<button type="button" data-twin-retry>Try digital twin again</button>' : ""}</div>` : thinking(turn)}${activity(turn)}</article>`).join("")}`;
    $(".twin-history-list").innerHTML = [...chatHistory.chats].reverse().map(chat => {
      const title = chat.turns[0]?.question || chat.draft || "New chat";
      return `<button type="button" class="twin-history-item" data-twin-chat="${escape(chat.chatId)}" aria-current="${chat === state ? "true" : "false"}" title="${escape(title)}"><span>${escape(title)}</span><time datetime="${escape(chat.createdAt)}">${escape(new Date(chat.createdAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }))}</time></button>`;
    }).join("");
    root.querySelectorAll<HTMLButtonElement>("button").forEach(button => { button.disabled = busy; });
    newButton.disabled = busy || loading;
    historyButton.disabled = busy || loading;
    settingsButton.disabled = busy || loading;
    $("[data-twin-coverage]").textContent = view ? `${view.coverage.preference} saved preferences · ${view.coverage.observation} external observations` : "";
    $<HTMLButtonElement>('button[type="submit"]').disabled = busy || loading || !view?.available || !!loadError;
    $<HTMLInputElement>("[data-twin-profile]").disabled = busy || loading;
    messages.scrollTop = follow ? messages.scrollHeight : top;
  }
  function selectChat(chat: Exploration) {
    state.draft = composer.value;
    state = chat; chatHistory.selected = chat.chatId;
    composer.value = state.draft;
    persist();
    historyPanel.close();
    draw(true); void refresh();
  }
  function startChat(includeProfile = state.includeProfile) {
    const empty = chatHistory.chats.find(chat => !chat.turns.length && !chat.draft.trim() && chat.includeProfile === includeProfile);
    const chat = empty ?? newExploration(includeProfile);
    if (!empty) chatHistory.chats.push(chat);
    selectChat(chat);
  }
  async function refresh() {
    if (loading || busy) return;
    loading = true; loadError = ""; draw();
    try { view = await request(`${endpoint}${state.includeProfile ? "?include_profile=1" : ""}`); }
    catch (error) { loadError = (error as Error).message; }
    finally { loading = false; draw(); }
  }
  async function send(turn?: Turn) {
    if (busy || loading || !view?.available || loadError) return;
    if (!turn) {
      const question = composer.value.trim();
      if (!question) { composer.focus(); return; }
      turn = { question, requestId: crypto.randomUUID() }; state.turns.push(turn); state.draft = ""; composer.value = "";
    }
    const target = turn;
    const requestId = target.requestId ??= crypto.randomUUID();
    const history: TwinMessage[] = state.turns.slice(0, state.turns.indexOf(target)).filter(t => t.result).flatMap(t => [
      { role: "user" as const, content: t.question }, { role: "assistant" as const, content: t.result!.reply },
    ]);
    delete target.error; progress.set(target, []); busy = true; persist(); draw(true);
    $("[data-twin-live]").textContent = "Digital twin is responding.";
    try {
      const result = await request<TwinAnswer>(`${endpoint}/query`, { message: target.question, history, include_profile: state.includeProfile, request_id: requestId }, event => {
        if (disposed) return;
        progress.get(target)!.push(event);
        const detailsOpen = !!root.querySelector(".twin-turn:last-child .twin-activity[open]");
        const messages = $(".twin-messages"), follow = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 100;
        draw(follow);
        if (detailsOpen) root.querySelector(".twin-turn:last-child .twin-activity")?.setAttribute("open", "");
        $("[data-twin-live]").textContent = progressLabel(event);
      });
      if (!disposed) { target.result = result; view = result; }
    } catch (error) { target.error = (error as Error).message; }
    finally {
      busy = false;
      persist();
      if (disposed) { if (!target.result) target.error = "Exploration interrupted. Retry to get a response."; return; }
      const messages = $(".twin-messages"), nearBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 100;
      draw(nearBottom);
      $("[data-twin-live]").textContent = target.result ? "Digital twin response received." : "Digital twin request failed.";
    }
  }
  composer.addEventListener("input", () => { state.draft = composer.value; persist(); });
  composer.addEventListener("keydown", event => { if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); void send(); } });
  $("form").addEventListener("submit", event => { event.preventDefault(); void send(); });
  const onClick = (event: MouseEvent) => {
    const target = (event.target as HTMLElement).closest("button");
    if (target?.hasAttribute("data-twin-history") && !busy && !loading) {
      draw(); historyPanel.showModal(); historyButton.setAttribute("aria-expanded", "true");
    }
    if (target?.hasAttribute("data-twin-history-close")) historyPanel.close();
    if (target?.dataset.twinChat && !busy && !loading) {
      const chat = chatHistory.chats.find(item => item.chatId === target.dataset.twinChat);
      if (chat) selectChat(chat);
    }
    if (target?.hasAttribute("data-twin-settings") && !busy && !loading) {
      $<HTMLInputElement>("[data-twin-profile]").checked = state.includeProfile;
      settings.showModal();
    }
    if (target?.hasAttribute("data-twin-close")) settings.close();
    if (target?.hasAttribute("data-twin-apply") && !busy && !loading) {
      const includeProfile = $<HTMLInputElement>("[data-twin-profile]").checked;
      settings.close();
      if (includeProfile !== state.includeProfile) {
        // Each chat keeps its own source scope and sends only its own history.
        startChat(includeProfile);
      }
    }
    if (target?.hasAttribute("data-twin-refresh")) void refresh();
    if (target?.hasAttribute("data-twin-retry")) void send(state.turns.at(-1));
    if (target?.hasAttribute("data-twin-retry-learning")) void send(state.turns.at(-1));
    if (target?.hasAttribute("data-twin-new") && !busy && !loading) startChat();
  };
  root.addEventListener("click", onClick);
  historyButton.addEventListener("click", onClick);
  newButton.addEventListener("click", onClick);
  settingsButton.addEventListener("click", onClick);
  draw(); void refresh();
  return () => { disposed = true; controller.abort(); historyPanel.close(); settings.close(); root.removeEventListener("click", onClick); historyButton.removeEventListener("click", onClick); newButton.removeEventListener("click", onClick); settingsButton.removeEventListener("click", onClick); actions.replaceChildren(); };
}
