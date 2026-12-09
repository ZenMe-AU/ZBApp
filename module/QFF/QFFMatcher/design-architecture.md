# QFFMatcher — Expert Search Design Architecture

Status: first fixture Matcher service implemented in [func](./func/README.md); Expert integration and semantic source ranking are implemented. This supplements the existing customer-matching plan with the [Expert fixture-search use case](../QFFExpert/design-architecture.md).

## Role

For an Expert matching request, compare the supplied search criteria against all identities in Identity Repository. Return matching ordinary identity IDs and a short matching summary. All fixtures are candidates; there is no security filtering or pairwise-ID requirement in this flow.

QFFMatcher here means the matching service capability. The existing QFFMatcher browser workspace is a starter; Expert calls the service, not the customer UI. The first service lives in `func/` with a [natural-language matching API](./func/api-specification.md).

## Dependencies

```mermaid
flowchart LR
  Expert["Expert Func"] -->|"Matching request"| Matcher["Matcher service"]
  Identity["Identity Repository"] -->|"Fixture identity and preferences"| Matcher
  QFF["QFF Repository"] -->|"Derived matching information"| Matcher
  Matcher -->|"Matching identity IDs and short summary"| Expert
```

Read sources through repository APIs. Expert must not bypass Matcher to scan identity files. IDT follow-up questioning and the research result table belong to Expert, not Matcher.

## Matching behavior

Each new discovery/expansion request considers all repository identities, not only the currently displayed candidate list. Expert can make further requests as criteria evolve. A matching summary explains the returned match; it is not proof of unsupported personal facts.

The [canonical ontology plan](../plan-canonical-ontology.md) proposes semantic retrieval, canonical mappings and distinct kind/affinity signals. The [scripted matching baseline](../matching.md) explicitly awaits review. Neither specifies the final Expert research algorithm. The user selected AI assessment of saved evidence for the first fixture prototype. It now embeds the query once, retrieves exact cosine-ranked source references from QFF Repository, and groups them by identity. All current fixtures and their full live evidence are assessed in one AI call, with ID and source-citation validation in code. There is no second AI review, fixed result cutoff or baseline threshold. Similarity must not be labelled as calibrated probability.

## Contracts to settle

The initial natural-language criteria and result contract is documented in [func/api-specification.md](./func/api-specification.md). Canonical matching, candidate cutoffs with measured recall, durable execution, pagination/progress and transaction/retry contracts remain future decisions. Current ranking uses each identity’s closest source distance; it is an ordering aid only.

## Current implementation and verification

The customer UI remains a starter. The service implements `POST /api/v1/matches` and fixture health at port 7192. Tests cover all-fixture consideration, source freshness, exact citations, single-call coverage, semantic ranking, unknowns, failures and read-only HTTP access. A synthetic live-AI smoke test checks semantic wording, explicit dislike and absent information. QFF vector retrieval is implemented; match transaction persistence remains planned; this first prototype does not save match transactions.

## Conditional Expert workflow (implemented 8 December 2026)

See [Expert definitions and conditional matching](../QFFExpert/conditional-matching.md) for the independent Expert agent workspace, additive APIs, required/optional gates, scoring and thresholds, existing Missing Info/Buddy integration, persistence and verification. This supersedes earlier statements that Expert definitions or conditional evaluation are only planned. Legacy Research remains separate and backward compatible. QFF Repository continues to own the embedding index.
