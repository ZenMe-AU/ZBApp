import type { ResearchResult } from '../../func/src/contracts.ts';
export interface UsageRun { id: string; at: string; complete: boolean; metrics: Record<string, number> }
const key = 'qff-expert-usage-v1';
export function addUsage(runs: UsageRun[], result: ResearchResult): UsageRun[] {
  if (runs.some(r => r.id === result.request_id)) return runs;
  return [...runs, { id: result.request_id, at: new Date().toISOString(), complete: result.complete, metrics: result.metrics ?? {} }].slice(-500);
}
export function setupUsage(button: HTMLButtonElement) {
  let runs: UsageRun[] = [];
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(saved)) runs = saved.filter(r => r && typeof r.id === 'string' && typeof r.at === 'string'
      && typeof r.complete === 'boolean' && r.metrics && typeof r.metrics === 'object'
      && Object.values(r.metrics).every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0)).slice(-500);
  } catch { /* Usage remains available in memory when browser storage is disabled. */ }
  const dialog = document.createElement('dialog'); dialog.className = 'info-dialog'; dialog.setAttribute('aria-label', 'AI usage'); document.body.append(dialog);
  function render() {
    dialog.replaceChildren();
    const title = document.createElement('h2'); title.textContent = 'AI usage'; dialog.append(title);
    const close = document.createElement('button'); close.textContent = 'Close'; close.onclick = () => dialog.close(); dialog.append(close);
    const line = (text: string) => { const p = document.createElement('p'); p.textContent = text; dialog.append(p); };
    const latest = runs.at(-1)?.metrics;
    const number = (n?: number) => n === undefined ? 'Not reported' : n.toLocaleString('en-US');
    const cost = (m?: Record<string, number>) => m?.cost_min_usd === undefined ? 'Unavailable' : `US$ ${m.cost_min_usd.toFixed(6)}–${m.cost_max_usd.toFixed(6)}`;
    line(`Last run · Input ${number(latest?.prompt_tokens)} · Output ${number(latest?.completion_tokens)} · Total ${number(latest?.total_tokens)}`);
    line(`Estimated model cost: ${cost(latest)}. Priced calls: ${number(latest?.priced_calls)} of ${number(latest?.ai_calls)}.`);
    const completed = runs.filter(r => r.complete), total: Record<string, number> = {};
    for (const r of completed) for (const [k, v] of Object.entries(r.metrics)) total[k] = (total[k] ?? 0) + v;
    line(`Completed runs on this browser: ${completed.length}. Reported tokens: ${number(total.total_tokens)}. Estimated model cost: ${cost(total)}.`);
    line('Estimates cover priced language-model calls only. Embeddings and unreported calls are excluded. Ranges reflect cache and tariff differences; this is not an account bill. Up to 500 runs are retained on this browser.');
    const list = document.createElement('ol');
    for (const r of [...runs].reverse()) { const item = document.createElement('li'); item.textContent = `${new Date(r.at).toLocaleString()} · ${r.complete ? 'Complete' : 'Incomplete'} · ${number(r.metrics.total_tokens)} tokens · ${cost(r.metrics)}`; list.append(item); }
    dialog.append(list);
  }
  button.onclick = () => { render(); dialog.showModal(); };
  dialog.addEventListener('close', () => button.focus());
  return { record(result: ResearchResult) { runs = addUsage(runs, result); try { localStorage.setItem(key, JSON.stringify(runs)); } catch { /* Keep current session totals. */ } } };
}
