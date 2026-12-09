# Expert fixture research API — first vertical slice

Implemented 2026-12-07; saved research added 2026-12-08. This specifies the fixture implementation of the [agreed architecture](../design-architecture.md). Persistence contracts are detailed in [saved research](../saved-research.md).

## Service boundaries

The UI calls Expert only. Expert calls Matcher for discovery and IDT for follow-up/narrowing. It never reads Identity Repository, identity files or LanceDB. Neither request writes identity, Buddy or external observation records. All endpoints require the existing local fixture mode, with ordinary string identity IDs and no security filtering.

### POST `/api/v1/research/search`

Request: `{ "criteria": "Find people who enjoy hiking" }` (nonblank, up to 6000 characters).

Expert forwards the criteria unchanged to Matcher `/api/v1/matches`. No extra translation model call or invented scoring threshold is introduced. All Matcher categories are projected into findings, including non-matches, gaps and failures. Duplicate IDs, inconsistent counts, mismatched criteria and invalid upstream payloads fail the request rather than replacing the dataset.

### POST `/api/v1/research/query`

Request: `{ "identity_ids": ["DM", "ET"], "criteria": "Enjoys hiking", "question": "What recorded preferences support this?" }`.

IDs must be unique, safe fixture IDs. Criteria and question are nonblank, each up to 6000 characters. Expert sends each ID to IDT `/api/v1/twin/{identityId}/research` with `{ criteria, question }`. Two workers query all requested IDs, preserving request order. An individual failure becomes an error finding; other answers still return. Returned identities must match the requested ID.

IDT's research endpoint reads fresh profile, preference and external observation sources with `include_profile=1`. It uses a separate research prompt and structured assessment, sharing the existing provider, source adapter, local guard and per-identity busy guard. Owner-preview `/query` behavior is unchanged. Research treats all supplied fixture data as available; it does not introduce owner grants or production privacy infrastructure. Matcher summaries are displayed alongside findings but are **not** supplied as established facts to IDT.

Both model generation and independent review must approve source support. Match/non-match require exact source citations; insufficient information requires a concrete gap. Observations retain source identity and date and must stay attributed/unverified. The model is instructed to classify the criteria separately from answering the question.

### Response

Both operations return:

```json
{
  "request_id": "request-id",
  "complete": true,
  "total_identities": 1,
  "findings": [{
    "identity_id": "DM",
    "display_name": "Example fixture",
    "origin": "idt",
    "criteria": "Enjoys hiking",
    "question": "What recorded preferences support this?",
    "status": "match",
    "summary": "Their recorded preference supports hiking.",
    "evidence": [{ "source_id": "preference:example", "quote": "Enjoys hiking.", "kind": "preference" }],
    "unknowns": [],
    "revision": "source-revision",
    "input_revision": "observation-revision",
    "observed_at": "2026-12-07T00:00:00Z"
  }]
}
```

Statuses: `match`, `no_match`, `insufficient_info`, `error`. An error is never a negative finding. Error findings omit source revisions and contain sanitized messages. Known Matcher/IDT failure reasons are preserved as public explanations (evidence validation/review, timeout, provider rejection or size limits); unknown upstream messages are not forwarded. The UI lists each failed identity and its reason below the completion status and in its detail panel. Saved findings retain that explanation. `complete` means every requested identity was evaluated successfully; information gaps are successful evaluations, not service failures. Request IDs identify responses and are retained with completed steps when the specialist saves a snapshot. `GET /api/v1/health` only confirms the Expert handler is running, not downstream AI availability.

## Iterative dataset behavior

The browser maintains a presentation of the service results, one row per identity. Each row retains criterion-specific findings and source timestamps/revisions for inspection.

- **New search:** replace the dataset after a successful response. Partial responses include explicit failed rows. A request-level failure retains the entire previous dataset.
- **Find more people:** search the whole repository again and union new matches into the existing list. Repeated IDs are merged, with all findings preserved. A non-match for the new alternative does not erase an earlier match for different criteria. An already excluded identity is reactivated only by a confirmed new match, not an unanswered new criterion. This action deliberately adds alternatives; it does not enforce previous narrowing criteria on new discoveries.
- **Narrow current candidates:** query IDT for all currently non-excluded rows with the revised criteria. Confirmed contradictions leave the candidate view but remain in “All reviewed identities”. Missing information stays visible. Meeting a new condition does not resolve an earlier unknown; narrowing does not promote previously uncertain/error rows to confirmed matches. Run a fresh search with the complete criteria to resolve those cases.
- **Ask selected twins:** enrich selected rows without changing candidate membership. The latest successful twin answer appears in its own table column. The detail panel keeps all answers and their criteria.
- **Failed follow-up:** keep the previous decision and answer, mark the failed check visibly, and retain its error in history. Manual retry is another request; there is no automatic paid retry.
- **Table filter:** display-only; does not invoke matching or IDT. Missing information and failed checks have separate filters.

These are explicit prototype choices, not an autonomous Expert planner. The specialist chooses discovery versus narrowing versus enrichment.

## Runtime and limits

Expert API: `127.0.0.1:7191`; UI: `127.0.0.1:5191`. The Vite proxy sends only `/api` to Expert. Provider credentials remain in ignored Matcher/IDT backend settings; Expert needs only service URLs.

One research operation per Expert process; a concurrent request receives 409. Requests are capped at 256 KiB and upstream responses at 8 MiB; limits fail explicitly instead of silently truncating identities. Upstream calls time out after ten minutes. This synchronous local prototype has no durable job, server-reported progress percentage, cancellation or multi-process coordination; the UI displays a labelled elapsed-time estimate capped at 90% until the response arrives, alongside elapsed time. Only a completed response reaches 100%; failures stop the indicator. Closing/reloading the page does not cancel server AI work and loses unsaved changes; previously saved snapshots remain available. Large searches need a durable execution design before production use.

Manual Save persists Expert-owned definition JSON and completed-step/result snapshots through QFF Repository. The dedicated LanceDB table does not alter canonical model tables. See [saved research](../saved-research.md) for the separate 8 MiB save limit and API contracts. No export, template, chart, new provider integration or automatic identity write is included.

## Verification

Unit tests cover service boundaries, malformed upstream responses, identity binding, partial failure, evidence validation and list update semantics. `ui/browser-check.mjs` runs real UI, Expert, Matcher, IDT and Identity Repository hosts against disposable synthetic JSON and a synthetic AI provider. It checks discovery, follow-up, narrowing, expansion, errors, browser boundaries, desktop/mobile layout, versioned saving/reloading/reopening, lost-response retry deduplication and unchanged source/Buddy files. Persistence tests cover revision conflicts, interrupted publication and invalid/cross-definition snapshots. Model semantics still require live scenario evaluation; passing deterministic tests is not a claim of matching accuracy.

## Conditional Expert workflow (implemented 8 December 2026)

See [Expert definitions and conditional matching](../conditional-matching.md) for the independent Expert agent workspace, additive APIs, required/optional gates, scoring and thresholds, existing Missing Info/Buddy integration, persistence and verification. This supersedes earlier statements that Expert definitions or conditional evaluation are only planned. Legacy Research remains separate and backward compatible. QFF Repository continues to own the embedding index.
