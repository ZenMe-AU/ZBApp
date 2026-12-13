# QFF Expert — Iterative Fixture Search Architecture

Current matching scope: **preferences only**, including Research discovery and IDT membership assessments. Personal attributes are excluded even when explicitly requested. Missing Info/Buddy remains broader. See the [13 December policy](./conditional-matching.md#current-matching-policy--13-december-2026) for examples and historical-test caveats.

Status: agreed business workflow, originally documented 2026-12-07; current boundaries reconciled 2026-12-10. Expert UI/service integration with Matcher and IDT and manual versioned research saving are implemented; see the [API contract](./func/api-specification.md) and [storage design](./saved-research.md). This document records the agreed workflow; it does not approve unspecified API contracts or storage schemas.

## Scope and authority

This design supersedes earlier Expert documentation that made specialist authorization, pairwise IDs, anonymized-only results, or cross-identity aggregation prohibitions prerequisites for fixture research. All repository fixture identities are candidates. Use ordinary fixture identity IDs; no security filtering or pairwise-ID mapping is required for this workflow. Production access controls are a separate future design.

Keep the established service boundaries: Expert UI calls Expert Func; Expert Func calls Matcher and IDT; Matcher reads Identity Repository and QFF Repository through their APIs; IDT reads Identity Repository. Expert does not directly read identity files, Identity Repository, or LanceDB. Existing local-fixture runtime guards remain unchanged by this documentation.

## Agreed workflow

1. The specialist defines a search in QFF Expert UI.
2. QFF Expert packages the criteria as a matching request and sends it to the QFFMatcher service.
3. Matcher compares the request with all identities in Identity Repository, using QFF-owned derived matching information where appropriate.
4. Matcher returns matching fixture identity IDs and a short matching summary. The first fixture implementation uses AI judgment of saved evidence, selected by the user after workflow review. Conditional Expert scoring, required/optional gates and user-selected thresholds are implemented; canonical ontology scoring remains a separate future design.
5. Expert uses the IDs, criteria and summaries to query the corresponding IDTs for more information as needed.
6. Expert presents the findings as a dataset in an AG Grid table.
7. The specialist supplies new criteria. Expert can query the current candidates' IDTs and update or narrow the list, or issue further matching requests to discover additional candidates and expand the list.

A search can start broad and narrow to a few identities, or start small and grow. A result set is not a fixed one-time batch. A criterion change is not merely a client-side table filter: it may require new Matcher or IDT work.

## Architecture

The arrows below are calls/dependencies; responses are described in the sequence diagram.

```mermaid
flowchart LR
  Specialist["Specialist"] --> UI["QFF Expert UI"]
  UI --> Expert["QFF Expert Func"]
  Expert --> Matcher["QFFMatcher service"]
  Matcher --> Identity["Identity Repository"]
  Matcher --> QFF["QFF Repository"]
  Expert --> IDT["IDT"]
  IDT --> Identity
  Expert --> Definitions["Expert-owned definition JSON store"]
  Expert --> QFF
  QFF --> Lance["LanceDB"]
  Matcher --> LLM["LLM provider"]
  Matcher --> Embedding["Embedding provider"]
  IDT --> LLM
```

```mermaid
sequenceDiagram
  actor Specialist
  participant UI as Expert UI
  participant Expert as Expert Func
  participant Matcher as Matcher service
  participant Repo as Identity Repository
  participant IDT
  Specialist->>UI: Define search criteria
  UI->>Expert: Search definition and execution request
  Expert->>Matcher: Packaged matching request
  Matcher->>Repo: Read all fixture identities for comparison
  Note over Matcher: Compare criteria with identity data and QFF-derived matching information
  Matcher-->>Expert: Matching identity IDs and short summary
  opt More information is needed
    Expert->>IDT: Identity ID, questions, criteria and matching context
    IDT->>Repo: Read current identity and observation sources
    IDT-->>Expert: Grounded findings and information gaps
  end
  Expert-->>UI: Findings dataset
  UI-->>Specialist: AG Grid table
  loop Specialist revises criteria
    Specialist->>UI: New criteria
    UI->>Expert: Refine research
    alt Enrich or narrow current candidates
      Expert->>IDT: Follow-up questions for candidate identities
      IDT-->>Expert: Further findings and gaps
    else Discover or expand candidates
      Expert->>Matcher: New matching request across repository identities
      Matcher-->>Expert: Matching IDs and summary
      opt More information is needed
        Expert->>IDT: Questions for the returned identities
        IDT-->>Expert: Findings and gaps
      end
    end
    Expert-->>UI: Updated dataset and candidate list
    UI-->>Specialist: Updated AG Grid table
  end
```

The sequence describes logical responsibilities, not synchronous execution, one HTTP request, a queue, or a prescribed number of LLM calls.

## Responsibilities and data ownership

| Component | Responsibility |
| --- | --- |
| Expert UI | Capture initial/revised criteria and show the resulting dataset in AG Grid. |
| Expert Func | Package matching requests, coordinate discovery and IDT follow-ups, and assemble/update findings. |
| Matcher service | Compare requests against all fixture identities; return matching IDs and a short summary. |
| IDT | Represent one identity using current source information; answer follow-up questions without treating matching hypotheses as confirmed facts. |
| Identity Repository | Own identity source records and separately attributed external observations; provide source data to Matcher and IDT. Buddy remains here. |
| QFF Repository | Own canonical/derived matching information and provide the persistence boundary for Expert analytical results in LanceDB. |
| Expert definition store | Expert-owned JSON manifests for named research and version references. |

Searching, matching and refining findings do not themselves authorize edits to identity preferences, Buddy memory, or external observation records.

## Definition, Execution and result dataset

The fixture implementation uses the following small contracts, detailed in [saved research](./saved-research.md):

- **Definition:** Expert-owned JSON manifest containing the research name and immutable version references. Each reference includes the version's current criteria and completed step count.
- **Execution:** An ordered completed search, expansion, narrowing or twin-query step, retaining criteria, question, request ID, completion time and the service result. Steps are stored inside a saved snapshot; there is no separate queued/durable execution service.
- **Result dataset:** Findings and source evidence stored with those steps in QFF Repository's dedicated LanceDB snapshot table. The UI replays the same merge rules to reconstruct one row per identity without calling AI.

Saving is explicit. Reopening an older version and continuing creates a new version when saved; previous snapshots remain unchanged. Unsaved edits and in-flight work are not recoverable after reload. Production retention, export and background job execution remain outside this slice.

## Implementation status

| Area | Current evidence |
| --- | --- |
| Expert UI / Func | Fixture search, IDT follow-up/narrowing, candidate expansion and AG Grid findings implemented. Named, versioned snapshots preserve completed steps and findings across reloads. |
| Matcher | Customer UI starter; the [first fixture API](../QFFMatcher/func/README.md) ranks all fixtures using QFF embeddings, then evaluates their live active preferences in one AI call with exact-citation validation in code. It separates matches, non-matches, gaps and failures. Canonical matching and match transaction persistence remain planned. |
| IDT | Fixture twin metadata and conversational query API, source citations and unknowns are implemented. The owner preview remains unchanged; a separate `/research` API supplies criterion assessments and grounded answers to Expert. |
| Identity Repository | Fixture listing/profile reads and twin-source reads exist. No new matching decision logic belongs here. |
| QFF Repository | Local LanceDB foundations and catalogue API exist. Expert snapshot GET/PUT APIs and a separate immutable results table are implemented. |

## Contract references and remaining decisions

- Criteria format and how Expert translates initial/revised criteria into matching requests and IDT questions.
- The implemented conditional semantics, unknown handling, score/coverage and minimum threshold are specified in [conditional matching](./conditional-matching.md). Future canonical ontology scoring remains separate; the fixture search does not apply top-k candidate pruning.
- How Expert chooses between follow-up querying, narrowing, and new discovery; how repeated identities, previously excluded candidates, conflicting findings and revised criteria are handled.
- Dataset row/column contract and how findings, matching explanations, uncertainty and source freshness are represented.
- Saved definition IDs, revisions, snapshot storage and completed-step semantics are specified in [saved research](./saved-research.md). Background execution and retention remain future decisions.
- API routes and payloads, pagination, progress delivery, partial failure, cancellation and retry/idempotency behavior.
- First-release scope for earlier proposals such as export, templates, rollback, charts, specialist-role management and audit views. They are not prerequisites automatically added by this workflow.

The first Matcher request/assessment contract is now recorded in [its API specification](../QFFMatcher/func/api-specification.md). The Expert orchestration and dataset contract is recorded in [the Expert API specification](./func/api-specification.md). Durable background execution remains a decision to resolve, not reasons to introduce production security filtering into fixture mode.

## Verification goals for implementation

Verify all fixtures are considered for a matching request; IDs and matching summaries reach Expert; Expert can obtain grounded information from the corresponding IDTs; AG Grid reflects results; revised criteria can narrow and expand the candidate list; missing information is distinguishable from confirmed facts; and authoritative identity facts remain unchanged until user approval. Conditional searches may add linked Missing Info/Buddy questions; verify this separately from read-only Research and IDT operations. Verify the implemented failure, retry and dataset-update rules against the current API contract.

## Workspace designs

- [Expert UI](./ui/design-architecture.md)
- [Expert Func](./func/design-architecture.md)
- [Matcher](../QFFMatcher/design-architecture.md)
- [IDT Func](../IDT/func/design-architecture.md)
- [Identity Repository](../IdentityRepository/design-architecture.md)
- [QFF Repository](../QFFRepository/design-architecture.md)
- [Top-level business context](../business-context.md) and [system architecture](../ARCHITECTURE_DIAGRAM.md)

## Conditional Expert workflow (implemented 8 December 2026)

See [Expert definitions and conditional matching](./conditional-matching.md) for the independent Expert agent workspace, additive APIs, required/optional gates, scoring and thresholds, existing Missing Info/Buddy integration, persistence and verification. This supersedes earlier statements that Expert definitions or conditional evaluation are only planned. Legacy Research remains separate and backward compatible. QFF Repository continues to own the embedding index.
