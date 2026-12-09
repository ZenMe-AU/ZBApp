# IDT Func — Expert Research Integration Architecture

Status: the fixture owner-preview API exists; the [Expert research workflow](../../QFFExpert/design-architecture.md) now has a separate fixture `/research` route; see [the Expert contract](../../QFFExpert/func/api-specification.md).

## Responsibility

IDT represents one identity. Expert supplies a matching identity ID and uses the search criteria and matching summary to ask for further information. IDT reads current identity and external observation sources through Identity Repository and returns supported findings or concrete information gaps.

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

Reading existing external observations is implemented through the twin-source adapter. The broader documented external-input submission workflow is separate and not implemented by these routes. Expert search, matching or follow-up questions do not automatically create observations or edit source preferences.

## Verification

Verify each requested ID resolves to the corresponding fixture, each request uses current source data, summaries and prior model replies do not establish facts, and missing evidence remains explicit. Verify repeated Expert follow-ups and no mutation of source identity/Buddy records. IDT access-control and insight-persistence contradictions in older information-model prose are not resolved by silently creating new storage here.
