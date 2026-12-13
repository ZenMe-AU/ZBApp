# Expert configuration storage

Implemented 11 December 2026. Expert configurations use the existing QFF Repository LanceDB dataset, through its API. No separate database or Identity Repository changes are required.

```mermaid
flowchart LR
  UI[Expert UI] --> Expert[Expert API]
  Expert --> Repository[QFF Repository API]
  Repository --> Dataset[Existing LanceDB dataset]
  Dataset --> Config[expert_configurations]
  Dataset --> Research[expert_research_snapshots]
  Legacy[Legacy Expert JSON backups] -. Import missing IDs once per Expert process .-> Expert
```

## Stored data

`expert_configurations` is created additively with `openDataset()` in the same dataset used by research snapshots and embeddings (`QFF_DATASET_PATH`, or the existing default). Columns are `expert_id`, `revision`, `deleted`, `version`, `name`, `definition`, `expert_type`, `match_threshold`, `created_at`, and `updated_at`.

The version-1 API object retains stable IDs, name, `definition` (the saved question/matching criteria), optional legacy `expert_type`, `match_threshold`, revision and creation/update timestamps. The current UI has one saved question per Expert; no new multi-question editor or agent type is introduced. The minimum match setting is an integer from 0 to 100, default 80. Selecting a saved Expert restores its question and threshold; Save Expert persists changes. Reset starts a new unsaved Expert at 80. Browser local storage is no longer used for this setting.

Research's versioned manifest JSON and immutable result snapshots remain unchanged. Identity profiles, Buddy data, matching logic and embedding tables are unaffected.

## Viewing the table

The table is `expert_configurations` in the existing QFF Repository dataset. With the default local configuration, its directory is `module/QFF/QFFRepository/.data/expert_configurations.lance/`. Lance stores binary data and metadata here; this directory is not an editable JSON file. `QFF_DATASET_PATH` overrides the dataset location when configured on the backend.

