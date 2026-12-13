# QFF Repository — Business Context

Updated 11 December 2026. QFF Repository owns QFF-derived data and its runtime access boundary. Identity source information remains in Identity Repository. The implemented fixture slice includes catalogue access, the identity embedding index, Expert configurations and versioned Expert research snapshots.

## Implemented context

```mermaid
flowchart LR
  Identity["Identity Repository"]
  Worker["Semantic Derivation worker"]
  Embedding["Embedding provider"]
  Matcher["Matcher"]
  Expert["Expert API"]
  UI["Expert UI<br/>Expert and Research workspaces"]
  Specialist["Domain specialist"]
  QFF["QFF Repository API"]
  Store["QFF-owned LanceDB<br/>Catalogue, model-specific vectors,<br/>research snapshots and Expert configurations"]
  Jobs["Durable index job state"]

  Identity -->|"Minute-batched changed source revisions"| QFF
  Worker <-->|"Pending jobs, reusable vectors and committed generations"| QFF
  Worker -->|"Read current index sources"| Identity
  Worker -->|"Embed changed text"| Embedding
  Matcher <-->|"Query vector and semantic relevance ranking"| QFF
  Specialist <--> UI
  UI <--> Expert
  Expert <-->|"Configuration CRUD and research snapshots"| QFF
  QFF <--> Store
  QFF <--> Jobs
```

## Responsibilities

| Capability | Current behavior |
| --- | --- |
| Source-change intake | Persist/deduplicate batches, invalidate changed generations and expose pending refresh jobs. |
| Derived vectors | Keep identity/source IDs, revisions, hashes and model information separate; publish complete generations. |
| Semantic search | Rank current compatible vectors. Return relevance/freshness information; do not decide whether a person matches business requirements. |
| Expert configurations | Reuse the existing LanceDB dataset for `expert_configurations`; create, read, update and delete name, question and minimum score with revision checks. Import legacy JSON without overwriting current DB records or resurrecting deleted Experts. |
| Research storage | Store immutable result snapshots with replay-safe writes. Expert owns the corresponding manifest and revision workflow. |
| Canonical catalogue | Preserve existing catalogue storage and APIs. New embeddings do not replace canonical model tables. |

Semantic Derivation, Matcher and Expert use this API; they do not open LanceDB directly. The worker embeds changed text and reuses compatible unchanged vectors. Profile reconciliation and worker polling have separate minute intervals. Failed jobs remain available for retry; stale vectors are not silently treated as current. Matcher still evaluates all live fixture identities rather than relying on the index as proof or as a top-k exclusion filter. Matcher requests `source_type: "preference"` on index search and evaluates only active preferences. Attribute vectors remain available to other consumers; no re-embedding or schema migration is required.

Expert saves research results here, not private Buddy conversations or authoritative identity facts. Expert name, saved question and minimum match percentage use the dedicated `expert_configurations` table in this same LanceDB dataset. Research manifests remain Expert-owned JSON. See [configuration storage](../QFFExpert/expert-storage.md). Match scores are calculated by Matcher, not QFF Repository.

The default dataset is `.data/` inside this workspace, or `QFF_DATASET_PATH` when configured. `GET /api/v1/expert/configurations` returns active Expert payloads for inspection. There is no dedicated database-table browser in the current Expert UI. See [viewing the table](../QFFExpert/expert-storage.md#viewing-the-table) for the existing UI/API and read-only terminal query.

## Wider scope

Canonical ontology derivation, analyst overrides through QFFViz, modelling decisions through QFFModeler and automatic match-transaction persistence are broader planned workflows. The current Matcher reads semantic ranking; it does not persist match transactions. Do not interpret those future relationships as dependencies of the implemented Expert fixture search.

See [repository implementation](./readme.md), [embedding refresh and storage contracts](../SemanticDerivation/README.md), [saved research](../QFFExpert/saved-research.md), and the [system architecture](../ARCHITECTURE_DIAGRAM.md).
