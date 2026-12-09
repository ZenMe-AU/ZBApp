# Expert definitions and conditional matching

Implemented fixture workflow, 8 December 2026. This supplements the existing Research contracts; it does not replace saved Research or IDT.

## Findings from the previous implementation

The existing Matcher forwarded the full criteria and live identity sources in one batched model request. QFF Repository's vector search ranked all seven fixture identities and their sources; it did not assert a match or filter them out. The model returned categorical decisions only. There was no numeric threshold or per-condition score. The UI's Candidates filter included `insufficient_info` and errors, making an unconfirmed identity look like a returned match. The model could also mistake the specialist's own occupation for the target occupation, or current residence for intended purchase location. Exact quotation validation protects source ownership and text integrity, but alone cannot detect these semantic mistakes.

## Implemented flow

```mermaid
flowchart TD
  UI[Expert UI: select or edit a full agent definition] --> EF[Expert API: independent search]
  UI <--> DF[Expert API: definition JSON files]
  EF --> M[Matcher]
  M --> IR[Identity Repository: latest confirmed profile data]
  M --> EQ[Query embedding]
  EQ --> QR[QFF Repository: existing vector index]
  QR --> M
  M --> AI[One batched AI call: interpret conditions and evaluate identities]
  AI --> CODE[Validate owned quotations; compute gates, score and threshold]
  CODE --> RESULTS[Confirmed matches; unknown and excluded identities separately]
  RESULTS --> UI
  CODE --> MI[Identity Repository: existing Missing Info files and Buddy question queue]
  MI --> REC[QFF Identity: Recommendations and Missing Info]
  REC --> B[Discuss with Buddy]
  B --> APPROVAL[Existing reviewed preference or profile-update approval]
  APPROVAL --> IR
  IR --> CDC[Existing minute reconciliation and changed-source embedding worker]
  CDC --> QR
```

Buddy collects information with the user; IDT remains the representative queried through Expert's existing Ask twin flow. Neither role is merged with Matcher. Question ingestion does not write identity facts or launch a separate model per identity.

## Expert versus Research

- Expert is the default workspace. The main controls are a saved-agent picker, **New**, **Save Agent**, and a compact definition field matching the Run expert button height (40px desktop, 44px mobile). After a successful unsaved search, an inline save prompt remains available. The keyboard-accessible save dialog contains **Agent name**, **Purpose** and **Matching criteria**; it has no Type field or separate Draft Agent action. Purpose is optional for compatibility with existing definitions. Saving preserves failed inputs, uses existing revision checks, and does not run AI. Saved purpose is included as context before the explicit matching criteria when running an agent. Declining the prompt suppresses it for the same definition during the session; Save Agent remains available beside New.
- `POST /api/v1/experts/search` calls Matcher directly, without creating or running Research. A shared response adapter is reused by both services.
- Expert labels its table **Expert matches** and uses **Run expert**. Editing an agent’s purpose saves the reusable definition without invoking AI and clears results from the previous purpose. Research labels its table **Research findings**, keeps **Search / Find more / Narrow**, and exposes a collapsible **Research trail** of existing search and twin-question steps. Switching workspaces preserves each workspace’s draft and results.
- Existing Research search, expand, narrow, follow-up and versioned saved results remain available in the Research workspace. Its exploratory Candidates view retains unknowns. Expert's default Confirmed matches view contains only confirmed matches. Empty results say **No matching identities found.**
- Agent JSON files use Expert's existing atomic-file conventions in `func/.data/agents/<expert_id>.json`, overridable by `QFF_EXPERT_AGENTS_ROOT`. These files are ignored by Git. Version 1 fields: `expert_id`, `name`, optional `purpose`, `definition`, integer `revision`, creation/update timestamps. New UI saves omit `expert_type`; existing legacy `expert_type` metadata remains readable and is preserved on edit, without being displayed or required. This additive change needs no migration. Saves require `expected_revision`; conflicting edits return 409, identical retries do not create another version.
- The pre-existing `definitions` directory is for saved Research manifests. Dashboard `.agent.md` files describe fixture people and are not reused as expert personas. The repository did not contain an implemented general-purpose Expert Agent file format, so this additive JSON format follows Expert's storage architecture.

