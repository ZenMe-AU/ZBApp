# QFFMatcher — Business Context

Updated 13 December 2026. Matcher discovers compatible fixture identities using current saved evidence. The working interface is QFF Expert; the separate customer Matcher UI remains a starter. Canonical ontology matching is still planned.

## Implemented context

```mermaid
flowchart LR
  Specialist["Domain specialist"]
  UI["QFF Expert UI"]
  Expert["Expert API"]
  Matcher["Matcher service"]
  Identity["Identity Repository<br/>Current source records"]
  Questions["Identity Repository<br/>Missing Info and Buddy questions"]
  QFF["QFF Repository<br/>Derived vector index"]
  Embedding["Embedding provider"]
  LLM["LLM provider"]
  Specialist <-->|"Search and inspect"| UI
  UI <-->|"Criteria, minimum match and findings"| Expert
  Expert <-->|"Criteria, assessed IDs and quoted exclusions"| Matcher
  Identity -->|"Active likes, dislikes and goals"| Matcher
  Matcher -->|"One query embedding"| Embedding
  Matcher <-->|"Vector search and relevance order"| QFF
  Matcher <-->|"Fresh condition assessment"| LLM
  Matcher -->|"Register unanswered Expert conditions"| Questions
```

## Decisions and explanation

Conditional searches explain excluded personal attributes using excerpts of the original request. Attribute-only requests yield no eligible conditions. Mixed requests evaluate only the remaining preferences. Product-specific timing and budgets belong to the goal they qualify.

1. Load all current fixture identities through Identity Repository APIs. Include only active interests, explicit goals and their signed context affinities; exclude profile attributes and relations even when requested; do not read private Buddy conversations or contact notes.
2. Embed the query and rank identities/sources using QFF Repository. Similarity is an ordering aid, not a match score. Stale or unindexed identities remain eligible; no top-k pruning is applied.
3. For Expert, interpret the target conditions and evaluate each as matched, not matched or unknown in one batch. The repository snapshot is read on each request. A threshold-only change can reuse the last verified judgments for five minutes when that snapshot is unchanged.
4. Validate each known assessment's exact quotation against its owning identity's sources. Invalid outputs remain errors, not negative matches.
5. Evaluate required AND/OR gates and calculate score/coverage in code. Return IDs, explanations, evidence, conditions, scores, unknowns and explicit errors to Expert.

The default threshold is 80%. An explicit numeric `match_threshold` overrides percentage wording; callers without it retain text/configuration/default behavior. Required failure means no match; an unknown required gate or no known conditions means insufficient information. Otherwise, a positive score at or above the threshold matches. Zero cannot match at a zero threshold. Default condition weights are 1. Unknown optional conditions are excluded from the score denominator and reduce coverage. This is not purchase probability.

Research's existing categorical search remains supported without conditional evaluation. IDT follow-up queries belong to Expert coordination, not Matcher. Matcher does not store search results as match transactions; saved Research snapshots are written by Expert through QFF Repository.

## Information gaps

When enabled for conditional Expert searches, Matcher registers unanswered questions in the identity-owned Missing Info/Buddy queue, reusing existing ingestion, deduplication and priority behavior. This requires no additional per-person AI call. It can write preference gaps, but never approve or overwrite profile/preference facts. Other Missing Info workflows may learn attributes or anything else; learned attributes remain excluded from matching. Buddy's subsequent conversation and the user's approval complete that learning workflow.

The fixture workflow uses all identities and their ordinary IDs, without production security filtering or pairwise mapping. Provider validation can fail intermittently, and exact citation checks alone cannot prove semantic correctness. See the [fixture verification report](../QFFExpert/fixture-testing.md).

## Related contexts

- [Expert](../QFFExpert/business-context.md): specialist workflow, score-descending results, agent and Research saving.
- [Identity Repository](../IdentityRepository/business-context.md): source authority, Buddy and knowledge gaps.
- [QFF Repository](../QFFRepository/business-context.md): derived ranking and index freshness.
- [Semantic Derivation](../SemanticDerivation/README.md): changed-source embedding refresh.
- [Conditional matching](../QFFExpert/conditional-matching.md) and [API contract](./func/api-specification.md): scoring and request details.