| View | How to open | What it shows |
| --- | --- | --- |
| Expert UI | [Local Expert UI](http://127.0.0.1:5191/) → Saved experts → select an Expert | Restores the saved question and minimum percentage. Open Save Expert to inspect its name and matching criteria; Cancel closes without saving. |
| Repository API | [Active Expert configurations](http://127.0.0.1:7182/api/v1/expert/configurations) | JSON payloads for active Experts, including ID, name, definition, threshold, revision and timestamps. Deleted records are excluded. |
| Expert API | [Expert list](http://127.0.0.1:7191/api/v1/experts) | The same configurations through the API used by the UI. The response retains the `agents` key for compatibility. |

There is no dedicated database-table browser in the current Expert UI. For a tabular inspection, run the following from the repository root. It reads the existing LanceDB table without creating a dataset or changing records. If the backend uses a custom dataset, set `QFF_DATASET_PATH` to that same path before running it.

```sh
cd module/QFF/QFFRepository
node --input-type=module <<'JS'
import { connect } from '@lancedb/lancedb';
const db = await connect(process.env.QFF_DATASET_PATH || '.data');
console.log('Tables:', await db.tableNames());
const table = await db.openTable('expert_configurations');
console.table(await table.query().where('deleted = false').toArray());
JS
```

Name, question (`definition`) and threshold are separate physical columns, visible directly in DBCode. Refresh the connection/table schema after migration. `expert_type` is retained only for historical compatibility; the save dialog does not ask for a type. An unfiltered direct table query includes deletion tombstones; the example above, UI and list APIs exclude them.

`expert_research_snapshots` is a different table for saved Research results. It is created when first needed, so it may not appear in a dataset that has no saved Research snapshots. Identity profiles and preferences remain in Identity Repository JSON.

## APIs

| Expert API | QFF Repository API | Behavior |
| --- | --- | --- |
| `GET /api/v1/experts` | `GET /api/v1/expert/configurations` | List active configurations as `{ agents: [...] }`; retain the existing wire name for compatibility. |
| `POST /api/v1/experts` | `POST /api/v1/expert/configurations` | Create/update using `expert_id`, `name`, `definition`, `match_threshold`, `expected_revision`. |
| `GET /api/v1/experts/{id}` | `GET /api/v1/expert/configurations/{id}` | Read a configuration; unknown/deleted IDs return 404. |
| `DELETE /api/v1/experts/{id}` | `DELETE /api/v1/expert/configurations/{id}` | Delete using `{ expected_revision }`; stale revisions return 409. |
| Internal migration | `POST /api/v1/expert/configurations/import` | Import a full legacy version-1 configuration only when its ID is absent. |

Create uses expected revision 0. Updates require the current revision; an identical retry returns the existing configuration. Writes are serialized in the local Repository process and committed using LanceDB merge/update operations. Delete clears configuration columns to null and retains only an ID/revision tombstone. Identical delete retries succeed; legacy import never overwrites existing rows or resurrects deleted ones.

The save dialog exposes Delete Expert for an existing configuration and asks for confirmation. Failed save/delete requests preserve the current editor and report technical details in the developer console. No AI calls occur for configuration CRUD.

## Legacy table migration

On first access, the Repository removes the retired `purpose` column from `expert_configurations` in place. The table keeps its existing IDs, names, matching criteria, minimum percentages, legacy type metadata, revisions, timestamps and deletion markers. Legacy JSON and payload imports ignore `purpose`. Search and Ask twin use the visible matching criteria without adding hidden context. Historical Research snapshots and original JSON backups are unchanged.

On first configuration access, the Repository opens the existing table and detects `payload_json`. It validates all active records, adds missing nullable columns, copies the supported fields and drops `payload_json` only after the copy succeeds. IDs, revisions, timestamps and deletion tombstones are preserved. A retry after interruption uses the retained payload to finish the migration. Invalid payloads stop migration without dropping the original content. Empty tables are supported. Fresh datasets start with the column schema. Current API responses omit `purpose`.

Back up the dataset before upgrading and stop old Repository writers; older writers may still expect `payload_json` or `purpose`. Migration uses the existing single-process fixture writer model, not a multi-instance migration coordinator. Research snapshot payloads remain unchanged.

## Existing JSON migration

Before the first configuration request in an Expert process, the service reads and validates the existing `QFF_EXPERT_AGENTS_ROOT` directory (default `func/.data/agents`). It imports existing records through the Repository API. Source files remain unchanged as backups; new saves write only to LanceDB. Existing DB records always win, even when an import is retried after a partial failure or restart. Invalid files or an unavailable Repository fail the request and retain the files; there is no fallback to file writes.

Legacy Experts have no per-Expert match percentage, so they receive 80. The old browser-global percentage cannot reliably be assigned to individual Experts and is not imported. Select a migrated Expert, set the desired percentage, and save it to persist an override.

## Access and operational limits

Both APIs retain their existing local fixture-only guards (`QFF_FIXTURE_MODE=1`, no hosted `WEBSITE_SITE_NAME`). Expert calls only a configured loopback Repository endpoint. Configurations are shared within this fixture workspace, just as the previous file store was; there is no claim of production login or per-user isolation. Multiple hosted writer instances and production ownership enforcement remain deferred.

Use the established dataset backup procedure for the existing LanceDB directory. Legacy JSON backups are not updated after migration and are not a substitute for backing up subsequent DB edits.

## Verification

- Repository tests use a disposable real LanceDB dataset: create/update, concurrent retry/conflict, separate-process read, deletion/retry, tombstones, migration, invalid input and unchanged canonical tables.
- Expert tests cover migration retry, preserved original files, corrupt input, loopback restrictions and propagated conflict errors.
- Browser integration uses real temporary APIs and LanceDB with synthetic AI: legacy migration, configuration save/reload, restored question and threshold in a separate browser context, deletion and import retry. Existing Matcher, IDT, Missing Info and Research flows remain covered.
- On the development workspace, the two existing Expert JSON records were imported; original fields/revisions/timestamps and both backup files were verified unchanged. The Expert and Repository APIs returned the same two records. No live identity or matching data was changed for this verification.

- Column migration verification: 3 active local Experts and 1 deletion tombstone were preserved. All original configuration values matched after migration; file hashes for every other table were unchanged. A full dataset backup was taken before migration. Repository tests passed 12/12, including interrupted, invalid, empty and deleted-only legacy tables; browser integration passed using synthetic AI.
