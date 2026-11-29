/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */
import { api } from "./api.ts";
import { confirmAction } from "./dialogs.ts";
import { validateForm, clearFieldError } from "./forms.ts";
import type { ContactSnapshot, Identity } from "../../IdentityRepository/src/contracts.ts";
const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function renderContacts(container: HTMLElement, ownerId: string, onDirty: (dirty: boolean) => void) {
  let contacts: ContactSnapshot[] = [], selected: ContactSnapshot | undefined, draft: Partial<Identity> | undefined;
  let contactId = "", dirty = false, busy = false, error = "", notice = "", loading = true;
  const changed = new Set<string>();
  const path = `/profiles/${encodeURIComponent(ownerId)}/contacts`;
  const token = crypto.randomUUID();
  container.dataset.contactsToken = token;
  const visible = () => container.dataset.view === "contacts" && container.dataset.contactsToken === token;
  const mark = (value: boolean) => { dirty = value; if (!value) changed.clear(); if (visible()) onDirty(value); };
  const leave = async () => !dirty || await confirmAction({ title: "Discard unsaved contact changes?", message: "Your saved contact will stay unchanged.", danger: true });
  const detailRow = (d: { label: string; value: string }, index: number) => `<div class="contact-detail" data-detail="${index}"><label>Label<input name="detail-label" maxlength="120" required value="${escape(d.label)}" /></label><label>Information<textarea aria-label="Information" name="detail-value" maxlength="4000" required rows="2">${escape(d.value)}</textarea></label><button type="button" data-remove-detail="${index}" aria-label="Remove detail ${index + 1}">×</button></div>`;
  function draw() {
    if (!visible()) return;
    container.innerHTML = `<section class="contacts-workspace" aria-label="Contacts"><div class="buddy-review-heading"><p>What you know about people. These notes belong to your profile.</p><button type="button" class="primary" data-contact-new ${busy || loading ? "disabled" : ""}>Add contact</button></div>
      ${error ? `<p class="buddy-error" role="alert">${escape(error)} <button type="button" data-contact-reload ${busy ? "disabled" : ""}>Reload latest & keep draft</button></p>` : ""}${notice ? `<p role="status">${escape(notice)}</p>` : ""}
      ${loading ? '<p role="status">Loading contacts…</p>' : `<div class="contacts-layout"><div class="contacts-list" role="region" aria-label="Saved contacts">${contacts.length ? contacts.map(c => `<button type="button" data-contact="${escape(c.contact_id)}" aria-pressed="${selected?.contact_id === c.contact_id}" ${busy ? "disabled" : ""}><strong>${escape(c.identity.name || c.contact_id)}</strong><span>${escape(c.identity.location || c.contact_id)}</span></button>`).join("") : '<p>No contacts yet. Add only the information you want to keep.</p>'}</div>
      <div class="contact-editor">${draft ? `<form id="contact-form" novalidate><fieldset ${busy ? "disabled" : ""}><legend>${selected ? "Edit contact" : "New contact"}</legend><div class="contact-fields"><label>Name<input name="name" maxlength="200" required value="${escape(draft.name)}" /></label>${!selected ? `<label>Contact ID (optional)<input name="contact-id" maxlength="120" value="${escape(contactId)}" /><small>Use the identity ID if known; otherwise leave blank to use the name as the folder ID.</small></label>` : `<p>Contact ID: ${escape(selected.contact_id)}</p>`}
      ${["age", "gender", "location", "occupation"].map(key => `<label>${key[0].toUpperCase() + key.slice(1)}<input name="${key}" ${key === "age" ? 'type="number" min="0" max="150" step="1"' : 'maxlength="200"'} value="${escape(draft![key as keyof Identity])}" /></label>`).join("")}<label class="contact-summary">Notes<textarea aria-label="Notes" name="summary" rows="4" maxlength="4000">${escape(draft.summary)}</textarea></label></div>
      <div class="contact-details"><h3>Additional details</h3>${(draft.details ?? []).map(detailRow).join("")}<button type="button" data-add-detail ${(draft.details?.length || 0) >= 50 ? "disabled" : ""}>Add detail</button></div>
      <div class="dialog-actions"><button type="button" data-contact-cancel>Cancel</button><button type="submit" class="primary">${busy ? "Saving…" : "Save contact"}</button></div></fieldset></form>
      ${selected ? `<section class="contact-preferences" aria-label="Contact preferences"><h3>Saved preferences</h3>${selected.preferences.filter(p => !p.superseded_by).map(p => `<article><strong>${escape(p.keyword)}</strong><p>${escape(p.definition)}</p></article>`).join("") || '<p>No approved preferences for this contact yet.</p>'}<p>Tell Buddy about ${escape(selected.identity.name || selected.contact_id)} to propose an addition or correction, then review it in Recommendations.</p></section>` : ""}` : '<p>Select a contact to view or edit their information.</p>'}</div></div>`}</section>`;
    const host = container.querySelector<HTMLElement>(".contacts-workspace")!;
    host.addEventListener("input", event => {
      const input = event.target as HTMLInputElement;
      if (!draft) return;
      clearFieldError(input);
      const row = input.closest<HTMLElement>("[data-detail]");
      if (row) {
        const detail = draft.details![Number(row.dataset.detail)];
        if (input.name === "detail-label") detail.label = input.value; else detail.value = input.value;
      } else if (input.name === "contact-id") contactId = input.value;
      else if (input.name === "age") draft.age = input.value ? Number(input.value) : undefined;
      else (draft as Record<string, unknown>)[input.name] = input.value;
      changed.add(row ? "details" : input.name);
      mark(true); notice = "";
    });
    host.addEventListener("click", async event => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
      if (!button || busy) return;
      if (button.hasAttribute("data-contact-reload")) {
        busy = true; draw();
        try {
          contacts = (await api<{ contacts: ContactSnapshot[] }>(path)).contacts;
          if (selected) {
            selected = contacts.find(c => c.contact_id === selected!.contact_id);
            if (selected) draft = { ...structuredClone(selected.identity), ...Object.fromEntries([...changed].map(key => [key, draft![key as keyof Identity]])) };
          }
          error = ""; notice = "Latest contacts loaded. Review your draft before saving.";
        } catch (e) { error = (e as Error).message; }
        finally { busy = false; draw(); }
      }
      else if (button.hasAttribute("data-add-detail")) { (draft!.details ??= []).push({ label: "", value: "" }); changed.add("details"); mark(true); draw(); container.querySelectorAll<HTMLInputElement>('[name="detail-label"]').item(draft!.details!.length - 1)?.focus(); }
      else if (button.dataset.removeDetail !== undefined) { draft!.details!.splice(Number(button.dataset.removeDetail), 1); changed.add("details"); mark(true); draw(); }
      else if (button.hasAttribute("data-contact-new") || button.dataset.contact || button.hasAttribute("data-contact-cancel")) {
        if (!await leave()) return;
        selected = contacts.find(c => c.contact_id === button.dataset.contact);
        draft = selected ? structuredClone(selected.identity) : button.hasAttribute("data-contact-new") ? { name: "", details: [] } : undefined;
        contactId = ""; error = ""; notice = ""; mark(false); draw();
        container.querySelector<HTMLInputElement>('[name="name"]')?.focus();
      }
    });
    host.addEventListener("submit", async event => {
      event.preventDefault();
      if (busy || !draft || !validateForm(event.target as HTMLFormElement)) return;
      const identity: Record<string, unknown> = Object.fromEntries(["name", "age", "gender", "location", "occupation", "summary"].map(key => [key, draft![key as keyof Identity] ?? null]));
      identity.details = (draft.details ?? []).map(d => ({ label: d.label.trim(), value: d.value.trim() }));
      busy = true; error = ""; draw();
      try {
        const saved = await api<ContactSnapshot>(selected ? `${path}/${encodeURIComponent(selected.contact_id)}` : path, selected ? "PATCH" : "POST", selected ? identity : { identity, ...(contactId.trim() ? { contact_id: contactId.trim() } : {}) }, selected?.identity_revision);
        contacts = [...contacts.filter(c => c.contact_id !== saved.contact_id), saved].sort((a,b) => (a.identity.name || "").localeCompare(b.identity.name || ""));
        selected = saved; draft = structuredClone(saved.identity); mark(false); notice = "Contact saved.";
      } catch (e) { error = (e as Error).message; }
      finally { busy = false; draw(); }
    });
  }
  draw();
  void api<{ contacts: ContactSnapshot[] }>(path).then(result => { contacts = result.contacts; }).catch(e => { error = e.message; }).finally(() => { loading = false; draw(); });
}
