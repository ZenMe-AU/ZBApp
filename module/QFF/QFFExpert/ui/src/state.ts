import type { Finding, FindingStatus } from '../../func/src/contracts.ts';
export type Operation = 'search' | 'expand' | 'narrow' | 'ask';
export interface ResearchRow { identity_id: string; display_name: string; status: FindingStatus; summary: string; unknowns: string[]; findings: Finding[]; twin_reply?: string; error?: string }
export function updateRows(previous: ResearchRow[], findings: Finding[], operation: Operation): ResearchRow[] {
  const rows = new Map((operation === 'search' ? [] : previous).map(r => [r.identity_id, r]));
  for (const finding of findings) {
    const old = rows.get(finding.identity_id);
    // A new condition cannot resolve an earlier unknown condition. A fresh search can re-evaluate it.
    const keepDecision = old && (finding.status === 'error' || operation === 'ask'
      || (operation === 'narrow' && finding.status === 'match' && ['insufficient_info', 'error'].includes(old.status))
      || (operation === 'expand' && finding.status !== 'match'));
    rows.set(finding.identity_id, {
      identity_id: finding.identity_id, display_name: finding.status === 'error' && old ? old.display_name : finding.display_name,
      status: keepDecision ? old.status : finding.status,
      summary: keepDecision ? old.summary : finding.summary,
      unknowns: keepDecision ? old.unknowns : finding.unknowns,
      findings: [...(old?.findings || []), finding],
      twin_reply: finding.origin === 'idt' && finding.status !== 'error' ? finding.summary : old?.twin_reply,
      ...(finding.status === 'error' ? { error: finding.summary } : {}),
    });
  }
  return [...rows.values()];
}
export const currentCandidates = (rows: ResearchRow[]) => rows.filter(r => r.status !== 'no_match');
export const statusLabel: Record<FindingStatus, string> = { match: 'Match', no_match: 'Not a match', insufficient_info: 'Missing info', error: 'Failed' };
