# Identity Repository — Expert Search Architecture

Status: fixture source APIs, Expert/Matcher integration, Missing Info registration and batched index notifications implemented. Updated 10 December 2026. Follow the [agreed fixture workflow](../QFFExpert/design-architecture.md).

## Role and boundaries

Identity Repository remains the authority for identity source records and separately attributed external observations. Matcher compares preference criteria against all fixture identities via this API, projecting active preferences only. Attributes remain available to Buddy and factual IDT answers but do not determine a match. IDT reads the selected identity's current sources to answer Expert follow-ups. Expert and Expert UI do not call Identity Repository directly.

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

Matcher and IDT read source data; Matcher may also register identity-owned Missing Info questions through the dedicated API. Neither can approve source updates; matching explanations, Expert criteria and result datasets do not overwrite identity records. Buddy interactions and existing owner editing/approval paths keep their current responsibilities. An Expert research execution is not implicitly a Buddy conversation or an external observation submission.

## Current integration

Matcher reads every fixture through existing source APIs. Conditional Expert requests can register questions at `POST /api/v1/profiles/{externalId}/missing-info/expert`. Index-source reads and minute-batched notifications support the separate embedding worker. No duplicated Expert profile store or new identity schema is needed. See the [business context](./business-context.md) for Buddy, source-view and approval boundaries.

## Verification

Verify all fixture IDs can be enumerated, correct records/revisions are returned for each ID, IDT sources are fresh, and matching/research leaves authoritative identity and Buddy records unchanged. Existing fixture guards remain in place.

## Conditional Expert workflow (implemented 8 December 2026)

See [Expert definitions and conditional matching](../QFFExpert/conditional-matching.md) for the independent Expert agent workspace, additive APIs, required/optional gates, scoring and thresholds, existing Missing Info/Buddy integration, persistence and verification. This supersedes earlier statements that Expert definitions or conditional evaluation are only planned. Legacy Research remains separate and backward compatible. QFF Repository continues to own the embedding index.
