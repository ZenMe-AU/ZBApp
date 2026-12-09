# QFF Repository — Expert Research Architecture

Status: local LanceDB foundations and immutable Expert snapshot storage are implemented; canonical matching integration remains planned. Follow the [agreed fixture workflow](../QFFExpert/design-architecture.md).

## Role

QFF Repository supplies QFF-owned derived matching information to Matcher and is the persistence boundary for Expert analytical results. It remains the only runtime component that opens LanceDB.

```mermaid
flowchart LR
  Matcher["Matcher service"] --> Repo["QFF Repository API"]
  Expert["Expert Func"] --> Repo
  Repo --> DB["LanceDB"]
```

Identity source records remain in Identity Repository. Expert-owned definition JSON remains outside this repository. IDT does not depend on QFF Repository. Neither Expert UI nor Expert Func opens LanceDB directly.

## Existing versus planned

The existing implementation bootstraps catalogue/derived-data tables and serves `GET /api/v1/catalogue`; see [src/index.ts](./src/index.ts) and the [README](./readme.md). Expert result snapshots are served by GET/PUT `/api/v1/expert/snapshots/{snapshotId}`; see [the storage contract](../QFFExpert/saved-research.md).

The generic `runs` table in [schema-v1.json](../CanonicalModels/schema-v1.json) is not evidence of an approved Expert Execution dataset. It remains unchanged. Expert uses a separate `expert_research_snapshots` table for versioned completed-step/result payloads.

## Research storage flow

Matcher reads the derived information needed for a request. Expert collects Matcher summaries and IDT findings and can update its candidate dataset after narrowing or expansion. Expert saves immutable snapshots of completed steps and findings through this API, then publishes their references in its own definition JSON. Reads preserve the original evidence and source revisions; they do not rerun AI or refresh results.

Fixture result rows may refer to ordinary identity IDs. Pairwise-only keys, security filtering and anonymized-only storage are not prerequisites for this fixture workflow. This does not authorize copying full identity source profiles into result records.

## Before implementation

The [saved research contract](../QFFExpert/saved-research.md) specifies the implemented schema, references, retries, revision conflicts and interrupted publication behavior. Background execution, retention, orphan cleanup, exports and multiple writer processes remain future work.

## Verification

Verify agreed result writes/reads preserve identity references and findings, refinements and expansions follow the agreed update semantics, retries do not duplicate logical results, and storage remains behind this API. Check that identity source files remain unchanged.

## Implemented embedding refresh

Identity Repository now sends minute-batched revision notifications to this service. Persistent jobs coordinate a separate Semantic Derivation worker, which uses HTTP APIs for source reads and generation publication. Model-specific vector tables and active generation references preserve identity separation and reject superseded job results. See [the implemented flow](../SemanticDerivation/README.md); Matcher vector retrieval is implemented as `POST /api/v1/index/search` with `{model, vector}`. It ranks all published, compatible, complete generations by exact cosine distance, groups by identity and returns ordered source IDs. Pending, deleted and incompatible generations are excluded from ranking; Matcher still assesses their latest live profiles. Canonical concept/mapping derivation remains separate work.
