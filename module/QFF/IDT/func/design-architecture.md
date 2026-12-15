# IDT Func — Expert Research Integration Architecture

Status: the fixture owner-preview API exists; the [Expert research workflow](../../QFFExpert/design-architecture.md) now has a separate fixture `/research` route; see [the Expert contract](../../QFFExpert/func/api-specification.md).

## Responsibility

IDT represents one identity. Expert supplies an identity ID, search criteria and a question. Research answers use current interests and goals. Owner previews can additionally use profile facts and external observations.

```mermaid
flowchart LR
  Expert["Expert Func"] -->|"Identity ID, questions and matching context"| IDT["IDT"]
  Identity["Identity Repository"] -->|"Identity and external observation"| IDT
  IDT -->|"Grounded findings and gaps"| Expert
  IDT -->|"Analytical context"| LLM["LLM provider"]
  LLM -->|"Analytical response"| IDT
```

A Matcher summary is context to investigate, not a new identity fact. IDT does not choose a population, manage the Expert candidate list, aggregate a research dataset, or access QFF Repository. Expert decides how findings update its list. Buddy remains in Identity Repository.

## Fixture scope

Use ordinary fixture identity IDs. Expert integration does not require security filtering, pairwise IDs, specialist authorization or owner access grants in fixture mode. Earlier IDT documents describing those checks are future production considerations, not prerequisites for this workflow. This does not remove existing local-fixture runtime guards or factual grounding requirements.

## Implemented fixture APIs

Implemented routes in [src/index.ts](./src/index.ts):
- `GET /api/v1/twin/{identityId}`: view metadata and availability.
- `POST /api/v1/twin/{identityId}/query`: conversational request with message, history and optional profile inclusion.
- `POST /api/v1/twin/{identityId}/research`: criteria and question, returning a grounded research reply and match/non-match/insufficient-info assessment.

[Current contracts](./src/contracts.ts) return reply status, text, evidence and unknowns, with identity/source metadata. [Current prompts](./src/twin.ts) target the owner's private fixture preview. They remain the owner-preview contract. The separate [research implementation](./src/research.ts) supplies criteria assessments and grounded findings without changing that preview.

The first research route receives criteria and a question, with no cross-identity conversational history. Matching summaries remain display context in Expert rather than being supplied as facts to IDT. Each request reads fresh sources for its requested identity. See the Expert API specification for the implemented request/response contract.

## Source and write boundaries

Both routes submit the incoming question and released reply to the fixture’s `twin-events` endpoint. The repository appends local history and can enqueue unanswered questions or pending rewordings grounded in an eligible preference. No profile edits or approvals are exposed through this endpoint. Logging is best effort and independent of the editable preview prompt. Keep private history out of Git.

Reading existing external observations is implemented through the twin-source adapter. The broader documented external-input submission workflow is separate and not implemented by these routes. Expert search, matching or follow-up questions do not automatically create observations or edit source preferences.

## Verification

Verify each requested ID resolves to the corresponding fixture, each request uses current source data, summaries and prior model replies do not establish facts, and missing evidence remains explicit. Verify repeated Expert follow-ups and no mutation of confirmed source records. IDT access-control and insight-persistence contradictions in older information-model prose are not resolved by silently creating new storage here.

## Preference-only Research classification (13 December 2026)

The `/research` route requests `twin-source?scope=research`. The repository selects only active interests and explicit goals. IDT restricts generation, citations, coverage and independent review to these sources. Attribute conditions are ignored even when marked required. Missing decisive preference evidence remains `insufficient_info`.

The model supplies separate internal `matching_evidence`; code requires nonempty exact quotations from preference sources already validated in the answer. A shorter exact substring within the same validated citation is accepted. Provider evidence using `text` instead of `quote` is normalized only when `quote` is absent and the text passes the same owned-source and exact-substring checks; an invalid explicit quote cannot fall back to text. Source kind and observation attribution come from current repository sources, never provider metadata. Fabricated, empty and foreign citations remain invalid, and the existing independent review must still approve the normalized answer. Sanitized failure-stage codes are logged to the IDT console without raw provider/source payloads. The route still uses two model calls (generation and review), with no automatic retry, public response change or owner-preview `/query` change.
