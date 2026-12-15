# QFF Repository

## Shared LanceDB demo

On first start, `pnpm start` copies [demo-lancedb](demo-lancedb) into the local `.data` directory. The snapshot contains fixture Experts and indexed sources from the [synthetic identities](../Identities). Open the working copy in DBCode with LanceDB → Local Directory → `module/QFF/QFFRepository/.data`. The profile JSON lives in `module/QFF/Identities`. The Identity Repository API reads that directory.

Existing databases stay intact. To inspect this snapshot alongside an existing database, copy `demo-lancedb` to a separate local directory and open that copy in DBCode. The snapshot is static. New searches still need a compatible embedding deployment and configured AI providers.

To publish the latest fixture dataset, stop QFF Repository, Identity Repository, Semantic Derivation and any other dataset writers. Verify that every table, historical version and index state contains only data safe to share, then run:

```sh
node module/QFF/QFFRepository/export-demo.mjs --confirm-fixtures-and-stopped
```

The script checks the default repository and identity ports, verifies the copied files stayed unchanged, replaces the clean demo snapshot and commits only that snapshot. Port checks cannot detect custom-port services or direct database writers; stopping them is required. The index state includes sync stream metadata. The live `.data` directory remains local and unchanged.

## Shared demo Experts

The first local Expert configuration request after startup imports [the shared demo configurations](demo-experts.json) into the default LanceDB dataset. Restart QFF Repository after pulling changes and refresh Expert. Existing IDs, including deleted records, are skipped. Custom `QFF_DATASET_PATH` datasets stay isolated.

Only the checked-in snapshot is shared. Subsequent edits, research results and index updates stay local. See [Semantic Derivation](../SemanticDerivation/README.md) for rebuilding the index.


## Overview

The QFF Repository owns the active concept catalogue and QFF-derived data. Phase 1 implements a local LanceDB bootstrap and catalogue read API. Derived-data writes and client integrations are planned in the [canonical ontology implementation plan](../plan-canonical-ontology.md).

## Expert research integration

See the [workspace design architecture](./design-architecture.md) for the agreed all-fixture search workflow, repository responsibilities and remaining contracts. This documentation does not implement the integration.

## Business context

See [business-context.md](./business-context.md) for users, outcomes, and information flows.

## Functional Requirements

- **Implemented:** `GET /api/v1/catalogue` returns the active version, up to 100 concepts, and a `truncated` flag. The initial catalogue has no reviewed concepts, and `derived_data_stale` remains true because refresh is not implemented in Phase 1.
- **Implemented:** Keep an idempotent `identity_preference_refs` index of source identity IDs, preference IDs, and source revisions for downstream derivation. It does not duplicate identity profiles.
- **Implemented:** Save and read immutable Expert research snapshots through the fixture API, preserving completed steps, evidence and source revisions. See [saved research](../QFFExpert/saved-research.md).
- **Planned:** Serve and persist canonical concepts, mappings, vectors, derivation runs, and minimal match transactions through the API. Keep identity source data in the [Identity Repository](../IdentityRepository/readme.md).

## Application Architecture

The TypeScript/Node.js Azure Functions app is the only runtime component that opens LanceDB. It bootstraps the local `.data/` dataset from the versioned schema and seed in [CanonicalModels](../CanonicalModels/). Those files initialize a dataset; they are not a second editable catalogue. The derivation and Matcher services will compute results outside the repository and persist them through its API.

## Technical Guidance

- With Azure Functions Core Tools installed, copy `local.settings.json.example` to ignored `local.settings.json` (or set `FUNCTIONS_WORKER_RUNTIME=node` and `QFF_FIXTURE_MODE=1` in your shell). From this folder, run `pnpm start` (port 7182, loopback only) or `pnpm test` for the repository tests.
- Use synthetic data only. The local dataset is disposable; a fresh dataset starts with an empty set of derived records. Production hosting and authorization are not implemented.

## Design decisions

- **One runtime owner:** Keep LanceDB access behind this API and link to identity records by stable IDs rather than copying source profiles.
- **Active model authority:** `CanonicalModels/` contains schemas, migrations, and seed/import artifacts only. The reviewed catalogue and its version history are QFF-owned runtime state.
- **Concept lifecycle:** Give concepts immutable IDs, definitions, optional aliases/examples/exclusions, typed relationships, lifecycle status, and a catalogue version. Only approved concepts participate in normal candidate retrieval; proposed concepts require review and retired concepts are excluded.
- **Derived mapping records:** Link each mapping to identity/preference and concept IDs. Preserve relationship type, provenance/evidence, score method and values, model/catalogue versions, and lifecycle status (`inferred`, `review`, `rejected`, `overridden`, or `superseded`) separately from source facts, analyst decisions, and customer confirmation.
- **Vector metadata:** Keep embeddings and their model/version/dimension metadata with QFF-derived records, never in identity source files.
- **Single-writer baseline:** Phase 1 serializes local bootstrap in one worker. Later write APIs start with one active writer; Pub/Sub and batching are deferred.
- **Dataset-level staleness:** Source edits or deletions invalidate derived data. Track staleness for the dataset, not each record; Canonical mapping refresh remains planned. The [embedding refresh service](../SemanticDerivation/README.md) now consumes minute-batched identity notifications, reuses unchanged vectors and replaces affected identity generations. Its separate status API reports embedding freshness; it does not mark canonical mappings fresh.
- **Development data only:** Canonical foundations can be rebuilt from tracked schema/seed inputs. Saved Expert findings cannot be reconstructed from those seeds: deleting the dataset loses saved results. Local fixture storage is still disposable and has no backup guarantee. Test data has no backup or retention requirement, and development logs may be rewritten; production hosting, authorization, backup, retention, and log forwarding need separate deployment decisions.
- **API consistency:** Use versioned JSON contracts, stable error responses, and optimistic revisions for edits. Long-running operations use stable run IDs and idempotent retries.

## Embedding index updates

[Semantic Derivation](../SemanticDerivation/README.md) documents the implemented change-batch API, persistent jobs, model-specific vector tables, generation publication, retries and local setup. QFF Repository owns the queue and LanceDB writes; generation runs in the separate worker.

## Expert configurations

The existing LanceDB dataset also owns `expert_configurations`: names, saved questions and minimum match thresholds, with optimistic revisions and deletion tombstones. Expert accesses this table only through Repository APIs. See [Expert configuration storage](../QFFExpert/expert-storage.md) for schema, endpoints, legacy JSON migration and tested persistence behavior.

### Preference-only index retrieval

`POST /api/v1/index/search` accepts optional `source_type: "preference"` (or `"identity"`). Matcher supplies `"preference"`; QFF Repository filters the existing source-type column before vector retrieval. The shared index and other consumers retain their existing records and default unfiltered behavior. No schema change or re-embedding is needed. Semantic similarity orders preferences; it does not establish a match.