## Conditions, evidence and scoring

One model response supplies a shared plan (`target`, `interpretation`, conditions, required AND/OR expression) and each identity's condition assessments. Each condition has a label, required/optional classification, rationale, a natural question for the human, and an exact `definition_quote` linking it to the search definition. Missing or fabricated definition quotes are rejected. The condition detail table displays that quote. Unclear wording must be explained in the interpretation. The prompt distinguishes requester attributes, actual candidate intent and current residence, preserves negation and context, and requires all meaningful constraints to remain visible, including optional ones.

Each condition is `matched`, `not_matched` or `unknown`. On the model wire, `known_conditions` contains only assessed rows and `unknown_conditions` lists the remaining IDs. The adapter expands these into the existing public condition rows; an omitted or duplicated classification still fails. An explicitly all-unknown list may omit the empty known array. Source IDs are shortened to per-identity aliases for generation and restored before owned exact-quote validation; no source text is removed. Known results must quote a current source belonging to the assessed identity. Unknown does not mean dislike, contradiction or consent. Duplicate/foreign identity IDs, missing conditions and unverifiable quotes remain explicit errors; they never become non-matches. No second AI reviewer or automatic AI retry is used.

The code applies three-valued AND/OR logic:

- Any failed required AND condition prevents a match.
- A required expression that remains Unknown prevents a confirmed match.
- An OR expression passes when one alternative passes. For scoring, use the strongest viable alternative so incompatible alternatives do not penalize a valid audience.
- Optional Unknown conditions do not automatically exclude a person.

Default scoring policy:

`score = 100 × weighted matched conditions / weighted known conditions`

`coverage = 100 × weighted known conditions / weighted applicable conditions`

Unknowns are excluded from the score denominator but included in coverage. Unknown conditions belonging only to an unselected OR alternative do not create follow-up questions. For OR, applicable required conditions are those in the selected alternative. All optional conditions remain applicable. A score of 100% with 50% coverage is **not** a 100% probability of a match. The UI shows score, threshold, coverage, required gate, condition statuses, explanations and quotations. Final decisions use unrounded scores; display rounds to one decimal.

Settings (Matcher):

| Setting | Default | Purpose |
| --- | --- | --- |
| `MATCHER_DEFAULT_THRESHOLD` | `80` | Minimum score, after required gates pass |
| `MATCHER_REQUIRED_WEIGHT` | `1` | Positive weight for required conditions |
| `MATCHER_OPTIONAL_WEIGHT` | `1` | Positive weight for optional conditions |
| `MATCHER_STRONG_MATCH_THRESHOLD` | unset | Explicit definition of “strong matches” |

An explicit `70% match` or `90% match` overrides the default. Conflicting numeric thresholds are rejected. Percentage budgets/deposits are not interpreted as match thresholds. With no configured strong-match threshold, the service asks for a numeric percentage instead of inventing one. Conditions are limited to 12 and definitions to 6000 characters in this fixture implementation; invalid or oversized response structures fail visibly.

## Reusing interpretation without caching people

The Matcher keeps up to 64 validated condition plans in process memory, keyed by the exact complete definition. Only a complete, error-free evaluation populates this cache. Repeated searches send `supplied_plan` and require new assessments against freshly loaded sources; they do not regenerate the plan. Changed definitions create a new plan, and service restarts clear the cache. Returned plans are cloned so callers cannot mutate the retained plan. No identity facts, match results or approvals are cached here.

This reduces repeated output and stabilizes interpretation within the running process; it does not prove an ambiguous first interpretation is correct. `plan_cache_hit` is exposed alongside the existing timing metrics. DeepSeek uses temperature zero to reduce sampling variation, without claiming deterministic inference. The prompt explicitly prohibits treating another occupation as proof of non-student status, other hobbies as dislikes, or absent data as a contradiction.

