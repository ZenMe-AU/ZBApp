# QFF Expert — Business Context

Current matching scope: **preferences only**, including Research discovery and IDT membership assessments. Personal attributes are excluded even when explicitly requested. Missing Info/Buddy remains broader. See the [13 December policy](./conditional-matching.md#current-matching-policy--13-december-2026) for examples and historical-test caveats.

Updated 11 December 2026. QFF Expert helps specialists discover compatible fixture identities, understand the evidence and investigate further through their digital twins.

## Implemented flow

```mermaid
flowchart LR
  Specialist["Domain specialist"]
  UI["QFF Expert UI<br/>Expert and Research"]
  Expert["Expert API"]
  Matcher["Matcher"]
  IDT["IDT representative"]
  Identity["Identity Repository<br/>Sources, Buddy and Missing Info"]
  QFF["QFF Repository<br/>Vector index, configurations and saved snapshots"]
  Lance["Existing QFF LanceDB<br/>expert_configurations and research snapshots"]
  Config["Expert-owned JSON<br/>Research manifests"]
  LLM["LLM providers"]
  Specialist <-->|"Criteria, minimum score and findings"| UI
  UI <-->|"Configuration, execution and results"| Expert
  Expert <-->|"Criteria, evidence and ignored attributes"| Matcher
  Identity -->|"Active likes, dislikes and goals"| Matcher
  QFF -->|"Semantic ordering"| Matcher
  Matcher -->|"Unanswered Expert conditions"| Identity
  Matcher <-->|"Fresh search assessment"| LLM
  Expert <-->|"Ask twin; narrow or enrich"| IDT
  Identity -->|"Research · likes, dislikes and goals"| IDT
  IDT <-->|"Grounded response and verification"| LLM
  Expert <-->|"Save and reopen research manifests"| Config
  Expert <-->|"Expert configuration CRUD; save and reopen research results"| QFF
  QFF <-->|"Persist and retrieve records"| Lance
  IDT -->|"Append history, questions and pending suggestions"| Identity
```

Expert has no direct LLM or Identity Repository dependency. Matcher handles discovery; IDT handles representation. Buddy remains the identity user's assistant inside Identity Repository, not an Expert agent.

## Expert and Research

| Workspace | Implemented behavior |
| --- | --- |
| Expert | Run saved matching criteria against all fixtures using required/optional conditions, evidence, score and coverage. Default view shows confirmed matches sorted by score descending. |
| Expert settings | **Min. match** beside the search/run controls defaults to 80%. The selected 0–100% minimum overrides percentage wording and is saved/restored per Expert in QFF Repository. |
| Save Expert | Save name, matching criteria and minimum score; no Type or separate Draft Agent action. Existing configurations and revision checks are preserved. Legacy JSON configurations are imported; see [Expert storage](./expert-storage.md). |
| Research discovery | Search replaces the dataset; Find more people unions candidates from another search. Expansion adds alternatives rather than enforcing every earlier narrowing condition. |
| Research narrowing | IDT evaluates revised criteria for current candidates. Confirmed contradictions exclude a candidate; unknown information is not promoted to a match. A failed check must remain unresolved; the current error-state defect is noted below. |
| Ask twin | Ask selected representatives for explanations and missing information. Enrichment does not automatically change membership or source facts. |
| Save research | Persist a named, versioned manifest and result snapshot; reopen completed steps and findings. Export is out of scope following clarification. |

The question uses a full-width, vertically resizable row. A compact control bar below contains the saved-Expert picker, Reset, Save Expert, inline progress or match count, Min. match and Search. Controls wrap on mobile. Progress disappears after completion. Technical diagnostics are available in the browser developer console under `[QFF Expert]`; users see concise recovery guidance when a search cannot be completed. New searches and re-entering Expert restore descending score order; manual column sorting is still available.

## Matching and learning

Match score is the weighted fraction of known applicable conditions that are fulfilled, with weight 1 per condition by default. It is not probability. Unknown optional conditions are excluded from the denominator, while coverage reports how much is known. Required failures or unknown required gates prevent a confirmed match, irrespective of the minimum.

Fresh searches use one query embedding and one batched AI assessment. Changing only the minimum score can reuse the last verified judgments for five minutes if all source data remains unchanged. Current semantic ranking does not remove fixture identities from consideration. Separate Ask twin/narrowing operations invoke IDT; these calls are not included in the one Matcher assessment count. Unverifiable responses remain failed checks.

Conditional Expert searches register unanswered conditions through Identity Repository's existing Missing Info/Buddy queue. Users discuss and approve changes in QFFIdentity. Search never directly approves facts. Updated sources are read on the next search, while the derived index refreshes asynchronously.

## Persistence and scope

| Owner | Data |
| --- | --- |
| Expert | Versioned research manifests; configuration API coordination |
| QFF Repository | Expert configurations, research result snapshots and derived vectors |
| Identity Repository | Profile, preferences, contacts, observations, Buddy memory/proposals/archive and Missing Info |
| Browser | Unsaved workspace state only |

All fixture identities and ordinary IDs are available. Production authorization and pairwise IDs are deferred. The current implementation is an interactive research tool, not an autonomous campaign planner or transaction executor.

Saved configurations can be viewed through the Expert picker or the Repository's configuration API. See [viewing the table](./expert-storage.md#viewing-the-table). Configurations are shared in this local fixture workspace; developer-console diagnostics do not provide an authorization boundary.

The 11 December review found that editing a question can leave previous results visible, and a later successful Research narrowing can clear an earlier failed check. These defects remain unresolved. The local services also reject overlapping searches with HTTP 409; test searches should not share an active demo server. See [runtime limits](../ARCHITECTURE_DIAGRAM.md#current-runtime-limits).

See [conditional matching](./conditional-matching.md), [saved research](./saved-research.md), [fixture results and limitations](./fixture-testing.md), and the [system architecture](../ARCHITECTURE_DIAGRAM.md).
