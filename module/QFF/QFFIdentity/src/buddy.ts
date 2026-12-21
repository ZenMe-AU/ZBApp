import { actionRecommendations, recommendationCount } from "./action-recommendations.ts";
import { icon, refreshButton } from "./icons.ts";
import { route, navigate } from "./routes.ts";
/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { buddyFeedbackLabels, isRecommendationFeedback, type BuddyFeedback } from "../../IdentityRepository/src/contracts.ts";
import { api, ApiError } from "./api.ts";
import { confirmAction, keepDialogFocus } from "./dialogs.ts";
import { clearFieldError, validateForm } from "./forms.ts";
import type { ContactField, BuddyAvailability, BuddyCategory, BuddyConversation, BuddyMemorySnapshot, BuddyReply, BuddyTurn, DiaryFocus, SavedBuddyProposal } from "../../IdentityRepository/src/contracts.ts";

const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const categories: Record<BuddyCategory, string> = { like: "Like", dislike: "Dislike", want: "Want", goal: "Goal or ambition", value: "Value", boundary: "Boundary" };
const archiveCategories = { ...categories, contact: "Contact information", identity: "My profile" };
const proposalUpdate = (p: SavedBuddyProposal) => p.proposal_type === "identity_update" ? p.identity_update : p.contact_update;
const proposalTitle = (p: SavedBuddyProposal) => p.proposal_type === "contact_create" ? `Add ${p.contact_create.name} to Contacts` : p.proposal_type === "identity_update" ? `${p.identity_update.field} for your profile` : p.proposal_type === "contact_update" ? `${p.contact_update.field} for ${p.target_name}` : p.preference.keyword;
const proposalDescription = (p: SavedBuddyProposal) => p.proposal_type === "contact_create" ? Object.entries(p.contact_create).map(([key, value]) => `${key}: ${value}`).join(" · ") : (p.proposal_type === "contact_update" || p.proposal_type === "identity_update") ? `${proposalUpdate(p)!.previous ?? "Not recorded"} → ${proposalUpdate(p)!.value ?? "Remove this information"}` : p.preference.definition;
const proposalScopes = (p: SavedBuddyProposal) => p.category === "identity" ? "My profile" : p.category === "contact" ? "Contact information" : p.preference.personas.map(a => a.persona || "Identity-wide").join(", ") || "Identity-wide";
type View = "chat" | "diary" | "prompt";
type Review = SavedBuddyProposal & { error?: string; stale?: boolean; acknowledged?: boolean };
type Reveal = { request_id: string; parts: string[]; shown: number; started: number; duration: number };
type Session = { afterComposition?: () => void; reveal?: Reveal; frame?: number; resize?: ResizeObserver; follow: boolean; scrollTop: number; sentAt?: string; data?: BuddyMemorySnapshot; reviews: Review[]; view: View; selected?: string; draft: string; archiveSearch: string; archiveCategory: "all" | BuddyCategory | "contact" | "identity"; request?: { request_id: string; message: string; conversation_id?: string; feedback?: BuddyFeedback; purpose?: "missing_info"; missing_question_id?: string }; date: string; focus: DiaryFocus; busy: boolean; loading: boolean; error: string; notice: string; availability?: BuddyAvailability };
const sessions = new Map<string, Session>();
// The History panel stays open or closed across visits on wide screens; narrow screens open it as a drawer.
const historyKey = "qff-buddy-history", wide = matchMedia("(min-width: 1100px)");
let historyOpen = false;
try { historyOpen = localStorage.getItem(historyKey) === "open"; } catch { /* Storage can be disabled. */ }
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-AU", { year: "numeric", month: "short", day: "numeric" });
export function invalidateBuddyMemory(id: string) {
  const session = sessions.get(id);
  if (session) session.data = undefined;
}
export function clearBuddyProfile(id: string) { sessions.delete(id); missingStarts.delete(id); }

const missingStarts = new Map<string, { questionId?: string }>();
export function startMissingInfoConversation(id: string, questionId?: string) {
  const chat = sessions.get(id);
  if (chat?.busy || chat?.request) { chat.notice = "Finish or retry your current message before starting a Missing Info conversation."; return; }
  missingStarts.set(id, { questionId });
}