## Missing Info and approved answers

Matcher registers Unknown conditions for non-disqualified identities through `POST /api/v1/profiles/{id}/missing-info/expert`. This reuses `{id}-missing-info.json`, original questions and `buddy_questions`, rather than introducing another recommendation store. Sparse profiles can still receive questions; they do not enter the confirmed results view. Confirmed required failures are not pursued.

The registration payload contains a definition hash and questions with condition labels, reasons and priority (required 2, optional 1). It does not contain inferred answers. Human wording is generated in the single matching call, so registration needs no per-question Buddy rewrite. The existing Dashboard ingestion endpoint still invokes its existing rewrite workflow. The Dashboard Question/Answer meaning remains unchanged: questions are requests; answers are approved profile facts, and resolutions cite those facts.

Repeated normalized questions, existing Buddy wording, and repeated definition/condition requests reuse the same original question. Sources and priorities are merged. Resolved questions are not reopened merely because an AI evaluation was uncertain. Existing questions are provided as deduplication context, never answer evidence. This is not a general semantic-equivalence engine: different paraphrases across unrelated definitions may still require the existing Missing Info organizer to merge them.

Recommendations renders a prioritized view of the same open questions, alongside existing preference/profile proposals. Discuss with Buddy opens the existing dedicated Missing Info conversation. Ordinary chats are not interrupted. Answers become existing reviewed proposals; only approval updates the confirmed profile. The existing post-approval Missing Info review resolves supported questions. An analysis failure does not undo the saved answer and remains visible through the existing notice. Failed question registration leaves valid search findings intact and adds an explicit retry warning.

Ownership is enforced by Identity Repository's existing folder and identity checks. Another person's authoritative files are not updated. Fixture guards remain; no new production privacy infrastructure was introduced.

## Embeddings and freshness

**QFF Repository owns LanceDB, not Matcher.** The existing reconciliation timer coalesces source changes approximately once per minute; SemanticDerivation reuses unchanged source hashes and embeds changed sources only. No database migration or full-index reset is required.

Matcher loads live confirmed evidence on every search, including unindexed/stale identities. At seven fixtures, semantic retrieval remains ranking-only; all live candidate sources go into the single evaluation call. This deliberately preserves recall while the index catches up. It is not a top-K retrieval implementation or a claim that keyword pruning is safe. Changed answers can affect matching before the next index refresh. The additive question metadata does not become embedding evidence.

## API additions and boundaries

- Expert: `GET/POST /v1/experts`, `GET /v1/experts/{expertId}`, `POST /v1/experts/search`.
- Matcher: existing `/v1/matches` additionally accepts `evaluation_mode: "conditions"` and `record_missing_info` (defaults true in conditional mode). Existing criteria-only clients retain their categorical contract.
- Conditional results add `plan`, per-row `evaluation`, `metrics` and optional `warnings`. Existing status names remain unchanged.
- Identity Repository: additive `/v1/profiles/{id}/missing-info/expert`, inside the same local fixture guard.
- No QFF Repository schema update. Existing Research snapshot validation remains unchanged; conditional execution data is not silently inserted into legacy saved Research snapshots.

Metrics distinguish repository retrieval, query embedding (including authentication), vector search, candidate/question context collection, AI evaluation, Missing Info recording, total duration, matching AI calls and embedding calls. The UI exposes them under Search interpretation & performance. Missing Info registration latency is included when enabled.

## Verification and remaining limits

Automated checks cover deterministic required/optional decisions, AND/OR, threshold overrides, owned quotations, empty confirmed results, one matching call, registration failure, question deduplication/priority, Buddy question → answer → approval → resolution, cross-owner isolation, Expert save/load/retry/conflict, and existing Research/IDT behavior. Browser checks use real local services and disposable synthetic repositories; AI responses there are deterministic stubs. A separate live-model check covers five synthetic positive, partial, negative, keyword-only and out-of-town-buyer examples.

