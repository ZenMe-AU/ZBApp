# Semantic Derivation — batched identity embeddings

Implemented 2026-12-08 for the local JSON fixture repository. This service generates derived embeddings; QFF Repository alone opens LanceDB. It does not change identity source records, Buddy, contacts or Expert research history. Matcher reuses this workspace’s embedding provider to embed each query once, then ranks sources through QFF Repository before one batched AI assessment of all live fixtures.

```mermaid
sequenceDiagram
  participant I as Identity Repository
  participant Q as QFF Repository
  participant D as Semantic Derivation worker
  participant E as Embedding provider
  I->>I: Every minute compare indexable source revisions
  I->>I: Persist pending batch
  I->>Q: Deliver batch of changed identity revisions
  Q->>Q: Persist jobs; invalidate old index versions
  Q-->>I: Acknowledge batch ID
  I->>I: Persist acknowledged checkpoint
  D->>Q: Poll pending jobs
  D->>I: Read current index sources
  D->>Q: Read previous vectors for cache reuse
  D->>E: Embed only new or changed text
  D->>I: Recheck source revision
  D->>Q: Commit complete generation with job token
```

## Capture and batching

This is **one-minute snapshot reconciliation**, not database-log CDC. Identity Repository's Azure timer runs on `0 * * * * *` when `QFF_INDEX_SYNC_ENABLED=1`. It compares the latest indexable state against an acknowledged checkpoint, coalescing repeated changes to an identity into one revision notification. No request to an embedding provider is made on the profile-save path. Direct JSON edits, missed timer ticks and restarts are reconciled by the next scan. Intermediate edits within a minute are intentionally not an audit history.

The checkpoint and any undelivered batch are persisted at `IdentityRepository/.data/index-changes.json` (override `QFF_INDEX_CHANGES_PATH`). A batch is written before delivery; only an acknowledged matching batch ID advances the checkpoint. Lost acknowledgements replay the same stream/sequence/batch ID. QFF Repository deduplicates identical retries and rejects out-of-order/conflicting batches. Edits made while a batch is pending are discovered after that batch is acknowledged. No changes means no delivery after the initial baseline.

A missing root aborts scanning rather than deleting the index. An unreadable identity receives an invalidation revision and fails source validation in the worker, without blocking healthy identities. A later repair produces a new notification. A removed identity produces a deletion notification.

## Indexed data and ownership

`GET /api/v1/profiles/{id}/index-source` returns `{identity_id, revision, sources}`. Each source has `source_id`, `source_type`, `text`, `input_hash` and `source_revision`.

- Profile fields: name, summary, occupation, location, age, gender and personal details.
- Active preferences: keyword and definition form the embedding text. Preference kind, want type and context/affinity contribute to revision tracking, but do not enter the primary semantic vector.
- Buddy messages/memory, contacts, relations and external observations are not indexed in this slice. Their later inclusion requires explicit attribution semantics; they must not silently become the owner's confirmed preferences.

Every stored vector retains identity ID, source ID, source revision, input hash and generation. Identical preference IDs or texts in different identities never merge their records. Text is hashed with SHA-256 over its JSON string representation. Cache reuse requires the same input hash, model name, model/deployment version, provider endpoint fingerprint and dimension count. An affinity-only change updates provenance while reusing the vector.

## Queue, storage and failure handling

QFF Repository stores job state and active generation references in `.data/.embedding-jobs.json`, under the same optional `QFF_DATASET_PATH` as its embedding tables. Native fixed-size vectors live in model-specific LanceDB `identity_embeddings_<model-hash>` tables. Existing canonical `vectors`, `runs` and Expert research tables are unchanged. No identity JSON migration is required.

A complete generation is written before its active pointer is atomically published. The job token prevents a result from superseded queued work from being published. A retry replaces an unpublished generation from an interrupted write. Failed generation keeps the previous complete vectors available as **stale**, with the job pending/failed for retry. Deleted source records disappear when the replacement generation is published; deleted identities lose their active generation. Cleanup of prior active rows is best-effort after publication. Unreferenced rows from interrupted/superseded jobs may require future maintenance; active reads never select them.

The worker rechecks source revision immediately before commit. Changes occurring after that check but before the next minute's notification cannot be detected instantaneously; this is eventually consistent. Consumers must inspect freshness and verify current source revisions. Matcher uses vectors only for ordering and reads all live sources for the final decision, including unindexed/stale identities. Indexing delay can affect ordering but does not exclude identities.

