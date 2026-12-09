# Identity Repository — Expert Search Architecture

Status: existing fixture source APIs, planned Expert/Matcher integration. Follow the [agreed fixture workflow](../QFFExpert/design-architecture.md).

## Role and boundaries

Identity Repository remains the authority for identity source records and separately attributed external observations. Matcher compares search criteria against all fixture identities via this API. IDT reads the selected identity's current sources to answer Expert follow-ups. Expert and Expert UI do not call Identity Repository directly.

```mermaid
flowchart LR
  Matcher["Matcher service"] --> Repo["Identity Repository API"]
  IDT["IDT"] --> Repo
  Repo --> JSON["Identity JSON store"]
```

All fixture identities are available to the matching process; no security filtering, pairwise mappings or specialist-access records are required for this workflow. Research relevance is determined by Matcher, not by access-control filtering in this repository.

## Existing source APIs

- `GET /api/v1/profiles`: fixture profile IDs.
- `GET /api/v1/profiles/{externalId}`: identity, preferences, relations and source revisions.
- `GET /api/v1/profiles/{externalId}/twin-source`: current sources used by IDT, including available external observations.

See [src/index.ts](./src/index.ts), [src/twin-source.ts](./src/twin-source.ts) and the [README](./readme.md). Current route behavior is not changed by this design.

## Source ownership

Matcher and IDT read data; matching explanations, Expert criteria and result datasets do not overwrite identity records. Buddy interactions and existing owner editing/approval paths keep their current responsibilities. An Expert research execution is not implicitly a Buddy conversation or an external observation submission.

## Before implementation

Confirm which existing source fields the matching contract needs and how a complete all-fixture comparison is coordinated. Add repository APIs only if a concrete gap is identified. The workflow does not require duplicating profiles into an Expert store or inventing a new identity schema.

## Verification

Verify all fixture IDs can be enumerated, correct records/revisions are returned for each ID, IDT sources are fresh, and matching/research leaves authoritative identity and Buddy records unchanged. Existing fixture guards remain in place.

## Conditional Expert workflow (implemented 8 December 2026)

See [Expert definitions and conditional matching](../QFFExpert/conditional-matching.md) for the independent Expert agent workspace, additive APIs, required/optional gates, scoring and thresholds, existing Missing Info/Buddy integration, persistence and verification. This supersedes earlier statements that Expert definitions or conditional evaluation are only planned. Legacy Research remains separate and backward compatible. QFF Repository continues to own the embedding index.