The scoring policy is an explainable prototype, not a calibrated prediction. Natural-language interpretation and whether a quotation logically supports a condition remain model-dependent. An exact quote validator cannot prove semantic entailment. Ambiguous AND/OR intent and optional classification should be reviewed in the displayed interpretation. Semantic paraphrase deduplication, larger-corpus recall evaluation, candidate pruning, calibrated weights and durable background execution remain Research work. The original three-second target must be evaluated separately from the one-call constraint: richer condition output can take longer even with one call.

## Changed implementation areas

| Files | Purpose |
| --- | --- |
| `QFFMatcher/func/src/conditions.ts`, `conditions.test.ts` | Shared condition plan, three-valued AND/OR, owned quotation validation, deterministic scoring and focused tests |
| `QFFMatcher/func/src/contracts.ts`, `index.ts`, `provider.ts`, `retrieval.ts`, `missing-info.ts` | Additive evaluation mode, one-call output budget, timings, existing-question context and repository registration |
| `QFFExpert/func/src/agents.ts`, `agents.test.ts`, `index.ts` | Independent Expert definition JSON lifecycle and search endpoints |
| `QFFExpert/func/src/contracts.ts`, `research.ts`, `failure-reasons.ts` | Common validated Matcher adapter and clear failures without changing legacy Research persistence |
| `QFFExpert/ui/src/experts.ts`, `main.ts`, `style.css`, `browser-check.mjs` | Expert/Research workspaces, full definition editor, confirmed-only results, condition explanations, timings, browser verification |
| `IdentityRepository/src/missing-info.ts`, `index.ts`, `missing-info.test.ts` | Prepared-question batch ingestion, owned existing storage, deduplication, priority and Buddy approval verification |
| `QFFIdentity/src/question-recommendations.ts`, `buddy.ts`, `main.ts`, `style.css`, `missing-info-browser-check.mjs` | Question recommendations from the same queue, dedicated Buddy navigation, combined badge and responsive layout |

No fixture identity facts were edited for this task. Browser and write tests use temporary synthetic identities. Live fixture benchmarking disables question registration. Existing user changes, including the Daniel preference file, are preserved.

## Measured validation results

Final checks on 8 December 2026:

- **109 unit checks passed:** Matcher 17, Expert service 9, Identity Repository 81, Expert UI state 2.
- Matcher HTTP integration passed with one query embedding and one matching call.
- Expert Playwright suite uses real local services and temporary JSON/LanceDB: independent agent save/reload, conditional search, duplicate question registration, condition/source explanations, no-match results, desktop/mobile, legacy Research/IDT save/reopen, and fresh preference evaluation before embedding refresh. It additionally checks exact-definition plan reuse, a changed definition missing that cache, and current facts overriding a cached plan. Refresh embeds only the changed identity.
- QFF Identity Playwright suite passed: Recommendations question → dedicated Buddy conversation → reviewed approval → stored preference → resolved Missing Info; existing profile, contacts, chat, archive, feedback and responsive checks also passed.
- Builds passed for Matcher, Expert API/UI, Identity Repository and QFFIdentity. Existing AG Grid bundle-size warnings remain.
- `pnpm --dir module/QFF/QFFMatcher/func test:live` is an opt-in paid-provider check using five synthetic identities and no repository writes. Three one-call searches check required/optional matching, keyword-only uncertainty, occupation versus student status, residence versus purchase intent, changed facts with a reused plan, and two OR audiences. All final assertions passed. AI evaluation took **3.34, 2.84 and 3.04 seconds** in the final run.

Final live fixture measurements (seven identities, Azure embedding endpoint, DeepSeek Flash):