export function renderBuddy(container: HTMLElement, id: string, onSaved: () => Promise<void>, page: "buddy" | "archive" | "recommendations" = "buddy", onRecommendationCount?: (count: number) => void) {
  let session = sessions.get(id);
  if (!session) {
    session = { follow: true, scrollTop: 0, reviews: [], view: "chat", draft: "", archiveSearch: "", archiveCategory: "all", date: today(), focus: "today", busy: false, loading: false, error: "", notice: "" };
    sessions.set(id, session);
  }
  const chat = session;
  const target = route().tab as View;
  if (page === "buddy") chat.view = target;
  container.dataset.buddyProfile = id;
  const path = `/profiles/${encodeURIComponent(id)}/buddy`;
  const visible = () => container.isConnected && container.dataset.view === page && container.dataset.buddyProfile === id;
  const current = () => chat.data?.memory.conversations.find(c => c.conversation_id === chat.selected);
  const conversations = () => [...(chat.data?.memory.conversations ?? [])].sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  function selectConversation(c?: BuddyConversation) {
    chat.selected = c?.conversation_id; chat.request = undefined; chat.draft = "";
    chat.reveal = undefined; chat.follow = true; chat.scrollTop = 0; chat.notice = "";
    if (c) { chat.view = c.mode; chat.date = c.diary_date || today(); chat.focus = c.diary_focus || "today"; }
  }

  async function reload(selectLatest = false) {
    const data = await api<BuddyMemorySnapshot>(`${path}/memory`);
    chat.data = data;
    onRecommendationCount?.(recommendationCount(data.memory));
    const savedRequest = chat.request && data.memory.conversations.find(c => c.turns.some(t => t.request_id === chat.request!.request_id && t.status !== "processing"));
    if (savedRequest) { chat.selected = savedRequest.conversation_id; chat.request = undefined; }
    chat.reviews = data.memory.proposals.map(p => {
      const old = chat.reviews.find(old => old.proposal_id === p.proposal_id);
      if (p.status !== "pending" || !old) return { ...p };
      if (p.proposal_type === "contact_create") return { ...p, contact_create: old.proposal_type === "contact_create" ? old.contact_create : p.contact_create, error: old.error, stale: old.stale };
      if (p.proposal_type === "identity_update") return { ...p, identity_update: old.proposal_type === "identity_update" ? { ...p.identity_update, value: old.identity_update.value } : p.identity_update, error: old.error, stale: old.stale };
      if (p.proposal_type === "contact_update") return { ...p, contact_update: old.proposal_type === "contact_update" ? { ...p.contact_update, value: old.contact_update.value } : p.contact_update, error: old.error, stale: old.stale };
      return old.category !== "contact" && old.category !== "identity" ? { ...p, preference: old.preference, category: old.category, acknowledged: old.acknowledged, error: old.error, stale: old.stale } : { ...p };
    });
    if (selectLatest && !chat.selected && !chat.draft && !chat.request && (chat.view === "chat" || chat.view === "diary"))
      selectConversation(conversations().find(c => c.mode === chat.view));
  }

  function submitDisabled() {
    return chat.busy || chat.loading || !chat.data || !!chat.request || !chat.draft.trim()
      || (chat.view !== "diary" && !chat.availability?.available);
  }

  function turnView(t: BuddyTurn, pending = false) {
    const waiting = chat.busy && chat.request?.request_id === t.request_id;
    const reveal = chat.reveal?.request_id === t.request_id ? chat.reveal : undefined;
    return `<article class="buddy-message user ${pending ? "is-new" : ""}" aria-label="${t.feedback ? "Your feedback" : "Your message"}">${t.feedback ? '<small>Feedback for this conversation</small>' : ""}<p>${escape(t.content)}</p></article>
      <article class="buddy-message assistant" aria-label="Buddy's reply"><div class="buddy-response">${t.feedback && t.feedback.kind !== "not_now" ? '<small class="buddy-revised">Revised answer</small>' : ""}
      ${waiting ? '<div class="buddy-thinking" role="status"><span class="buddy-typing" aria-hidden="true"><i></i><i></i><i></i></span><span>Buddy is replying…</span></div>' : t.reply ? `<p class="buddy-reply">${reveal ? `<span data-buddy-reveal="${t.request_id}" aria-hidden="true">${escape(reveal.parts.slice(0, reveal.shown).join(""))}</span><span class="sr-only">${escape(t.reply)}</span>` : escape(t.reply)}</p>${t.notice ? `<p class="buddy-notice" role="status">${escape(t.notice)}</p>` : ""}${reveal ? '<button type="button" class="text-button buddy-show-reply" data-buddy="show-reply">Show full reply</button>' : ""}<div class="buddy-reply-actions"><button type="button" class="icon-button" data-buddy="copy" data-copy-target="${t.request_id}" aria-label="Copy reply" title="Copy reply">${icon("copy")}</button><button type="button" class="icon-button" popovertarget="buddy-feedback-${t.request_id}" aria-haspopup="true" aria-label="Improve this reply" title="Improve this reply" ${chat.busy || chat.loading || chat.request || !chat.availability?.available ? "disabled" : ""}>${icon("dislike")}</button></div><div id="buddy-feedback-${t.request_id}" class="menu buddy-reply-feedback" popover role="group" aria-label="Improve this reply">${Object.entries(buddyFeedbackLabels).filter(([kind]) => !isRecommendationFeedback(kind) || t.recommendation).map(([kind, label]) => `<button type="button" data-feedback="${kind}" data-feedback-target="${t.request_id}" title="${kind === "not_now" ? "Set this recommendation aside for this conversation" : kind === "another_suggestion" ? "Suggest a different option for the same request" : "Rewrite this answer and apply feedback in this conversation"}" ${chat.busy || chat.loading || chat.request || !chat.availability?.available ? "disabled" : ""}>${label}</button>`).join("")}</div>` : `<div class="buddy-turn-status"><p>${escape(pending ? "Delivery not confirmed. Your message is kept here for retry." : t.error || "This entry is saved. Buddy may still be responding.")}</p><button type="button" data-retry="${t.request_id}" ${chat.busy || chat.loading || (!chat.availability?.available && chat.view !== "diary") ? "disabled" : ""}>Try Buddy again</button></div>`}</div></article>`;
  }

  function usageView(c?: BuddyConversation) {
    const attempts = c?.turns.flatMap((turn, index) => (turn.usage ?? []).map((usage, attempt) => ({ usage, message: index + 1, attempt: attempt + 1 }))) ?? [];
    const latest = attempts.at(-1)?.usage;
    const tokens = latest?.tokens;
    const number = (value?: number) => value === undefined ? "Not reported" : value.toLocaleString("en-AU");
    const reported = attempts.filter(a => a.usage.tokens?.total_tokens !== undefined);
    const total = reported.reduce((sum, a) => sum + a.usage.tokens!.total_tokens!, 0);
    const untracked = c?.turns.filter(t => !t.usage?.length).length ?? 0;
    return `<dialog id="buddy-usage-dialog" class="buddy-usage" aria-labelledby="buddy-usage-title">
      <div class="dialog-header"><h2 id="buddy-usage-title">AI usage</h2><button type="button" class="text-button" data-buddy="close-usage" aria-label="Close AI usage" autofocus>Close</button></div>
      <div class="buddy-usage-body" tabindex="0" role="region" aria-label="Usage details">
        ${latest ? `<p class="buddy-usage-model">Last request · ${escape(tokens?.model || "Model not reported")}</p>
          <dl class="buddy-usage-metrics"><div><dt>Input tokens</dt><dd>${number(tokens?.input_tokens)}</dd></div><div><dt>Output tokens</dt><dd>${number(tokens?.output_tokens)}</dd></div><div><dt>Total tokens</dt><dd>${number(tokens?.total_tokens)}</dd></div></dl>
          ${tokens?.cached_input_tokens !== undefined || tokens?.reasoning_tokens !== undefined ? `<p>Included details: ${tokens.cached_input_tokens !== undefined ? `${number(tokens.cached_input_tokens)} cached input tokens` : ""}${tokens.cached_input_tokens !== undefined && tokens.reasoning_tokens !== undefined ? " · " : ""}${tokens.reasoning_tokens !== undefined ? `${number(tokens.reasoning_tokens)} reasoning tokens` : ""}. These are not added to the total again.</p>` : ""}
          <p><strong>Model context:</strong> ${tokens?.context_window_tokens && tokens.input_tokens !== undefined ? `${number(tokens.input_tokens)} / ${number(tokens.context_window_tokens)} input tokens (${(tokens.input_tokens / tokens.context_window_tokens * 100).toFixed(1)}% of the configured window). Output also needs room in this window.` : "Window limit not configured; percentage unavailable."}</p>
          ${latest.context.character_limit ? `<label class="buddy-context-label">App context budget <span>${number(latest.context.characters)} / ${number(latest.context.character_limit)} characters</span><progress aria-label="App context budget in characters" value="${latest.context.characters}" max="${latest.context.character_limit}"></progress></label><p>This older request used an app character budget, not a token limit.</p>` : `<p><strong>Context sent:</strong> ${number(latest.context.characters)} characters. All saved personal information, conversations and contacts were included without app truncation.</p><p>Loaded ${escape(latest.context.loaded_at ? new Date(latest.context.loaded_at).toLocaleString("en-AU") : "for this request")} · Context v${latest.context.version || 2}</p>`}
          <p>Included: ${latest.context.messages} current conversation messages · ${latest.context.memories} saved memory messages · ${latest.context.preferences} active preferences (including boundaries) · ${latest.context.decisions} recommendation decisions · ${latest.context.contacts || 0} contacts.</p>
          <p><strong>Estimated model cost: ${tokens?.cost_min_usd !== undefined ? `US$ ${tokens.cost_min_usd.toFixed(6)}–${tokens.cost_max_usd!.toFixed(6)}` : "Unavailable"}</strong><br>Latest request: ${tokens?.metered_calls ?? (tokens?.total_tokens !== undefined ? 1 : 0)} of ${tokens?.ai_calls ?? 1} calls reported tokens; ${tokens?.priced_calls ?? 0} have prices.</p>
          <p>Conversation estimated cost: ${attempts.some(a => a.usage.tokens?.cost_min_usd !== undefined) ? `US$ ${attempts.reduce((n,a) => n + (a.usage.tokens?.cost_min_usd ?? 0), 0).toFixed(6)}–${attempts.reduce((n,a) => n + (a.usage.tokens?.cost_max_usd ?? 0), 0).toFixed(6)}` : "Unavailable"}. Includes priced calls only; provider billing may differ.</p>
          <p><strong>Recorded conversation total: ${reported.length ? `${number(total)} tokens` : "Not reported"}</strong><br>Usage reported for ${reported.length} of ${attempts.length} recorded attempts${untracked ? `; ${untracked} older or unmeasured messages` : ""}. Retries count separately. This is not an account billing total.</p>
          <ol class="buddy-usage-history" aria-label="Usage by request">${[...attempts].reverse().map(a => `<li><strong>Message ${a.message} · Attempt ${a.attempt}</strong><span>${escape(a.usage.tokens?.model || "Model not reported")}</span><span>Input ${number(a.usage.tokens?.input_tokens)} · Output ${number(a.usage.tokens?.output_tokens)} · Total ${number(a.usage.tokens?.total_tokens)}</span></li>`).join("")}</ol>`
          : `<p>No usage recorded for this conversation. New AI requests will show token usage when the provider reports it. Older messages and entries saved without AI have no usage record.</p>`}
      </div></dialog>`;
  }

  function conversationView() {
    const c = current(), diary = chat.view === "diary";
    const pending = chat.request && !c?.turns.some(t => t.request_id === chat.request!.request_id)
      ? { request_id: chat.request.request_id, content: chat.request.message, feedback: chat.request.feedback, created_at: chat.sentAt!, status: "processing" as const } : undefined;
    const empty = !c?.turns.length && !pending;
    const locked = chat.busy || chat.loading || !chat.data;
    return `<div class="buddy-conversation ${empty ? "is-empty" : ""}">
      <div class="buddy-message-area"><div class="buddy-messages" role="log" aria-label="Conversation" aria-live="polite" aria-relevant="additions" tabindex="0"><div class="buddy-thread">
        ${empty ? `<div class="buddy-empty"><span class="buddy-welcome-mark" aria-hidden="true">${icon(diary ? "diary" : "buddy")}</span><h2>${diary ? "A moment for yourself." : "What’s on your mind?"}</h2><p>${diary ? "Tell me about your day, or something you’re looking forward to." : "Talk about your day, an interest, or something you want to work toward."}</p></div>` : (c?.turns.map(t => turnView(t)).join("") || "") + (pending ? turnView(pending, true) : "")}
        ${chat.notice ? `<p class="buddy-notice" role="status">${escape(chat.notice)}</p>` : ""}
        ${chat.loading || !chat.availability ? `<p class="buddy-feedback" role="status">${chat.loading ? "Loading saved memory…" : "Checking connection…"}</p>` : !chat.availability.available ? `<div class="buddy-feedback" role="status"><span>${escape(chat.availability.reason || "Buddy is not connected yet.")}${diary ? " You can still save your diary." : ""}</span> <button class="text-button" type="button" data-buddy="reconnect">Check connection</button></div>` : ""}
        ${chat.error ? `<div class="buddy-error" role="alert">${escape(chat.error)} <button class="text-button" data-buddy="reload">Reload memory</button></div>` : ""}
      </div></div><button type="button" class="buddy-jump" data-buddy="latest-message" aria-label="Jump to latest message" ${chat.follow ? "hidden" : ""}>↓ Latest message</button></div>
      <div class="buddy-composer-shell">
        <form novalidate id="buddy-compose" class="buddy-compose ${diary ? "is-diary" : ""}"><label class="buddy-compose-text"><span class="sr-only">Message Buddy</span><textarea name="message" rows="1" maxlength="${diary ? 6000 : 2000}" required placeholder="${diary ? "Write about your day or your hopes…" : "Message Buddy…"}" ${chat.loading || !chat.data ? "readonly" : ""}>${escape(chat.draft)}</textarea></label>
          ${diary ? `<div class="buddy-compose-tools"><label><span class="sr-only">Entry date</span><input name="diary-date" type="date" value="${escape(chat.date)}" ${locked || c ? "disabled" : ""} /></label><label><span class="sr-only">Writing about</span><select name="diary-focus" aria-label="Writing about" ${locked || c ? "disabled" : ""}><option value="today" ${chat.focus === "today" ? "selected" : ""}>What happened today</option><option value="future" ${chat.focus === "future" ? "selected" : ""}>Hopes for the future</option></select></label><button class="primary buddy-send is-diary" type="submit" aria-busy="${chat.busy}" ${submitDisabled() ? "disabled" : ""}>Save entry</button></div>`
            : `<button class="primary buddy-send" type="submit" aria-busy="${chat.busy}" ${submitDisabled() ? "disabled" : ""}>${icon("send")}<span class="sr-only">Send</span></button>`}</form>
        <p class="buddy-disclaimer">Buddy can make mistakes. Please double-check important details.</p>
      </div>
    </div>`;
  }

  function tabsView() {
    return `<div class="buddy-tabs" role="group" aria-label="Buddy view">${([["chat", "Chat", "buddy"], ["diary", "Diary", "diary"], ["prompt", "Prompt", "prompt"]] as const)
      .filter(([view]) => view !== "prompt" || import.meta.env.DEV)
      .map(([view, label, glyph]) => `<button type="button" data-buddy-view="${view}" aria-pressed="${chat.view === view}">${icon(glyph)}${label}</button>`).join("")}</div>`;
  }

  function listView() {
    const locked = chat.busy || chat.loading;
    return `<aside id="buddy-list" class="buddy-list" popover aria-labelledby="buddy-list-title">
      <div class="buddy-list-head"><h2 id="buddy-list-title">History</h2><button type="button" class="icon-button" data-buddy="panel-close" aria-label="Close history" title="Close history">${icon("close")}</button></div>
      ${tabsView()}
      <button type="button" data-buddy="new" data-mode="chat" ${locked || !chat.data ? "disabled" : ""}>${icon("plus")}New chat</button>
      <button type="button" data-buddy="new" data-mode="diary" ${locked || !chat.data ? "disabled" : ""}>${icon("diary")}New diary entry</button>
      <h3 class="buddy-list-caption">Recents</h3>
      <ul class="buddy-list-items">${conversations().map(c => `<li><button type="button" data-open-conversation="${c.conversation_id}" data-mode="${c.mode}" ${chat.view !== "prompt" && c.conversation_id === chat.selected ? 'aria-current="true"' : ""} ${locked ? "disabled" : ""}><span>${escape(c.title)}</span><small>${c.mode === "diary" ? `${c.diary_focus === "future" ? "Future hopes" : "Diary"} · ${escape(dateLabel(c.diary_date!))}` : `Chat · ${escape(dateLabel(c.created_at.slice(0,10)))}`}</small></button><button type="button" class="icon-button" data-delete-conversation="${c.conversation_id}" aria-label="Delete ${escape(c.title)}" title="Delete conversation" ${locked ? "disabled" : ""}>${icon("trash")}</button></li>`).join("") || '<li class="buddy-list-empty">Your saved chats and diary entries will appear here.</li>'}</ul>
    </aside>`;
  }

  if (page === "buddy" && (target === "chat" || target === "diary") && current() && current()?.mode !== target)
    selectConversation(conversations().find(c => c.mode === target));
  function draw(focusComposer = false) {
    if (!visible()) return;
    if (page === "buddy" && visible()) navigate(id, "buddy", chat.view);
    const previous = container.querySelector<HTMLTextAreaElement>("#buddy-compose textarea");
    if (previous?.dataset.composing === "true") { chat.afterComposition = () => draw(focusComposer); return; }
    if (chat.frame) cancelAnimationFrame(chat.frame);
    chat.resize?.disconnect();
    const keepFocus = previous === document.activeElement;
    const selection = keepFocus && previous ? [previous.selectionStart, previous.selectionEnd] : undefined;
    const conversation = page === "buddy" && (chat.view === "chat" || chat.view === "diary");
    const notices = `${!conversation && chat.notice ? `<p class="buddy-notice" role="status">${escape(chat.notice)}</p>` : ""}${!conversation && chat.error ? `<div class="buddy-error" role="alert">${escape(chat.error)} <button class="text-button" data-buddy="reload">Reload memory</button></div>` : ""}`;
    container.innerHTML = `<section class="buddy-workspace ${page === "buddy" ? `has-list ${historyOpen ? "history-open" : ""}` : ""}" aria-label="${page === "archive" ? "Recommendation archive" : page === "recommendations" ? "Recommendations" : "AI Buddy chat"}">
      ${page === "buddy" ? `<div class="buddy-main">${chat.view === "prompt" ? '<section data-prompt></section>' : conversationView()}${notices}</div>${listView()}`
        : `${page === "archive" ? archiveView() : reviewView()}${notices}`}
      ${conversation ? usageView(current()) : ""}
    </section>`;
    const host = container.querySelector<HTMLElement>(".buddy-workspace")!;
    const actions = document.querySelector<HTMLElement>("#page-actions")!;
    // Wide screens show History as a column beside the chat; narrow screens open the same list as a popover drawer.
    const setHistory = (open: boolean) => {
      historyOpen = open; host.classList.toggle("history-open", open);
      try { localStorage.setItem(historyKey, open ? "open" : "closed"); } catch { /* Storage can be disabled. */ }
      actions.querySelector('[data-buddy="panel"]')?.setAttribute("aria-expanded", String(open));
    };
    if (page === "buddy") {
      const locked = chat.busy || chat.loading;
      actions.innerHTML = `${chat.view === "prompt" ? "" : `<button type="button" class="icon-button" data-action="organize-profile" aria-label="Profile Organizer" title="Profile Organizer">${icon("organize")}</button>`}
        ${conversation ? `<button type="button" class="icon-button" data-buddy="usage" aria-label="AI usage" title="AI usage" aria-haspopup="dialog" aria-controls="buddy-usage-dialog" ${locked || !chat.data ? "disabled" : ""}>${icon("usage")}</button>` : ""}
        <button type="button" class="icon-button" data-buddy="panel" popovertarget="buddy-list" aria-controls="buddy-list" aria-label="History" title="History">${icon("history")}</button>`;
      const toggle = actions.querySelector<HTMLButtonElement>('[data-buddy="panel"]')!, list = host.querySelector<HTMLElement>("#buddy-list")!;
      const expanded = () => toggle.setAttribute("aria-expanded", String(wide.matches ? historyOpen : list.matches(":popover-open")));
      expanded();
      list.addEventListener("toggle", expanded);
      // Cancelling the click stops popovertarget opening the drawer when the column is available.
      toggle.onclick = event => { if (wide.matches) { event.preventDefault(); setHistory(!historyOpen); } };
      const editor = host.querySelector<HTMLElement>("[data-prompt]");
      if (editor) void import("./prompt-editor.ts").then(m => { if (editor.isConnected) m.mountPromptEditor(editor, "buddy", actions); });
    }
    const usageDialog = host.querySelector<HTMLDialogElement>(".buddy-usage");
    if (usageDialog) {
      keepDialogFocus(usageDialog);
      usageDialog.addEventListener("close", () => actions.querySelector<HTMLButtonElement>('[data-buddy="usage"]')?.focus({ preventScroll: true }));
      usageDialog.addEventListener("click", event => {
        const bounds = usageDialog.getBoundingClientRect();
        if (event.target === usageDialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) usageDialog.close();
      });
    }
    const composer = host.querySelector<HTMLTextAreaElement>('#buddy-compose textarea');
    if (composer) {
      composer.addEventListener("compositionstart", () => { composer.dataset.composing = "true"; });
      composer.addEventListener("compositionend", () => {
        delete composer.dataset.composing;
        requestAnimationFrame(() => { const drawAfter = chat.afterComposition; chat.afterComposition = undefined; drawAfter?.(); });
      });
      composer.addEventListener("keydown", event => {
        if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        const submit = composer.form?.querySelector<HTMLButtonElement>('button[type="submit"]');
        if (!event.repeat && composer.value.trim() && submit && !submit.disabled) composer.form!.requestSubmit(submit);
      });
    }
    host.addEventListener("input", event => {
      const input = event.target as HTMLInputElement;
      clearFieldError(input);
      if (input.name === "message") {
        chat.draft = input.value;
        host.querySelector<HTMLButtonElement>('#buddy-compose [type="submit"]')!.disabled = submitDisabled();
        return;
      }
      if (input.name === "diary-date") { chat.date = input.value; return; }
      if (input.name === "diary-focus") { chat.focus = input.value as DiaryFocus; return; }
      if (input.name === "archive-search" || input.name === "archive-category") {
        if (input.name === "archive-search") chat.archiveSearch = input.value;
        else chat.archiveCategory = input.value as Session["archiveCategory"];
        const name = input.name, selection = input instanceof HTMLInputElement ? [input.selectionStart, input.selectionEnd] : undefined;
        draw();
        const next = container.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`);
        next?.focus({ preventScroll: true });
        if (selection && next instanceof HTMLInputElement) next.setSelectionRange(selection[0], selection[1]);
        return;
      }
      const form = input.closest<HTMLFormElement>("[data-proposal]");
      const p = chat.reviews.find(p => p.proposal_id === form?.dataset.proposal);
      if (!p) return;
      if (p.proposal_type === "contact_create") {
        const field = input.name.replace("contact-create-", "") as ContactField;
        if (["name", "age", "gender", "location", "occupation", "summary"].includes(field)) {
          if (field === "age") { if (input.value === "") delete p.contact_create.age; else p.contact_create.age = Number(input.value); }
          else p.contact_create[field] = input.value;
        }
        return;
      }
      if (p.proposal_type === "contact_update" || p.proposal_type === "identity_update") {
        if (input.name === "contact-value") proposalUpdate(p)!.value = input.value === "" ? null : proposalUpdate(p)!.field === "age" ? Number(input.value) : input.value;
        return;
      }
      if (input.name === "keyword" || input.name === "definition") p.preference[input.name] = input.value;
      if (input.name === "category") {
        p.category = input.value as BuddyCategory;
        if (p.category === "like" || p.category === "dislike") p.preference.personas = p.preference.personas.map(a => ({ ...a, affinity: (p.category === "dislike" ? -1 : 1) * (Math.abs(a.affinity) || 0.5) }));
        draw(); container.querySelector<HTMLSelectElement>(`[data-proposal="${p.proposal_id}"] [name=category]`)?.focus();
      }
      if (input.name === "acknowledge") {
        p.acknowledged = input.checked;
        form!.querySelector<HTMLButtonElement>('[type="submit"]')!.disabled = !p.acknowledged || !!p.stale;
      }
    });
    const handleAction = async (event: MouseEvent) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
      if (!button || (chat.busy && !["latest-message", "show-reply", "copy", "panel-close"].includes(button.dataset.buddy || ""))) return;
      try {
        // On narrow screens the drawer is a popover that main.ts closes on any button inside it.
        if (button.dataset.buddy === "panel-close") { if (wide.matches) setHistory(false); return; }
        if (button.dataset.buddy === "usage") { usageDialog?.showModal(); return; }
        if (button.dataset.buddy === "close-usage") { usageDialog?.close(); return; }
        if (button.dataset.buddyView) {
          const next = button.dataset.buddyView as View;
          if (next === chat.view) return;
          if ((next === "chat" || next === "diary") && current()?.mode !== next) {
            if ((chat.draft || chat.request) && !(await confirmAction({ title: "Leave this unfinished message?", message: "Saved entries will stay. Your unsent draft will be discarded.", danger: true }))) return;
            selectConversation(conversations().find(c => c.mode === next));
          }
          chat.view = next; chat.error = ""; chat.notice = ""; draw(); return;
        }
        if (button.dataset.openConversation) {
          if (page === "buddy" && button.dataset.openConversation === chat.selected && chat.view !== "prompt") return;
          if ((chat.draft || chat.request) && !(await confirmAction({ title: "Leave this unfinished message?", message: "Saved entries will stay. Your unsent draft will be discarded.", danger: true }))) return;
          selectConversation(conversations().find(c => c.conversation_id === button.dataset.openConversation));
          if (page !== "buddy") { navigate(id, "buddy", chat.view); dispatchEvent(new PopStateEvent("popstate")); return; }
          draw(); return;
        }
        if (button.dataset.buddy === "copy") {
          const reply = current()?.turns.find(t => t.request_id === button.dataset.copyTarget)?.reply;
          if (!reply) return;
          await navigator.clipboard.writeText(reply);
          button.innerHTML = icon("check"); button.setAttribute("aria-label", "Copied");
          setTimeout(() => { button.innerHTML = icon("copy"); button.setAttribute("aria-label", "Copy reply"); }, 1500);
          return;
        }
        if (button.dataset.buddy === "show-reply") { chat.reveal = undefined; draw(); return; }
        if (button.dataset.buddy === "latest-message") {
          chat.follow = true;
          const messages = container.querySelector(".buddy-messages")!;
          messages.scrollTop = messages.scrollHeight;
          button.hidden = true; return;
        }
        if (button.dataset.feedback && button.dataset.feedbackTarget) {
          if (chat.request || chat.loading || !chat.availability?.available) return;
          const kind = button.dataset.feedback as BuddyFeedback["kind"];
          await send(buddyFeedbackLabels[kind], undefined, { kind, target_request_id: button.dataset.feedbackTarget });
          return;
        }
        if (button.dataset.retry) {
          const t = current()?.turns.find(t => t.request_id === button.dataset.retry);
          if (t) await send(t.content, t.request_id, t.feedback);
          else if (chat.request?.request_id === button.dataset.retry) await send(chat.request.message, chat.request.request_id, chat.request.feedback);
          return;
        }
        if (button.dataset.deleteConversation) {
          const conversation = conversations().find(c => c.conversation_id === button.dataset.deleteConversation);
          if (!(await confirmAction({ title: "Delete this conversation?", message: `“${conversation?.title || "Conversation"}” and its active recommendations will be deleted. Archived recommendations and approved preferences will stay.`, confirmLabel: "Delete conversation", cancelLabel: "Keep conversation", danger: true }))) return;
          chat.busy = true; draw();
          try {
            await api(`${path}/conversations/${encodeURIComponent(button.dataset.deleteConversation)}`, "DELETE", undefined, chat.data!.revision);
            if (chat.selected === button.dataset.deleteConversation) selectConversation();
            await reload(); chat.notice = "Saved conversation deleted. Approved preferences are unchanged."; await onSaved();
          } finally { chat.busy = false; draw(); }
          return;
        }
        if (button.dataset.buddy === "new") {
          if ((chat.draft || chat.request) && !(await confirmAction({ title: "Leave this unfinished message?", message: "Saved entries will stay. Your unsent draft will be discarded.", danger: true }))) return;
          selectConversation(); chat.view = button.dataset.mode === "diary" ? "diary" : "chat"; chat.error = ""; chat.notice = ""; chat.date = today(); draw(true); return;
        }
        if (button.dataset.buddy === "reload" || button.dataset.buddy === "refresh") { await reload(); chat.error = ""; draw(); return; }
        if (button.dataset.buddy === "reconnect") { await connect(); return; }
        if (button.dataset.buddy === "clear-archive-filters") { chat.archiveSearch = ""; chat.archiveCategory = "all"; draw(); container.querySelector<HTMLInputElement>('[name="archive-search"]')?.focus(); return; }
        if (button.dataset.restore) {
          chat.busy = true; chat.error = ""; draw();
          try {
            await api(`${path}/proposals/${encodeURIComponent(button.dataset.restore)}/restore`, "POST");
            await reload();
            chat.notice = "Restored to Recommendations for review. Nothing has been approved.";
            await onSaved();
          } finally { chat.busy = false; draw(); }
          return;
        }
        const p = chat.reviews.find(p => p.proposal_id === button.closest<HTMLFormElement>("[data-proposal]")?.dataset.proposal);
        if (!p) return;
        if (button.dataset.buddy === "archive" || button.dataset.buddy === "latest") {
          chat.busy = true; p.error = ""; draw();
          try {
            if (button.dataset.buddy === "archive") {
              await api(`${path}/proposals/${p.proposal_id}/archive`, "POST");
              chat.notice = "Recommendation archived. Your preferences are unchanged.";
            } else {
              const updated = await api<SavedBuddyProposal>(`${path}/proposals/${p.proposal_id}/review`, "POST");
              if (p.proposal_type === "contact_create") {
                const identity = p.contact_create;
                Object.assign(p, updated, { stale: false, contact_create: identity });
              } else if (p.proposal_type === "contact_update" || p.proposal_type === "identity_update") {
                const value = proposalUpdate(p)!.value;
                Object.assign(p, updated, { stale: false });
                proposalUpdate(p)!.value = value;
              } else {
                const { keyword, definition } = p.preference;
                const category = p.category;
                Object.assign(p, updated, { category, stale: false, acknowledged: false });
                Object.assign(p.preference, { keyword, definition });
              }
              chat.notice = "Latest profile loaded. Review the comparison and your wording before approving.";
            }
            await reload(); await onSaved();
          } catch (error) { p.error = (error as Error).message; }
          finally { chat.busy = false; draw(); }
        }
      } catch (error) { chat.error = (error as Error).message; draw(); }
    };
    host.addEventListener("click", handleAction);
    if (page !== "buddy") actions.innerHTML = refreshButton("buddy");
    actions.querySelectorAll<HTMLButtonElement>('[data-buddy]:not([data-buddy="panel"])').forEach(button => button.onclick = handleAction);
    host.addEventListener("submit", async event => {
      event.preventDefault();
      if (chat.busy) return;
      const form = event.target as HTMLFormElement;
      if (!validateForm(form)) return;
      if (form.id === "buddy-compose") { if (!submitDisabled()) await send(chat.draft.trim()); return; }
      const p = chat.reviews.find(p => p.proposal_id === form.dataset.proposal);
      if (!p || p.status !== "pending" || p.stale) return;
      chat.busy = true; p.error = ""; draw();
      try {
        const result = await api<{ missing_info_notice?: string }>(`${path}/approvals`, "POST", { proposal_id: p.proposal_id, revision: p.revision, confirmed: true, ...(p.proposal_type === "identity_update" ? { identity_value: p.identity_update.value } : p.proposal_type === "contact_create" ? { contact_create: p.contact_create } : p.proposal_type === "contact_update" ? { contact_value: p.contact_update.value } : { category: p.category, preference: p.preference, acknowledge_similar: p.acknowledged === true }) }, undefined, 130000);
        if (result.missing_info_notice) chat.error = result.missing_info_notice;
        p.status = "approved";
        if (p.proposal_type === "contact_create") p.target_name = p.contact_create.name;
        chat.notice = `Saved “${proposalTitle(p)}” to ${p.target_contact_id ? `${p.target_name || p.target_contact_id} in Contacts` : p.proposal_type === "identity_update" ? "your profile" : "your preferences"}.`;
        await reload(); await onSaved();
      } catch (error) { p.error = (error as Error).message; p.stale = error instanceof ApiError && error.status === 412; }
      finally { chat.busy = false; draw(); }
    });
    const messages = container.querySelector<HTMLElement>(".buddy-messages");
    if (messages) {
      messages.scrollTop = chat.follow ? messages.scrollHeight : chat.scrollTop;
      let width = messages.clientWidth, height = messages.clientHeight;
      messages.addEventListener("scroll", () => {
        // A queued scroll from the replaced transcript must not reset the new view.
        if (!messages.isConnected || !visible()) return;
        // Browser scroll anchoring can fire before ResizeObserver on rotation.
        if (chat.follow && (width !== messages.clientWidth || height !== messages.clientHeight)) messages.scrollTop = messages.scrollHeight;
        width = messages.clientWidth; height = messages.clientHeight;
        chat.scrollTop = messages.scrollTop;
        chat.follow = messages.scrollHeight - messages.clientHeight - messages.scrollTop < 64;
        host.querySelector<HTMLButtonElement>(".buddy-jump")!.hidden = chat.follow;
      });
      const resize = new ResizeObserver(() => {
        if (!messages.isConnected || !visible()) { resize.disconnect(); return; }
        if (chat.follow) messages.scrollTop = messages.scrollHeight;
        width = messages.clientWidth; height = messages.clientHeight;
      });
      resize.observe(messages); resize.observe(messages.querySelector(".buddy-thread")!);
      chat.resize = resize;
    }
    if (composer && (focusComposer || keepFocus)) {
      composer.focus({ preventScroll: true });
      if (selection) composer.setSelectionRange(selection[0], selection[1]);
    }
    revealReply();
  }

  function revealReply() {
    const reveal = chat.reveal;
    const text = container.querySelector<HTMLElement>("[data-buddy-reveal]");
    if (!reveal || !text) { chat.reveal = undefined; return; }
    const finish = () => {
      text.textContent = reveal.parts.join("");
      text.removeAttribute("data-buddy-reveal");
      text.removeAttribute("aria-hidden");
      text.parentElement?.querySelector(".sr-only")?.remove();
      text.closest(".buddy-response")?.querySelector(".buddy-show-reply")?.remove();
      chat.reveal = undefined; chat.frame = undefined;
    };
    const tick = () => {
      if (!visible() || !text.isConnected || chat.reveal !== reveal) { finish(); return; }
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) { finish(); return; }
      reveal.shown = Math.min(reveal.parts.length, Math.max(1, Math.ceil((performance.now() - reveal.started) / reveal.duration * reveal.parts.length)));
      text.textContent = reveal.parts.slice(0, reveal.shown).join("");
      if (chat.follow) { const messages = container.querySelector(".buddy-messages")!; messages.scrollTop = messages.scrollHeight; }
      if (reveal.shown < reveal.parts.length) chat.frame = requestAnimationFrame(tick);
      else finish();
    };
    chat.frame = requestAnimationFrame(tick);
  }

  async function send(content: string, retryId?: string, feedback?: BuddyFeedback, missing?: { questionId?: string }) {
    chat.busy = true; chat.error = ""; chat.notice = ""; chat.reveal = undefined; chat.follow = true;
    const c = current();
    const requestId = retryId || (chat.request?.message === content && JSON.stringify(chat.request.feedback) === JSON.stringify(feedback) && chat.request.conversation_id === c?.conversation_id ? chat.request.request_id : crypto.randomUUID());
    const purpose = c?.purpose ?? chat.request?.purpose ?? (missing ? "missing_info" : undefined);
    const questionId = c?.missing_question_id ?? chat.request?.missing_question_id ?? missing?.questionId;
    chat.request = { request_id: requestId, message: content, conversation_id: c?.conversation_id,
      ...(purpose ? { purpose, missing_question_id: questionId } : {}), ...(feedback ? { feedback } : {}) };
    chat.sentAt = new Date().toISOString();
    if (!retryId && !feedback) chat.draft = "";
    draw(true);
    try {
      const mode = c?.mode || (chat.view === "diary" ? "diary" : "chat");
      const result = await api<BuddyReply>(`${path}/messages`, "POST", { ...chat.request, mode, ...(mode === "diary" ? { diary_date: c?.diary_date || chat.date, diary_focus: c?.diary_focus || chat.focus } : {}) }, undefined, 130000);
      chat.selected = result.conversation_id;
      // Keep the optimistic turn until saved memory is loaded successfully.
      await reload(); chat.request = undefined;
      if (result.reply && visible() && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const parts = Array.from(result.reply);
        chat.reveal = { request_id: result.request_id, parts, shown: 0, started: performance.now(), duration: Math.min(1800, Math.max(300, parts.length * 6)) };
      }
      await onSaved();
    } catch (error) { chat.error = (error as Error).message; }
    finally { chat.busy = false; draw(); }
  }

  function reviewView() {
    if (chat.loading || !chat.data) return '<div class="buddy-review buddy-empty" role="status" aria-busy="true">Loading recommendations…</div>';
    const proposals = [...chat.reviews].filter(p => p.status === "pending").reverse().sort((a, b) => (b.priority ?? 1) - (a.priority ?? 1));
    const advice = actionRecommendations(chat.data.memory);
    return `<div class="buddy-review">${advice.length ? `<h2>Ideas from Buddy</h2><div class="buddy-recommendation-grid">${advice.map(({ conversation_id, turn }) => `<article class="buddy-proposal"><h3>${escape(turn.content)}</h3><p class="buddy-reply">${escape(turn.reply)}</p><button type="button" data-open-conversation="${escape(conversation_id)}">Continue conversation</button></article>`).join("")}</div>` : ""}<h2>Profile suggestions</h2><div class="buddy-recommendation-grid">${proposals.length ? proposals.map(proposalCard).join("") : '<p class="buddy-empty">No profile suggestions to review.</p>'}</div></div>`;
  }

  function proposalCard(p: Review) {
    if (p.proposal_type === "contact_create") {
      return `<form novalidate class="buddy-proposal" data-proposal="${p.proposal_id}"><span class="buddy-proposal-type">New contact</span><h3>${escape(proposalTitle(p))}</h3><blockquote>${escape(p.evidence)}</blockquote><p>${escape(p.reason)}</p>
        ${(["name", "age", "gender", "location", "occupation", "summary"] as const).filter(field => field === "name" || p.contact_create[field] !== undefined).map(field => `<label>${field === "summary" ? "Notes" : field[0].toUpperCase() + field.slice(1)}${field === "summary" ? `<textarea name="contact-create-summary" rows="3" maxlength="4000" ${chat.busy ? "disabled" : ""}>${escape(p.contact_create.summary)}</textarea>` : `<input name="contact-create-${field}" value="${escape(p.contact_create[field])}" ${field === "age" ? 'type="number" min="0" max="150" step="1"' : 'maxlength="200"'} ${field === "name" ? "required" : ""} ${chat.busy ? "disabled" : ""} />`}</label>`).join("")}
        <p>Save this person to your Contacts? Only the information you approve will be saved in your profile.</p>
        ${p.error ? `<p class="buddy-error" role="alert">${escape(p.error)}</p>` : ""}<div class="buddy-proposal-actions"><button type="button" data-buddy="latest" ${chat.busy ? "disabled" : ""}>Review latest</button><button type="button" data-buddy="archive" ${chat.busy ? "disabled" : ""}>Archive</button><button type="submit" class="primary" ${chat.busy || p.stale ? "disabled" : ""}>Approve & save</button></div></form>`;
    }
    if (p.proposal_type === "contact_update" || p.proposal_type === "identity_update") {
      const update = proposalUpdate(p)!;
      return `<form novalidate class="buddy-proposal" data-proposal="${p.proposal_id}"><span class="buddy-proposal-type">${p.proposal_type === "identity_update" ? "Your profile update" : "Contact information update"}</span><h3>${escape(proposalTitle(p))}</h3><blockquote>${escape(p.evidence)}</blockquote><p>${escape(p.reason)}</p><p>Current ${escape(update.field)}: ${escape(update.previous ?? "Not recorded")}</p>
        <label>New ${escape(update.field)}<input name="contact-value" value="${escape(update.value)}" ${update.field === "age" ? 'type="number" min="0" max="150" step="1"' : `maxlength="${update.field === "summary" ? 4000 : 200}"`} ${update.field === "name" ? "required" : ""} ${chat.busy ? "disabled" : ""} /></label><p>Clearing the value removes this field. ${p.proposal_type === "identity_update" ? "Only your own profile is updated." : "Only your saved contact is updated."}</p>
        ${p.error ? `<p class="buddy-error" role="alert">${escape(p.error)}</p>` : ""}<div class="buddy-proposal-actions"><button type="button" data-buddy="latest" ${chat.busy ? "disabled" : ""}>Review latest</button><button type="button" data-buddy="archive" ${chat.busy ? "disabled" : ""}>Archive</button><button type="submit" class="primary" ${chat.busy || p.stale ? "disabled" : ""}>Approve & save</button></div></form>`;
    }
    const scopes = p.preference.personas.map(a => `${a.persona || "Identity-wide"} · ${a.affinity < 0 ? "Against" : a.affinity > 0 ? "For" : "Neutral"}`).join(", ");
    const origin = chat.data?.memory.conversations.find(c => c.conversation_id === p.conversation_id);
    return `<form novalidate class="buddy-proposal" data-proposal="${p.proposal_id}"><span class="buddy-proposal-type">${p.source ? "Suggested improvement" : "Suggested addition"}${origin?.mode === "diary" ? ` · Diary ${escape(dateLabel(origin.diary_date!))}` : ""}</span>
      <p class="buddy-scope"><strong>${p.target_contact_id ? `Contact: ${escape(p.target_name || p.target_contact_id)}` : "Your identity"}</strong></p><blockquote>${escape(p.evidence)}</blockquote><p>${escape(p.reason)}</p>
      ${p.source ? `<div class="buddy-original"><strong>Current: ${escape(p.source.keyword)}</strong><p>${escape(p.source.definition)}</p><small>Saving creates a new version and keeps the original wording in your record.</small></div>` : ""}
      <label>Title<input name="keyword" maxlength="120" required value="${escape(p.preference.keyword)}" ${chat.busy ? "disabled" : ""} /></label>
      <label>Description<textarea name="definition" rows="3" maxlength="4000" required ${chat.busy ? "disabled" : ""}>${escape(p.preference.definition)}</textarea></label>
      <label>Category<select name="category" ${chat.busy ? "disabled" : ""}>${Object.entries(categories).map(([key,label]) => `<option value="${key}" ${p.category === key ? "selected" : ""}>${label}</option>`).join("")}</select></label><p class="buddy-scope">${escape(scopes || "Identity-wide")}</p>
      ${p.similar.length ? `<div class="buddy-similar"><strong>Similar saved preferences</strong>${p.similar.map(s => `<p>${escape(s.keyword)} — ${escape(s.definition)}</p>`).join("")}<label><input type="checkbox" name="acknowledge" ${p.acknowledged ? "checked" : ""} ${chat.busy ? "disabled" : ""} />This is a separate preference.</label></div>` : ""}
      ${p.error ? `<p class="buddy-error" role="alert">${escape(p.error)}</p>` : ""}
      <div class="buddy-proposal-actions"><button type="button" data-buddy="latest" ${chat.busy ? "disabled" : ""}>Review latest</button><button type="button" data-buddy="archive" ${chat.busy ? "disabled" : ""}>Archive</button><button type="submit" class="primary" ${chat.busy || p.stale || (p.similar.length && !p.acknowledged) ? "disabled" : ""}>Approve & save</button></div></form>`;
  }

  function archiveView() {
    if (chat.loading || !chat.data) return '<div class="buddy-archive buddy-empty" role="status" aria-busy="true"><p>Loading archived recommendations…</p></div>';
    const archived = chat.reviews.filter(p => p.status === "archived" || p.status === "dismissed")
      .sort((a, b) => (b.archived_at || b.created_at).localeCompare(a.archived_at || a.created_at));
    if (!archived.length) return '<div class="buddy-archive"><div class="buddy-empty"><h2>No archived recommendations</h2><p>Recommendations you archive will remain available here.</p></div></div>';
    const query = chat.archiveSearch.trim().toLocaleLowerCase();
    const filtered = archived.filter(p => {
      const scopes = proposalScopes(p);
      return (chat.archiveCategory === "all" || p.category === chat.archiveCategory)
        && (!query || `${proposalTitle(p)} ${proposalDescription(p)} ${p.evidence} ${p.reason} ${archiveCategories[p.category]} ${scopes} ${p.target_name || ""} ${p.target_contact_id || id}`.toLocaleLowerCase().includes(query));
    });
    const filteredEmpty = !filtered.length;
    return `<div class="buddy-archive-view"><div class="buddy-archive-filters"><label><span>Search archive</span><input name="archive-search" type="search" value="${escape(chat.archiveSearch)}" placeholder="Search recommendations" /></label><label><span>Category</span><select name="archive-category" aria-label="Category">${[["all", "All categories"], ...Object.entries(archiveCategories)].map(([value, label]) => `<option value="${value}" ${chat.archiveCategory === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>${chat.archiveSearch || chat.archiveCategory !== "all" ? '<button type="button" class="text-button" data-buddy="clear-archive-filters">Clear filters</button>' : ""}</div>${filteredEmpty ? '<div class="buddy-archive buddy-empty"><h2>No matching recommendations</h2><p>Try a different search or category.</p></div>' : `<div class="buddy-archive" role="region" aria-label="Archived recommendations" tabindex="0"><table class="buddy-archive-table"><caption class="sr-only">Archived preference recommendations</caption><thead><tr><th scope="col">Recommendation</th><th scope="col">Related to</th><th scope="col">Category</th><th scope="col">Dates</th><th scope="col">Status / actions</th></tr></thead><tbody>${filtered.map(p => {
      const scopes = proposalScopes(p);
      const archivedAt = p.archived_at || p.created_at;
      return `<tr><td data-label="Recommendation"><strong>${escape(proposalTitle(p))}</strong><span>${escape(proposalDescription(p))}</span><details><summary>Evidence & history</summary><p>${escape(p.evidence)}</p><p>${escape(p.reason)}</p><p>Context: ${escape(scopes)}</p>${(p.history || [{ action: "archived", at: archivedAt }]).map(h => `<p>${escape(h.action)} · ${escape(new Date(h.at).toLocaleString("en-AU"))}</p>`).join("")}</details></td><td data-label="Related to">${p.target_contact_id ? `Contact: ${escape(p.target_name || p.target_contact_id)}` : `Your identity (${escape(id)})`}</td><td data-label="Category">${escape(archiveCategories[p.category])}</td><td data-label="Dates"><span>Created <time datetime="${escape(p.created_at)}">${escape(new Date(p.created_at).toLocaleDateString("en-AU"))}</time></span><span>Archived <time datetime="${escape(archivedAt)}">${escape(new Date(archivedAt).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" }))}</time></span></td><td data-label="Status / actions"><span>Archived</span><button type="button" data-restore="${escape(p.proposal_id)}" aria-label="Restore ${escape(proposalTitle(p))}" ${chat.busy ? "disabled" : ""}>Restore</button></td></tr>`;
    }).join("")}</tbody></table></div>`}</div>`;
  }

  async function connect() {
    try { chat.availability = await api<BuddyAvailability>("/ai-assistance"); }
    catch { chat.availability = { available: false, reason: "Buddy couldn't connect. Please try again." }; }
    draw();
  }
  function beginMissingInfo() {
    if (page !== "buddy" || !visible() || !chat.data || chat.busy || chat.loading || !missingStarts.has(id)) return;
    const request = missingStarts.get(id)!; missingStarts.delete(id);
    selectConversation(); chat.view = "chat";
    void send(request.questionId ? "Help me revisit the selected Missing Info question." : "Let's talk about my Missing Info. Start with the most useful question.", undefined, undefined, request);
  }
  async function initialize() {
    chat.loading = true; draw();
    try { await Promise.all([reload(true), connect()]); }
    catch (error) { chat.error = (error as Error).message; }
    finally { chat.loading = false; draw(); beginMissingInfo(); }
  }
  draw();
  if (!chat.data && !chat.loading) void initialize();
  else beginMissingInfo();
}