One repository writer process, one reconciliation process and one derivation worker are supported. There is no external broker, distributed lease or production authorization. Local fixture guards remain. Runtime state is gitignored; retain both checkpoints and the Lance dataset for continuity. If the QFF dataset is reset independently, use a new sender checkpoint to establish a new stream and rebuild; do not reuse an old nonzero sequence against an empty receiver.

## APIs

| Owner | Route | Purpose |
| --- | --- | --- |
| Identity Repository | `GET /api/v1/profiles/{id}/index-source` | Current indexable source snapshot; no contact/Buddy reads. |
| Identity Repository | `POST /api/v1/index/refresh` | Force reconciliation of all current identities; also a repair/model-change refresh. An already pending batch is retried first. |
| QFF Repository | `POST /api/v1/index/changes` | Accept `{batch_id, stream_id, sequence, changes:[{identity_id, revision}]}`; `revision:null` means deleted. |
| QFF Repository | `POST /api/v1/index/search` | `{model, vector}`; exact cosine search over published compatible generations, grouped by identity. No source text or vectors in the response. |
| QFF Repository | `GET /api/v1/index/status` | Initialization, embedding freshness, queued/failed/complete jobs and public errors. This is embedding-index freshness, not canonical mapping freshness. |
| QFF Repository | `GET /api/v1/index/embeddings/{id}` | Active vectors, model and stale flag, including previous vectors for cache reuse. |
| QFF Repository | `POST /api/v1/index/jobs/{id}/result` | `{token, revision, model, records}`; complete generation or empty deletion. |
| QFF Repository | `POST /api/v1/index/jobs/{id}/failure` | `{token, reason}`; only known public error categories are stored. |

Event bodies are bounded at 2 MiB/10,000 identities; result bodies at 32 MiB. Sources are read from bounded files; an individual embedding input is limited to 20,000 characters and a provider batch to 32 inputs. Provider token limits still apply: rejection leaves work queued rather than truncating source text.

## Run

1. Start Azurite and QFF Repository (7182).
2. In Identity Repository's ignored `local.settings.json`, set `QFF_INDEX_SYNC_ENABLED=1`, `QFF_REPOSITORY_API_URL=http://127.0.0.1:7182` and `AzureWebJobsStorage=UseDevelopmentStorage=true`. Restart Identity Repository (7181).
3. Copy this service's `local.settings.json.example` to `local.settings.json`. The default endpoint/model came from the project's existing Azure embedding configuration. Set `EMBEDDING_API_KEY`, or use an Azure login with access to that endpoint. No key is included in the example.
4. Run `pnpm --dir module/QFF/SemanticDerivation start`.

The worker immediately checks pending jobs, then polls every 60 seconds without overlapping runs. Notifications and worker polling are separate: updates may take up to roughly two minutes **plus processing/retries** to appear. Profile saves are immediate. Authentication failures stop that worker pass and leave pending work intact; fix credentials and restart the worker. Environment variables override local settings. Increment `EMBEDDING_MODEL_VERSION` when changing a deployment in place, force reconciliation, then restart the worker. A new model version uses a separate table and never mixes incompatible vectors.

For immediate reconciliation and processing:

```sh
curl -X POST http://127.0.0.1:7181/api/v1/index/refresh
pnpm --dir module/QFF/SemanticDerivation refresh
curl http://127.0.0.1:7182/api/v1/index/status
```

`refresh` processes queued jobs once; it does not itself capture source changes. The worker uses repository HTTP APIs only. It never opens LanceDB or identity files.

## Verification

```sh
pnpm --dir module/QFF/IdentityRepository build
node --test module/QFF/IdentityRepository/src/index-changes.test.ts
pnpm --dir module/QFF/QFFRepository build
pnpm --dir module/QFF/QFFRepository test
pnpm --dir module/QFF/SemanticDerivation build
pnpm --dir module/QFF/SemanticDerivation test
node module/QFF/SemanticDerivation/integration-check.mjs
```

Integration verification needs Azurite and free ports 17284/17285. It launches real repository HTTP hosts and disposable LanceDB storage, with synthetic identities and embeddings only. Tests cover coalescing, durable retry after a lost acknowledgement, edit-during-refresh checks, source deletion, model separation, evidence ownership, provider failure recovery and unchanged source data. Live provider permission must be verified separately.
