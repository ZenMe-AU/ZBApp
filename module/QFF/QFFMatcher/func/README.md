# QFF Matcher service — fixture research prototype

First implemented step of the [Expert research architecture](../../QFFExpert/design-architecture.md). The first ephemeral Expert Func, IDT research follow-up and AG Grid UI integration is now available; see [Expert run instructions](../../QFFExpert/ui/README.md).

## Behavior

- Accept natural-language search criteria.
- Enumerate every fixture using Identity Repository APIs, then read each current profile. No security filtering, pairwise IDs, fixed top-N selection or direct identity-file access.
- Embed the search criteria once and query QFF Repository’s exact cosine search with `source_type: "preference"` across published, compatible vector generations. Group source hits by identity and order live sources by relevance. No identity is dropped by a top-N cutoff.
- Compare only active preferences (including kind and signed contextual affinity) with preference criteria using the configured AI provider. Attributes and relations are excluded even when explicitly requested. Name/ID remain display metadata.
- Assess every identity in a single AI request, then validate identity coverage, response shape and exact citations against each identity’s own live sources in code. No second AI review is performed.
- Return matching identity IDs with concise summaries and evidence. Keep evidenced non-matches, insufficient information and read/provider failures separate.
- Do not infer an absent preference as dislike. Cosine similarity orders results; it is not a match decision or calibrated probability. Canonical concept matching remains separate.

The caller supplies `{ "criteria": "Find people who enjoy hiking" }`; see the [API contract](./api-specification.md).

## Run

Create `local.settings.json` from `local.settings.json.example`, enable `MATCHER_AI_MODE=live` and configure the provider. Set `QFF_REPOSITORY_API_URL` and the `EMBEDDING_*` values to the same endpoint, deployment, version and dimensions as Semantic Derivation. Azure login can be used without an embedding API key. Matcher reuses the Semantic Derivation provider library; the build compiles that workspace dependency first. The real settings file is ignored by Git. API keys stay server-side.

Run Azurite for the local Functions host storage setting (`UseDevelopmentStorage=true`). From the repository root:

```sh
pnpm --dir module/QFF/IdentityRepository start
pnpm --dir module/QFF/QFFRepository start
pnpm --dir module/QFF/QFFMatcher/func start
```

Matcher listens at `http://127.0.0.1:7192`. `GET /api/v1/health` reports configuration availability; it does not make a paid AI call or prove provider connectivity.

```sh
pnpm --dir module/QFF/QFFMatcher/func test
pnpm --dir module/QFF/QFFMatcher/func test:integration
```

Unit tests use synthetic profiles and providers. Integration starts a real Functions host with synthetic HTTP repository/provider services; it does not write identity files or call a paid provider.

## Current limits

This is a synchronous fixture prototype: one search per service process, with one query-embedding call and one batched matching AI call for each nonempty search. It reads the complete candidate set without clipping it. AI and source-size limits produce explicit errors; they do not silently remove identities. Semantic judgments still depend on the model: code validates quotation provenance, not whether the interpretation is correct. A missing/invalid assessment remains an explicit error; duplicate or foreign identity IDs invalidate the batch. Provider failures do not trigger retries.

Source facts remain read-only and the response is ephemeral. Conditional Expert searches may register unanswered preference questions through the existing Missing Info API. Match transactions and research results are not yet persisted in QFF Repository. Manual retries re-evaluate the search and may incur new provider calls; there are no automatic paid retries. Define durable execution, idempotent retry, progress and cancellation before extending this to large or long-running research jobs. Canonical ontology matching remains separate future work. For now every fixture and its live active preferences enter the one AI call, including unindexed or stale identities; similarity only determines order. This preserves recall and existing UI counts. Source/context or output limits fail explicitly. Before large datasets, define a candidate cutoff with measured recall and a separate “not evaluated” result state; do not classify excluded identities as non-matches. The index is eventually consistent, so order can lag a recent edit, while decisions and quotes use the current profile snapshot.

`pnpm --dir module/QFF/QFFMatcher/func test:live` checks the configured real model using synthetic preferences, including friendship, attributes versus interests, money versus ownership, location intent, and 50/80/100 thresholds. It writes no repository data. `test:fixtures` checks existing local fixtures; commercial scenario details currently stored only in profile attributes must yield no confirmed matches under the preference-only policy.
