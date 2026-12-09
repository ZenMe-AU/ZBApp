import { api } from './api.ts';
import type { MissingInfoRow } from '../../IdentityRepository/src/missing-info.ts';
// A view of the existing Missing Info queue, not a second recommendation store.
export function renderQuestionRecommendations(host: HTMLElement, id: string, discuss: (question: string) => void, openMissing: () => void) {
  host.className = 'question-recommendations';
  const status = document.createElement('p'); status.setAttribute('role', 'status'); status.textContent = 'Loading questions…'; host.append(status);
  void api<{ rows: MissingInfoRow[]; total: number }>(`/profiles/${encodeURIComponent(id)}/missing-info/questions?status=open&limit=3&sort=priority`).then(data => {
    if (!host.isConnected) return;
    host.replaceChildren(); if (!data.total) { host.hidden = true; return; }
    const heading = document.createElement('h2'); heading.textContent = 'Questions to discuss'; host.append(heading);
    for (const q of data.rows) {
      const row = document.createElement('div'), question = document.createElement('p'), button = document.createElement('button');
      row.className = 'question-recommendation'; question.textContent = q.question;
      button.type = 'button'; button.textContent = 'Discuss with Buddy'; button.addEventListener('click', () => discuss(q.id));
      row.append(question, button); host.append(row);
    }
    const all = document.createElement('button'); all.type = 'button'; all.className = 'text-button'; all.textContent = `View Missing Info (${data.total})`; all.addEventListener('click', openMissing); host.append(all);
  }).catch(() => { if (host.isConnected) status.textContent = 'Questions could not be loaded. Open Missing Info to retry.'; });
}
