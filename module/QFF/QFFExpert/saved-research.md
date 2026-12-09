# Saved research — fixture persistence

Implemented 2026-12-08. This adds explicit Save and Saved research to the existing iterative research workflow. It preserves the architecture's Expert-owned definition JSON and QFF Repository-owned LanceDB results.

## User behavior

Run a search, optionally expand, narrow or ask twins, then choose **Save** and enter a name. **Saved research** lists saved research and lets the specialist open its latest or an earlier version. Opening reconstructs the table and evidence from saved steps, without Matcher, IDT or AI calls. New research actions read current identity sources through the existing services.

Saving continued research creates a new version; earlier snapshots remain immutable. A new search begins a new research definition. Opening an older version and continuing also appends a new latest version; there is no separate branch/ancestry model. Save is manual: unsaved edits and unfinished work are not recovered after reload. Existing identity, preference, Buddy and contact files are never changed by saving research.

## Ownership and storage

```mermaid
flowchart LR
  UI["Expert UI: Save / Saved research"] --> Expert["Expert Func"]
  Expert --> Definitions["Expert definition JSON"]
  Expert --> Repository["QFF Repository API"]
  Repository --> Snapshots["LanceDB: expert_research_snapshots"]
```

- **Definition JSON:** `QFFExpert/func/.data/definitions/<definition_id>.json`, overridden by `QFF_EXPERT_DEFINITIONS_ROOT`. Contains `version: 1`, UUID `definition_id`, name, creation/update timestamps, current revision and ordered revision references. Each reference contains snapshot ID, revision, current criteria, creation time, completed step count (`execution_count`) and retry hash. Findings are not duplicated here.
- **Result snapshot:** `QFFRepository/.data/`, overridden for snapshot storage by `QFF_DATASET_PATH`. The separate LanceDB table `expert_research_snapshots` has string columns `snapshot_id`, `definition_id`, `created_at`, `content_hash`, `payload_json`. Snapshot payload is `{version: 1, criteria, steps}`.
- **Completed step:** `{operation, criteria, question?, completed_at, result}`. Operations are `search`, `expand`, `narrow`, `ask`; the first step must be `search`. `result` is the existing Expert response, including its request ID, findings, classifications, evidence, unknowns and source revisions. UI reconstruction uses the same merge rules as live research.

These are completed request records, not durable background jobs. Source quotations remain analytical evidence; arbitrary raw profile/Buddy fields are rejected. Fixture identity IDs remain ordinary strings. Research/snapshot UUIDs are separate from identity IDs.

## API

Expert exposes:

| Method and route | Contract |
| --- | --- |
| `GET /api/v1/research/saved` | `{definitions: [...]}`, most recently updated first. |
| `POST /api/v1/research/saved` | `{definition_id, snapshot_id, expected_revision, name, payload}` → saved definition. New definitions use expected revision `0`. Names are nonblank, at most 120 characters. |
| `GET /api/v1/research/saved/{definitionId}?snapshot_id=...` | `{definition, opened_revision, snapshot}`. Omit snapshot ID for latest. Requested versions must belong to the definition. |

Expert calls QFF Repository at `QFF_REPOSITORY_API_URL` (default `http://127.0.0.1:7182`):

| Method and route | Contract |
| --- | --- |
| `PUT /api/v1/expert/snapshots/{snapshotId}` | `{definition_id, payload}` → `{snapshot_id, definition_id, created_at, payload}`. Same ID/content is idempotent; changed content/definition returns `409`. |
| `GET /api/v1/expert/snapshots/{snapshotId}` | Same snapshot envelope, or `404`. |
| `GET /api/v1/health` | Handler availability only; does not test disk writes. |

All routes retain local fixture guards and require no production authentication. The saved library is shared local fixture research, not a per-specialist authenticated store. Expert service URLs must use loopback. The browser calls Expert only. Neither Expert nor its UI opens LanceDB or identity files.

## Failure and consistency

1. Expert compares `expected_revision` with the current definition. Stale saves return `409` without overwriting later versions.
2. Expert persists the immutable result snapshot through QFF Repository.
3. Only after that succeeds, Expert atomically publishes the JSON definition with a temporary file and rename.
4. A repeated snapshot ID with the same content returns the existing save. The UI retains the pending save ID on failure, so a lost successful response can be retried without creating another version.

This is not a transaction across two stores. An interruption between result storage and definition publication can leave an unreferenced snapshot. Retrying the unchanged request repairs publication; automatic orphan cleanup is not implemented. Each service serializes its writes within one process; multiple concurrent service processes are not supported. Failures retain the current visible results and do not show Saved.

Save bodies are limited to 8 MiB; oversize data fails explicitly. Each version contains its full completed history, so growth is bounded by that request limit rather than silently dropping findings. No retention policy, backup, delete, export, automatic refresh, queued execution or cancellation is added.

## Schema rollout and verification

The results table is created idempotently on first snapshot access. Existing canonical model tables, including `runs`, are unchanged; no identity JSON migration is required. Both runtime storage directories are gitignored. Keep both the definition directory and LanceDB dataset to retain saved research; source/seed files cannot recreate historical findings.

Unit tests use disposable directories and real LanceDB to check persistence, immutable writes, retry deduplication, revision conflicts, interrupted publication, invalid data and cross-definition rejection. The browser check uses real UI/service hosts, synthetic AI/identities and a disposable LanceDB dataset to verify Save, lost-response retry, reload, older/latest versions, preserved evidence and zero AI calls when opening snapshots. It also verifies that source identity/Buddy files are unchanged.