| Stage | Golf: new plan | Golf: reused plan | Property: new plan | Property: reused plan |
| --- | ---: | ---: | ---: | ---: |
| Repository retrieval | 52 ms | 41 ms | 49 ms | 29 ms |
| Query embedding including authentication | 1726 ms | 1370 ms | 1377 ms | 1446 ms |
| Vector search | 26 ms | 11 ms | 12 ms | 13 ms |
| Candidate/question context collection | 10 ms | 9 ms | 9 ms | 9 ms |
| AI matching | 2146 ms | 1778 ms | 3738 ms | 2959 ms |
| Total | **3960 ms** | **3210 ms** | **5184 ms** | **4456 ms** |
| Matching AI calls | **1** | **1** | **1** | **1** |
| Validation failures | 0 | 0 | 0 | 0 |

Golf found Daniel and kept six unknowns separate. The property definition returned zero confirmed matches and seven unknowns. No person was forced into confirmed results. Compared with the previous richer-condition measurements (5.73 seconds golf, 10.23 seconds property), the new-plan totals fell by approximately **31% and 49%**. These are individual local observations, not controlled latency percentiles. Earlier simpler categorical searches measured 2.69–3.78 seconds; **a consistent three-second end-to-end target is still not achieved**, particularly for complex criteria. Query embedding/authentication alone took 1.37–1.73 seconds in this run.

After restarting the existing Matcher and Expert hosts with the latest builds, the running Matcher HTTP endpoint also passed two golf searches: **3.51 seconds** with a new plan and **2.92 seconds** with the reused plan; both returned Daniel, six unknowns, no errors and exactly one matching call. Expert UI and API health checks returned HTTP 200.

Question recording was disabled for live-fixture benchmarks to avoid adding test requests to users' queues. Real question writes, retries and Buddy approval were exercised against disposable repositories in the browser tests. The application measures recording latency separately when enabled.

## Remaining limits and future experiments

The requested basic fixture workflow is implemented; it is not a calibrated matching model. Exact quotations prove provenance, not semantic entailment. The live regression check initially exposed an unsupported inference that a graphic designer could not be a student; the prompt was strengthened and the final regression cases passed. Earlier compact responses duplicated unknown rows across two fields; the wire protocol now separates `known_conditions` from unknown IDs. Missing or conflicting classifications remain visible failures, without silently guessing a repair or invoking another model.

The first interpretation of ambiguous prose can still vary and misclassify a condition as required or optional. Definition quotations and a visible AND/OR plan make that reviewable; process-local plan reuse prevents it changing on every repeat but cannot correct a mistaken first interpretation. Restarting the service or editing the definition permits a new interpretation. These tests do not establish statistical accuracy or recall guarantees.

Future research can cover a broader labeled corpus, explicit condition editing/confirmation, semantic duplicate detection across unrelated definitions, calibrated weights, and measured context/retrieval reduction that preserves contradictory and newly changed evidence. None of those require reverting to per-identity AI calls or conflating Expert, IDT and Buddy.

## Diverse fixture verification

See [fixture scenarios and measured results](./fixture-testing.md) for the enriched identity profiles, live 50%/80%/100% matching matrix, saving changes and regression checks. Export was explicitly excluded after clarification; Research retains its existing working features.

## User-selected match percentage (9 December 2026)

Expert has one compact **Min. match** numeric control between the criteria field and Run expert. On mobile, the criteria field occupies its own row, with Min. match and Run expert below it. It starts at 80, accepts whole numbers from 0 to 100, and remembers the preference in this browser. Changing it clears stale findings/progress; Run expert evaluates current information using the selected minimum. It is a browser setting shared across agents, not a new agent type or a separate configuration screen.

Expert forwards optional numeric `match_threshold` to Matcher. Both request parsers validate the range. In conditional mode this explicit value overrides percentage wording in the criteria; callers omitting it retain the existing text/environment/default behavior. Mandatory failures and unknown required facts still prevent a confirmed match even at 0%. No extra model call or persistence migration is required. The browser check verifies a source-derived 50% score matches at 50 and fails at 80 through the complete service chain, plus reload persistence and invalid input.
