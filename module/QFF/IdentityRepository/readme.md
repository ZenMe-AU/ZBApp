# Identity Repository

## Overview

The Identity Repository is the API for identity-owned source records. The local adapter supports existing fixtures, the [QFFIdentity Profile Editor](../QFFIdentity/readme.md#implemented-profile-editor), and [AI Buddy chat/diary with private file memory and explicit recommendation approval](../QFFIdentity/ai-buddy-design.md), using the same identity folders and persistence implementation. Production sign-in, authorization and full QFF inference provenance remain planned in the [canonical ontology implementation plan](../plan-canonical-ontology.md).

## Expert research integration

See the [workspace design architecture](./design-architecture.md) for the agreed all-fixture search workflow, repository responsibilities and remaining contracts. This documentation does not implement the integration.

## Business Context

See [business-context.md](./business-context.md) for the users, systems and domain boundaries.

**Summary:** Customers control their own preferences through direct editing or AI Buddy assistance. Analysts read profiles for analysis. All changes are revision-checked and atomic. Buddy proposals require explicit approval before becoming saved preferences.

## Functional Requirements

| Local API | Behavior |
| --- | --- |
| `GET /api/v1/health` | Report that the Identity Repository HTTP service is responding; does not check fixture configuration or storage. |
| `GET /api/v1/profiles` | List available fixture selectors as `profile_ids`. Each is also a simulated external ID. |
| `GET /api/v1/profiles/{externalId}` | Resolve the ID and return identity, relations, preferences, properties `revision`, `identity_revision` and whole-document `profile_revision`. Include `profile.personas` only when optional test context is present, for compatibility with the scripted baseline. |
| `POST /api/v1/profiles` | Create a fixture from a top-level `external_id` and `identity`, `relations`, and `properties` objects. The API sets each document's internal `identity_id`; callers need not supply it. An optional `personas` document is written as test context. Missing preference GUIDs are assigned; duplicate profile IDs are rejected. |
| `PUT /api/v1/profiles/{externalId}/preferences/{preferenceId}` | Resolve the fixture ID and update an existing preference's keyword, definition, kind, and persona affinities. Supply the revision in `If-Match`; reload on `412` before retrying. |
| `POST /api/v1/profiles/{externalId}/preferences` | Add a preference with the same editable fields and properties `If-Match`; generate a stable GUID and return `201 { preference_id, revision }`. |
| `DELETE /api/v1/profiles/{externalId}/preferences/{preferenceId}` | Delete a single preference under properties `If-Match`; return `{ revision }`. |
| `PATCH /api/v1/profiles/{externalId}/identity` | Edit optional name, summary, gender, location, occupation, age and custom `details` using `identity_revision` in `If-Match`. Return `{ identity_revision }`. Omitted fields are preserved; null or empty text clears a field. |
| `DELETE /api/v1/profiles/{externalId}` | Require `profile_revision` in `If-Match`, lock source files, check the whole profile, and remove it. Return `204`. |
| `GET /api/v1/ai-assistance` | Return sanitized configuration availability; never call the model or expose keys. |
| `GET /api/v1/profiles/{externalId}/buddy/memory` | Return saved conversations, diary entries, recommendations and a memory revision; no provider call. |
| `POST /api/v1/profiles/{externalId}/buddy/messages` | Save the user entry, read the selected profile and structured context v2, call the provider, and store the reply/recommendations. Failed calls preserve the entry. Request UUIDs prevent duplicate entries on retry. Confirmed preferences are unchanged. |
| `POST /api/v1/profiles/{externalId}/buddy/proposals/{proposalId}/review` | Refresh a pending recommendation's source, comparison and properties revision for later explicit approval. No model call. |
| `POST /api/v1/profiles/{externalId}/buddy/proposals/{proposalId}/archive` | Preserve the recommendation and remove it from pending review. |
| `POST /api/v1/profiles/{externalId}/buddy/proposals/{proposalId}/restore` | Return an archived recommendation to pending review without approval. |
| `POST /api/v1/profiles/{externalId}/buddy/approvals` | Require explicit confirmation of a server-bound proposal. Atomically add approved wording, preserve superseded source records, and store an idempotency receipt. |
| `DELETE /api/v1/profiles/{externalId}/buddy/conversations/{conversationId}` | Require memory `If-Match`; delete the conversation and recommendations without archive history, preserving archived/restored records and approved preferences. |

Preference writes accept `keyword` (1–120 characters), `definition` (1–4000), one of `interest`, `want`, `value`, `boundary`, up to 50 unique context affinities, and optional `want_type` for wants. Each affinity retains a signed number between -1 and 1 and a context name of at most 120 characters; the empty name is identity-wide. Identity text fields allow 200 characters (summary: 4000); age is an optional integer from 0 to 150. Optional `details` uses unique labels (trimmed, Unicode-normalized, case-insensitive) and holds up to 50 `{ label, value }` pairs (120/4000 characters). IDs, provenance, relations and approved personas are preserved during these ordinary edits. All requests retain the existing 64 KiB body limit.

Missing `If-Match` revisions return `428`, stale revisions `412`, and concurrent writes `409`. The editor preserves unsaved input on failure and requires an explicit reload/review before another save. Properties and identity revisions are independent; whole-profile deletion also checks relations, optional test context, both Buddy files and all owned contact records. The ordinary profile response does not expose Buddy messages.

Preference validation errors return `{ error, fields }`, where `fields` maps editor keys such as `keyword`, `definition`, or `personas.0.persona` to English messages using Title, Description, Category and Context. Validation is shared with the frontend. Manual additions and edits reject new normalized duplicates under the existing write lock (`409` with field feedback), and trim outer whitespace before saving. Existing duplicate source records are not merged or reassigned automatically; edits that retain their existing collision are allowed. Empty `personas: []` means no affinity is set, while an explicit empty Context name is Identity-wide.

Preferences optionally carry `want_type: wish | goal` when `kind` is `want`; old records need no migration. Buddy approvals add `buddy_approval: { proposal_id, approved_at }` and, for refinements, `supersedes`/`superseded_by` links. Those lifecycle fields are server-owned. Read responses retain historical records; consumers should exclude `superseded_by` records from active lists and matching. Full persisted QFF inference references and multi-source consolidation remain planned.

## Application Architecture

A TypeScript/Node.js Azure Functions app serves [tracked JSON fixtures](../Identities/). The resolved internal `identity_id` selects `Identities/<id>/` and the `<id>-*.json` files in it. The external ID is not a field in those documents. `*-test-context.json` is optional and is not part of the preference revision. Derived vectors and mappings belong to the [QFF Repository](../QFFRepository/readme.md), not the identity files.

Buddy stores conversations and recommendations that have never been archived in `<id>-buddy.json`. `<id>-buddy-archive.json` stores the authoritative lifecycle record of each recommendation that has been archived, including a restored pending record or its later approved state. Both files use locks, atomic rename, owner-only `0600` permissions, a 5 MiB limit each and Git exclusions. They are plaintext personal data; include both in private backups. Archive transitions retain content, provenance and an `archived`/`restored` event history. Approval preserves the initial proposed preference/category alongside the approved wording. The Archive UI filters current archived/dismissed states; restored records appear only in pending review. Keeping restored lifecycle records in the archive file avoids a two-file move that could lose a recommendation after a crash. Older archived/dismissed records migrate on read without deleting content. Custom roots need their own ignore rules.

Production will resolve a verified, provider-scoped login ID (Entra ID or social login) to a separate internal `identity_id` and enforce access through the API. Fixture mode uses the same value for both IDs without authenticating anyone.

## Technical Guidance

- With Azure Functions Core Tools installed, set `FUNCTIONS_WORKER_RUNTIME=node` and `QFF_FIXTURE_MODE=1` in your shell. From this folder, run `pnpm start` (port 7181, loopback only) or `pnpm test` for the repository tests.
- `QFF_IDENTITY_ROOT` optionally selects a different source directory; the default remains `module/QFF/Identities`. The browser regression check sets this to a disposable empty directory and cleans it up. It uses the same JSON repository, not a parallel store.
- The fixture resolver has no authentication. It accepts the selected profile ID only for local development and refuses hosted Azure requests (`WEBSITE_SITE_NAME`) or requests without fixture mode. Production deployment needs the planned verified identity/ownership resolver.
- Run `pnpm run migrate:fixtures` to prepare Contacts directories, assign missing preference GUIDs and remove legacy vector fields. It is safe to rerun on the synthetic fixtures.

### AI Buddy workstation settings

AI Buddy runs in this local Functions process. Configure each developer machine in `local.settings.json` using [local.settings.json.example](local.settings.json.example); copy it only when no local file exists, otherwise merge its keys. The real file is Git-ignored. `AzureWebJobsStorage=UseDevelopmentStorage=true` points the Functions host at local Azurite (port 10000); the HTTP API works without it, but the host logs its storage health check as unhealthy. `languageWorkers__node__arguments=--inspect=7180` lets the VS Code **Start** launcher attach its debugger to the Node worker. Its `Values` use strings: `QFF_AI_MODE=live` enables the configured provider; missing mode, `disabled` and the former design-only `sample` value make no model calls. `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` and `LLM_TIMEOUT_MS` configure the OpenAI-compatible endpoint on the backend. The tracked example defaults to disabled.

For DeepSeek, set the base URL to `https://api.deepseek.com` and model to `deepseek-flash`. Direct DeepSeek requests disable thinking, cap output at 1,536 tokens and request JSON. Buddy sends all saved conversation context and asks for concise replies; it never retries paid requests automatically. These controls reduce per-message usage, but do not impose a monthly spending cap. See [Buddy setup and cost controls](../QFFIdentity/ai-buddy-design.md#workstation-setup).

For Gemini, set the base URL to `https://generativelanguage.googleapis.com/v1beta/openai/` and, for example, model `gemini-2.5-flash`. Put the Gemini API key in `LLM_API_KEY`. Direct Gemini requests cap output at 1,536 tokens, request JSON and minimize thinking (`none` for Gemini 2.5, otherwise `low`).

See the [implemented Buddy design](../QFFIdentity/ai-buddy-design.md) for configuration validation, request/response shapes, bounds, memory and approval behavior. Restart the local Functions host after settings changes. Chat/diary entries and recommendations persist in the private Buddy file across worker restarts, including while waiting for later review. Only explicit approval writes confirmed preferences through the existing repository lock and atomic replacement. The properties approval receipt is authoritative if the separate memory-status update is interrupted. Missing AI configuration still permits diary saving; it never generates a sample response.

## Design decisions

- **Stable source IDs:** Preserve valid internal `identity_id` values and assign each preference an opaque, immutable GUID. Do not derive preference IDs from wording or array position; derived records link by ID without copying the authoritative source.
- **Identity-wide scope:** An affinity entry with `"persona": ""` applies to the identity without requiring a named persona or test context.
- **Identity resolution:** Only fixture mode treats the caller-supplied external ID as the internal ID. The production resolver must use verified login claims, not an ID supplied in the request body or path as proof of identity.
- **Revision-checked writes:** Check the revision under a per-file lock and replace the file atomically so concurrent saves cannot silently overwrite one another. Reject stale revisions.
- **Derived-data invalidation:** Source edits and deletions make QFF-derived data stale. Reconcile it during a full refresh rather than tracking stale state on every derived record or requiring immediate propagation.


## Owned contacts and recommendation targets

Contacts use the existing identity and properties formats with an additional `owner_identity_id`. They are the owner's knowledge, not a reference that grants access to another person's profile:

```text
Identities/
  <owner-id>/
    contacts/
      <contact-id>/
        <contact-id>-identity.json
        <contact-id>-properties.json
    <owner-id>-buddy.json
    <owner-id>-buddy-archive.json
```

`GET/POST /api/v1/profiles/{externalId}/contacts` lists or creates contacts. Creation accepts `{ contact_id?, identity: { name, age?, gender?, location?, occupation?, summary?, details? } }`; omitted IDs are derived from the name (for example `josh`, `david-wu` or `김민수`), adding `-2`, `-3`, etc. for occupied paths. `GET/PATCH .../contacts/{contactId}` reads or edits a contact; PATCH uses the contact's `identity_revision` in `If-Match`. Missing, stale or concurrent revisions follow existing 428/412/409 responses. Creation requires a name and rejects a reused ID. Ordinary edits preserve preferences and unmodified metadata. Directory and file symlinks, traversal and mismatched ownership are rejected. Contact writes share the owner's identity lock with profile deletion. Contact changes affect whole-profile deletion revisions.

New identities get an empty `contacts` directory. Existing `Contacts` directories remain readable; the existing fixture migration safely renames them to `contacts`. If both spellings exist as different directories, it stops without merging or deleting either. Contact JSON files are not excluded by the existing Git rules: synthetic fixture contacts can be tracked intentionally. Real personal contact data should use a private root. No existing identity is copied into another identity's contacts, no contact is automatically created, and no Relations data is migrated or deleted.

Buddy's context is built by `src/buddy-context.ts` on every new generation. It verifies the owner directory before reading the current identity, active and superseded preferences, all stored conversation/diary messages, all current user's contact details and all recommendation decisions. There are no name/keyword gates, recent-message slices, top-4 memory selection, last-30 decision slices or 12k/48k character limits. Current conversation messages are included once, separately from other conversations. Each message has source IDs and dates; current preferences and history are separated. Superseded preferences are historical, and pending/archived proposals are not facts. Operational receipts, usage logs, legacy test narratives, arbitrary repository files and other identities' authoritative records are not model context.

`context_version: 2`, `owner_identity_id`, `loaded_at`, source revisions and coverage counts make the loaded data inspectable. UI Usage reports actual serialized characters and provider-reported tokens without pretending that an app character count is a model token limit. If the provider rejects context size, Buddy reports that explicitly and retains the entry. Full context can cost more tokens and exceed the configured model's capacity; no automatic truncation or paid retries occur. Existing request-body, storage, per-entry and response limits remain resource/validation limits, not context-selection filters. A completed request ID still replays its saved result without another model call.

Preference proposals may carry server-bound `target_contact_id` and `target_name`. A target must belong to the current user's contacts. The model can resolve pronouns from the supplied conversation, with instructions to ask when ambiguous; the server still requires exact user-message evidence and human approval. Review and approval load that contact's properties revision and reuse the existing duplicate checks, source supersession and receipt mechanism.

Contact fact proposals use `proposal_type: "contact_update"`, category `contact`, and `contact_update: { field, previous, value }`. Supported fields are name, age, gender, location, occupation and summary. They appear in Recommendations with a before/after value and can be edited, archived, restored and explicitly approved. Approval uses the contact identity revision and updates only the bound field in the owner's contact identity file, storing an idempotency receipt. The request cannot redirect the contact or change the bound field. A stale contact requires **Review latest**. Original proposal content and unrelated fields remain intact. New contacts can also be proposed through Buddy; custom detail labels are managed in Contacts. No automatic profile linking occurs.

AI-created preference contexts remain limited to existing contexts; unknown ones become Identity-wide. This is different from the replaced context-loading mechanism. Existing Context and Relations source data is preserved. No new authentication or sharing permissions are introduced: production login-based authorization remains outside the existing local fixture-only model.

Validation: `pnpm test` includes contact CRUD, persistence, ownership/path isolation, AI context coverage, contact approval, duplicate handling and archive/restore lifecycle tests. The QFFIdentity browser check additionally exercises real UI → Functions → files, contact edit conflicts, mobile layouts, Archive filters/restoration and existing Buddy regressions against a disposable identity root and controlled provider.


### Synthetic context demonstration

Run `node src/context-demo.ts`. It creates an isolated temporary repository with synthetic DM/ET profiles, `DM/contacts/ET`, `DM/contacts/MR`, a name-based contact and `ET/contacts/DM`. A controlled provider proposes ET's location change, the script verifies no write before approval, approves only DM's owned ET contact, and captures the next request with the latest location. ET's actual identity file is compared byte-for-byte with its original. Output includes the directory path, `demonstration.json`, `context-before.json` and `context-after.json`. It never reads the real identity root or calls a paid provider.


Buddy can propose a new person through `contact_creates: [{ identity: { name, age?, gender?, location?, occupation?, summary? }, evidence, reason }]`. Exact user evidence must contain the proposed name. Questions and uncertain identity references must not be treated as established personal facts. These become `contact_create` recommendations, with a server-generated name-based contact ID, chosen from the reviewed name at approval. They persist across reload and support Archive/Restore before approval. Reviewers can edit all proposed fields, then submit `{ proposal_id, revision, confirmed: true, contact_create }` to the existing approvals endpoint. Approval creates both contact files atomically under the owner's lock, with a `buddy_contact_creation` receipt for recovery and retry safety. Original proposed content remains in recommendation history. Name matching normalizes case, Unicode and whitespace to suppress repeated pending/archived/existing contacts; a contact added manually before approval produces a conflict, never an overwrite. Distinct people sharing a name need a distinguishing name. Buddy does not guess another person's authoritative identity ID; use the Contacts form with a known ID when needed. No migration or new dependencies are required.

Contact folder IDs are chosen at creation and remain stable after later display-name edits. Buddy uses the name reviewed at approval; manual creation still accepts an explicit ID. Name-derived IDs retain letters and numbers (including Korean), replace separators with hyphens, and avoid existing paths under the owner write lock.


### Reply feedback

The existing Buddy messages endpoint also accepts `{ request_id, conversation_id, feedback: { kind, target_request_id }, mode?, diary_date?, diary_focus? }`. Kinds are `too_generic`, `misunderstood` and `more_specific`; the server supplies the button text and requires a completed target reply in that same owned conversation. Diary requests retain the original diary metadata. Each click appends a feedback turn with its own idempotent request ID, preserving the original question/reply. Failed generation can be retried with that same request ID; usage records each actual attempt.

Context includes `rewrite_request` (original question and selected previous reply) and `conversation_feedback` for this conversation. Feedback in other conversations remains tagged historical memory and does not set the active conversation's style. Feedback turns are excluded from quoted user evidence for preference/contact extraction. Rewrites never generate new recommendations, even if the provider returns them. Existing recommendations remain independently reviewable; feedback is not approval, rejection, a new preference or model training. Old Buddy files remain readable; optional turn metadata requires no migration.


### Missing Info ingestion and question preparation

`POST /api/v1/profiles/{externalId}/missing-info` persists the original request, then awaits one Buddy rewrite containing only `owner_identity_id` and `original_question`. It retains the original question ID/text and links the generated `buddy_questions` entry through `source_ids`. Existing fixture-mode guards and repository ownership checks apply; production login remains deferred.

Dashboard Chat can use the same ingestion endpoint with optional `source: { kind: "dashboard_chat", run_id, message_id }`. Its question ID is a stable owner/run/message-scoped UUID, not a fabricated Quest question. Dashboard resolves the target identity from its selected run and agent; QFF retains the original text and provenance under that owner. Repeating an unchanged request does not duplicate the question or invoke Buddy again; changing an existing question's source is rejected. Existing Quest entries without source metadata remain compatible. This adds an optional JSON field and requires no migration.

The response includes `rewrite.status`: `ready`, `processing`, or `failed`. A persisted request whose rewrite is pending/failed returns **202**, so Dashboard keeps it deferred instead of answering or dropping it. Dashboard allows 130 seconds for this call, covering the provider's maximum 120-second timeout. This is an awaited operation, not an untracked background promise. No new queue service is introduced.

Missing Info requests may also include `missing_information` (up to 500 characters) and `reason` (up to 1000 characters), supplied together. These record the assessing agent's description of the gap and its brief user-facing explanation, not new facts about the person. They survive Buddy wording preparation, retries and reloads. Duplicate requests keep the first explanation; a supplied assessment can fill an older record that has none without increasing request counts or changing its status. Editing the original question replaces or clears stale explanation fields. Older records remain valid, require no migration and are not retrospectively assigned invented reasons.

A private, persisted `rewrite_attempt` lease prevents concurrent duplicate model calls; it can be reclaimed after 150 seconds following a crash. `rewrite_failed` records retryable failures without storing provider error details. Edited source text invalidates its generated links and supersedes an in-flight rewrite. Unchanged requests with generated wording make no additional model call. Identical generated wording merges source links only within the same owner.

`POST /api/v1/profiles/{externalId}/missing-info/prepare` prepares **one** outstanding original per call. Use this for retry or a bounded backfill of older source-only records; repeat while the question-list response reports pending work. Stop and investigate failed responses rather than retrying continuously. `GET .../missing-info/questions` remains AI-free and includes `preparation: { pending, failed, processing }` alongside the page. No raw source text is exposed in grid rows.

Optional fields extend the existing private `<id>-missing-info.json`; no database migration is required. Back up existing files before a bulk backfill. Preparation does not change identity, preferences, contacts or source resolution status. Reconciliation after approval still uses the separate existing review workflow; its 100-source/60,000-character guard remains. JSON file scanning and the 5 MiB write limit remain local-fixture constraints, not a claim of production-scale storage.

## Minute-batched embedding notifications

The optional `QFF_INDEX_SYNC_ENABLED=1` timer reconciles profile fields and active preference revisions every minute. It persists pending notifications and delivers one coalesced batch to QFF Repository, independently of profile saves. Direct JSON edits and deletions are included; Buddy and contact content is excluded. `POST /api/v1/index/refresh` forces a reconciliation. See [Semantic Derivation](../SemanticDerivation/README.md) for setup, recovery and consistency limits.
