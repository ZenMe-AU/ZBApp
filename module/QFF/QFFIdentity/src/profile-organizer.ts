import { api } from "./api.ts";
import { keepDialogFocus } from "./dialogs.ts";
import type { ProfileSnapshot } from "../../IdentityRepository/src/contracts.ts";

type Preview = { token?: string; rows: { title: string; before: string; after: { title: string; text: string }[] }[] };

export function openOrganizer(id: string, snapshot: ProfileSnapshot, reload: () => Promise<void>) {
  const url = `/profiles/${encodeURIComponent(id)}/buddy/organize`;
  const dialog = document.createElement("dialog");
  dialog.className = "organizer";
  dialog.setAttribute("aria-labelledby", "organizer-title");
  dialog.innerHTML = `<h2 id="organizer-title">Profile Organizer</h2>
    <p role="status"></p><div tabindex="0"></div>
    <footer class="dialog-actions"><button>Cancel</button><button class="primary" hidden>Apply changes</button></footer>`;
  const output = dialog.querySelector("div")!;
  const status = dialog.querySelector("p")!;
  const [cancel, action] = dialog.querySelectorAll("button");
  let token: string | undefined;
  cancel.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  dialog.oncancel = e => { if (cancel.disabled) e.preventDefault(); };

  async function review() {
    action.hidden = true;
    status.textContent = "Buddy is reviewing your profile, recommendations and open questions…";
    status.className = "reviewing";
    try {
      const preview = await api<Preview>(url, "POST", { revision: snapshot.identity_revision }, undefined, 120000);
      if (!dialog.open) return;
      token = preview.token;
      status.textContent = token ? `Review ${preview.rows.length === 1 ? "1 change" : preview.rows.length + " changes"} before applying. New recommendations still need your approval.` : "Buddy found no changes to suggest.";
      for (const item of preview.rows) {
        const row = document.createElement("section");
        const heading = document.createElement("strong");
        heading.textContent = item.title;
        const before = document.createElement("p");
        before.textContent = item.before;
        row.append(heading, before);
        for (const change of item.after) {
          const title = document.createElement("strong");
          title.textContent = change.title;
          row.append(title, document.createTextNode(change.text));
        }
        output.append(row);
      }
      if (!token) cancel.textContent = "Close";
      action.hidden = !token;
      action.textContent = "Apply changes";
    } catch {
      status.textContent = "Buddy couldn’t finish the review. No changes were made.";
      action.hidden = false;
      action.textContent = "Try again";
    } finally {
      status.className = "";
    }
  }
  action.onclick = async () => {
    if (!token) return review();
    cancel.disabled = action.disabled = true;
    action.textContent = "Saving…";
    try {
      await api(url, "POST", { token });
      dialog.close();
      await reload();
    } catch {
      output.replaceChildren();
      status.textContent = "Couldn’t apply the full review. Reload your profile and check the latest changes.";
      action.hidden = true;
      cancel.disabled = false;
      cancel.textContent = "Close";
    }
  };
  document.body.append(dialog);
  keepDialogFocus(dialog);
  dialog.showModal();
  void review();
}
