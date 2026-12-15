# QFF Identity AI Buddy

## Missing Info

The **Missing Info** navigation page lists original unanswered Quest questions, semantic groups, Buddy summary questions, priority and per-question resolution. It reuses the Archive table styling, with expandable originals, status filtering, loading/retry feedback and a mobile layout. **Discuss with Buddy** prepares an editable chat draft; **Ask in 7 days** postpones follow-up without losing questions.

Each identity owns an optional private `<id>-missing-info.json` beside its existing JSON files. It is a work queue, not a second personal memory: confirmed information remains in the original identity/properties files. Records retain Quest question IDs and text; retrying a question does not inflate priority. Priority is the number of distinct unresolved originals in a semantic group, with recent questions breaking ties. Grouping and summaries use the configured Buddy provider; no embeddings service or new database is required. Original questions survive failed analysis. Writes use the existing file lock, atomic rename and owner checks; this file also participates in whole-profile deletion revision checks.

Dashboard assesses a received question against the agent's own confirmed run snapshot before answering. Supported answers require exact source citations. Missing facts are recorded through an authenticated Dashboard agent operation which checks Quest access and reads canonical question text; caller-supplied identity/text cannot redirect that write. Known-but-private information is skipped, and provider failures are errors rather than missing facts. Semantic sufficiency and disclosure classification still depend on the model; exact citations check provenance, not logical entailment.

Buddy rechecks a queue when new questions or approved profile revisions arrive, and includes only the current identity's queue in chat. It may ask one relevant summary question, respects conversation requests to defer, and suppresses repeated automatic prompts for 24 hours per question and for the next three conversation turns. Explicit preferences in chat can be saved directly. Inferred preferences use the reviewed approval path. Explicit personal fields use `identity_update` recommendations with quoted user evidence, an editable value and revision-checked approval; only the selected user's field changes. Pending or archived recommendations never resolve questions.

After approval, Buddy evaluates each original question against current saved facts. It retains exact evidence references and leaves partially answered groups open. An analysis outage never rolls back an approved save: the UI reports that Missing Info needs review. **Review with Buddy** retries analysis. Saved fact changes invalidate analysis; deleted or superseded evidence can reopen questions.

New knowledge applies to the **next new Dashboard test**, whose QFF snapshot is freshly loaded. Previously deferred question IDs remain excluded from automatic answering, even after resolution. No answer is sent back to an old Quest question. Contacts and automatic contact creation are not part of this workflow. Local fixture-only API restrictions remain unchanged; production login is still separate work.

API additions under `/api/v1/profiles/{externalId}`:

- `GET /missing-info`: owned queue, grouped view and analysis freshness.
- `POST /missing-info`: idempotent original question recording.
- `POST /missing-info/organise`: semantic grouping and resolution against saved facts.
- `POST /missing-info/later`: postpone selected original question IDs for seven days.

No migration is required: absent queue files mean empty queues. Private queue JSON is ignored by Git. Verification uses synthetic identities, temporary storage, the existing backend tests, `missing-info.test.ts`, Dashboard knowledge/access tests and the real browser → Functions → JSON workflow in `missing-info-browser-check.mjs`.

## Implemented scope

AI Buddy is a self-service conversation and diary inside QFFIdentity. It reads the selected user's saved personal information, active preferences and relevant conversation memory, asks follow-up questions, and collects recommendations. Recommendations stay separate from confirmed preferences until the user reviews their evidence, category, description, context and similar records, optionally edits the wording/category, and chooses **Approve & save**. They can be reviewed later or archived.

The Recommendations view shows pending items in equally sized cards, with consistent description fields and actions aligned at the bottom. Approved and archived items leave this review queue. Archived items retain their original proposal content and metadata in a separate table; approved preferences are available in Preferences.

The interface has **Chat**, **Diary**, **Recommendations** and **Archive** views. Inside AI Buddy, the header holds **Profile Organizer**, **AI usage** and **History**. History opens a right-hand panel (a column on wide screens, a drawer on narrow ones) with the **Chat** and **Diary** tabs, **New chat**, **New diary entry** and the saved conversations, each with a delete button. Diary entries have a date and a focus: **What happened today** or **Hopes for the future**. Both can lead to tentative preferences; an event alone does not establish a lasting like or dislike. User entries are saved before calling the model, so diary writing remains usable when AI is unavailable.

The chat UI shows the outgoing message immediately, then a replying indicator. The composer stays editable for the next draft while submission is disabled. Once the complete validated reply arrives, the client reveals its text over at most 1.8 seconds; this is a display effect, not provider token streaming, and makes no extra model calls. **Show full reply** and reduced-motion preferences skip the effect. Saved history is never replayed. The transcript follows incoming text only while the user stays near the bottom; reading earlier messages preserves the scroll position. A failed/uncertain delivery stays visible and retries reuse the same request UUID. Reloading memory reconciles an already-saved request after a lost response.

The composer remains anchored at the bottom, including in empty conversations. Its input height and Send/Save entry button dimensions and labels stay fixed across request states; longer drafts scroll within the input. Buddy adds a short confirmation after a direct update is saved. Loading, connection and error feedback lives within the scrolling transcript, so it cannot reduce the transcript viewport or move the composer.

This implementation keeps the vanilla TypeScript/Vite UI, local Functions API and existing Identity Repository. It adds one optional private Buddy document alongside the three source documents, using the same file locks and atomic replacement. It adds no database, framework or runtime dependency. Questionnaire remains a separate communication feature. QFFMatcher is a starter and is not invoked by Buddy.

```mermaid
flowchart LR
    User[Identity user] --> Chat[Chat, dated diary, recommendations and history]
    Chat -->|Entries and review decisions| Buddy[Identity API: Buddy service]
    Repo[Identity source documents] -->|Saved profile and active preferences| Buddy
    Buddy <-->|Save entries, replies and recommendation status| Memory[Private identity-owned buddy.json and buddy-archive.json]
    Memory -->|Recent conversation and relevant older entries| Buddy
    Buddy -->|Bounded request, server-only credentials| Provider[OpenAI-compatible provider adapter]
    Provider -->|Reply, proposed updates and review items| Buddy
    Buddy -->|Validated direct statements and compatible refinements| Repo
    Buddy <-->|Open questions, clarifications and evidence| Gaps[Missing Info]
    Buddy -->|Validate evidence, category, sources and duplicates| Memory
    Memory -->|Durable pending recommendations| Chat
    Chat -->|Explicit approval of reviewed fields| Approval[Conditional approval command]
    Memory -->|Profile-bound proposal and reviewed revision| Approval
    Approval -->|One locked atomic properties write| Repo
    Approval -->|Update approved status| Memory
```

## Classification and source compatibility

| Chat category | Meaning | Existing source representation |
| --- | --- | --- |
| Like | Something enjoyed | `kind: interest`, positive affinity |
| Dislike | Something disliked | `kind: interest`, negative affinity |
| Want | Something to have or experience | `kind: want`, optional `want_type: wish` |
| Goal or ambition | An outcome to achieve | `kind: want`, optional `want_type: goal` |
| Value | A principle guiding decisions | `kind: value` |
| Boundary | A chosen limit | Existing `kind: boundary` |

[Buddy instructions](prompts/buddy.md) and the [classification guide](prompts/classification.md) are reloaded on each request. Profile Organizer uses the same guide. The model selects statement IDs and categories. The server sources direct values from the current user turn and verifies the selected profile, active preference IDs, affinity direction, evidence and revisions before writing. An inferred suggestion still requires review. Prompt edits affect semantic decisions, so test with synthetic identities before sharing changes.

`want_type` is additive and optional. Existing wants without it remain valid and are displayed as “Want or goal”; no migration or inference of old classifications runs. Ordinary edits preserve it while the kind remains `want`, and clear it when the kind changes.

The default context is **Identity-wide**, persisted as the existing `persona: ""`. Named contexts are optional proposals supported by the user's words, visible before approval; they do not create `identity.personas` descriptions. Refinements preserve the original context affinities. Buddy does not require people to fill in values or assign personas.

## Approval and preservation

- A server-generated proposal UUID is bound to one profile and the properties revision read before generation. The model cannot choose the binding or approval ID.
- Pending recommendations persist in the private Buddy document across refreshes, browser closure and worker restarts. They do not expire after 30 minutes and are not included in active preferences or matching inputs.
- `confirmed: true` and a valid pending proposal are required. The approval accepts the final reviewed preference fields, not provider-issued write commands.
- A new addition gets a new preference GUID. A refinement also gets a new GUID; the old record retains its ID, wording, affinities and unknown fields, and gains `superseded_by`. The new record has `supersedes` pointing to the original.
- Each new record stores a minimal `buddy_approval: { proposal_id, approved_at }` receipt. The receipt and supersession change are committed together by the existing file lock and atomic replace. The receipt makes a repeated/lost-response approval idempotent, including after a worker restart. Buddy then records the approved wording and status. These are two separate file writes, not a cross-file transaction: if the worker stops between them, the properties receipt is authoritative and the memory API reconciles the approval on read.
- Active preference lists exclude superseded records; context v2 separates them into preference_history; the read API still returns the preserved history. Ordinary CRUD and existing identity/relations remain intact. Restoring superseded preference versions is separate from restoring archived recommendations.
- A changed properties revision rejects approval with `412`; missing, archived or wrong-profile pending proposals return `404`. **Review latest** refreshes the source and similar-preference comparison without another model call, retains the user's draft wording/category, and requires explicit approval again. Approving one recommendation changes the revision, so older pending recommendations require this review. If a refinement's source has been removed or superseded, the user must archive it and request another suggestion.
- Exact normalized keyword/description duplicates with compatible kind and context/sign are suppressed at generation and rejected under the write lock. Similar keyword overlaps are shown for comparison and require an explicit “separate preference” acknowledgment. The model is also prompted to find semantic duplicates; arbitrary paraphrase detection is not guaranteed without future semantic retrieval. Opposite signs and context differences are not silently merged.

These are local self-service approval receipts and private working recommendations, not QFF-owned canonical inference records. The broader ontology's `inference_ref`, QFF Repository provenance endpoint, multi-source consolidation and QFFLineage generation/approval datasets remain separate future integration work. No fictitious lineage events or canonical inference records are created.

## File memory and retention

The optional conversation file is `Identities/<identity_id>/<identity_id>-buddy.json`, or the same relative location under `QFF_IDENTITY_ROOT`. Recommendations with archive history (including restored pending or later approved records) are stored in `<identity_id>-buddy-archive.json`, containing `version: 1`, `identity_id` and `proposals[]` with their full original content and metadata. Reading an unused Buddy creates neither file; the first submitted entry creates memory and the first archive creates the archive file. Legacy archived/dismissed records move from memory to the archive on the next memory read or write. Existing identity/properties/relations records need no migration.

All updates take the existing Buddy memory lock. Archive replacement commits before archived records are removed from memory. The two files are not a cross-file transaction: if cleanup is interrupted, the archive record wins by proposal ID when reading and during subsequent writes, preventing duplicate or reactivated recommendations. A committed archive is reported as successful even when cleanup of the old pending copy fails. Both files contribute to the memory revision. The API combines them for the existing UI and structured AI decision history; active and Archive views continue filtering by status.

| Stored field | Purpose |
| --- | --- |
| `version: 1`, `identity_id` | Format version and profile binding. |
| `conversations[]` | UUID, title, `mode: chat \| diary`, optional diary date/focus, created/updated times and turns. |
| `turns[]` | Client request UUID, original user text, timestamp, processing/complete/failed status, optional reply/error and temporary generation lease. |
| `proposals[]` | Server proposal UUID, conversation/request link, creation/archive timestamps, category, wording, evidence, reason, source/comparison, properties revision, pending/approved/archived status and approved preference ID. |

Files are written with owner-only `0600` permissions on supported systems. They contain **plaintext**, not encrypted data. `Identities/.gitignore` excludes both Buddy files, locks and temporary files; a custom identity root outside that tree needs its own ignore rules. Backups or transfers that should preserve chat memory and archives must include both optional files and treat them as personal data. The app keeps no transcript copy in localStorage; browser state holds only current UI state and unsaved drafts.

History reopens a saved conversation/diary; its delete button removes it and its active recommendations. Deletion checks the memory revision and preserves archived recommendations and already approved preferences. Full-profile deletion includes both Buddy files, checks a whole-profile revision and locks both files alongside source files. The ordinary profile API includes both files in that revision hash but never exposes their content in its profile payload. Corrupt/unsupported memory or archives are reported and left unchanged, not reset silently.

Limits are 5 MiB per file, 500 conversations per profile, 100 turns per conversation, and 1,500 stored recommendations across memory and archive. The API rejects growth beyond these bounds. There is no automatic expiry or silent history deletion. Larger archives and indexed retrieval are future work.

## Model context and retries

Each turn reloads saved identity information and active preferences. The chosen profile's name, age, gender, introduction, occupation, location, custom details, personas and preferences are included. Contact relations, other profiles, legacy test narratives, and repository files are excluded.

The context builder (`IdentityRepository/src/buddy-context.ts`) reads current saved data on every generation, after verifying the owner directory. Context v2 contains the personal profile, active preferences (including boundaries), superseded preference history, all owned contacts, the complete current conversation, all messages in other saved conversations/diaries and all recommendation decisions. Current-conversation messages are not duplicated in older memory. Dates, source IDs, revisions, `loaded_at` and coverage counts describe what was loaded. Test narratives, operational receipts, usage logs and another identity's authoritative files are excluded.

The former 16-message/12,000-character conversation window, four-entry/4,000-character memory selection, last-30 decisions, named-contact gate and 48,000-character prompt cap have been removed. Context is not silently truncated. The model's real input capacity still applies: provider context-limit errors are sanitized and displayed while preserving the saved entry. Full context may increase token usage. Chat-entry (2,000 characters), diary-entry (6,000 characters), storage and bounded-response limits remain unchanged.

The fixed prompt directs Buddy to use known answers, avoid repeated questions and archived proposals, distinguish events from enduring preferences, and treat unapproved suggestions as tentative. Evidence must quote user text supplied in the supplied context. Future hopes map to wants or goals; sensitive traits and diagnoses must not be inferred from diary events.

Every submission includes a client-generated request UUID. Repeating a completed request returns the saved result without another model call. Failed entries can be retried explicitly using that same ID without duplicating the entry. An in-process guard and a persisted 150-second generation lease prevent simultaneous generations for the same profile; an interrupted attempt can be retried after its lease expires. Generation IDs reject superseded late responses, and deleting a conversation while the provider is responding cannot recreate it. Retries are user initiated, never automatic.

## API and provider boundary

| Operation | Contract |
| --- | --- |
| `GET /api/v1/ai-assistance` | `{ available, reason? }`; checks configuration without calling the model or returning credentials. |
| `GET /api/v1/profiles/{id}/buddy/memory` | `{ revision, memory }`, including saved conversations and recommendations. Does not call the provider. |
| `POST /api/v1/profiles/{id}/buddy/messages` | `{ request_id, conversation_id?, message, mode?: "chat" \| "diary", diary_date?, diary_focus?: "today" \| "future" }`. Diary requires a valid ISO date and focus. Saves the entry first; returns `{ conversation_id, request_id, reply?, error?, proposals }`. Provider failure returns a saved failed turn with `error`; it does not change preferences. Validation/storage errors use non-2xx responses. |
| `POST /api/v1/profiles/{id}/buddy/proposals/{proposalId}/review` | Refresh the pending recommendation's properties revision, source and similar records; returns the updated recommendation without calling AI. |
| `POST /api/v1/profiles/{id}/buddy/proposals/{proposalId}/archive` | Persist `status: archived` and `archived_at`; confirmed preferences are unchanged. |
| `POST /api/v1/profiles/{id}/buddy/approvals` | `{ proposal_id, revision, confirmed: true, category, preference, acknowledge_similar?: boolean }`. Returns `{ preference_id, revision }`. The server checks its proposal binding and reviewed revision under the write lock. |
| `DELETE /api/v1/profiles/{id}/buddy/conversations/{conversationId}` | Requires memory `revision` in `If-Match`. Removes that conversation and its active recommendations, preserving archived recommendations and approved preferences. |

All routes retain the local fixture-mode guard and 64 KiB HTTP body limit. Production verified ownership/authentication remains a prerequisite for hosted deployment, as with the existing editor.

The provider implements the small `BuddyProvider.complete(system, input, reportUsage?)` interface. It follows the project's existing OpenAI-compatible `POST /chat/completions` convention and workstation settings, without importing dashboard orchestration or its mandatory strict JSON-schema response mode. The wire contract is documented by [OpenAI's Chat Completions reference](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create). A model must return JSON text; no tool calling or provider-specific structured output is required. Output is validated, including quoted evidence actually present in a user message, source ownership and affinity ranges. Raw model content is rendered as text, never HTML.

Responses are capped at 32 KiB. Timeout is configurable from 1–120 seconds. Redirects are rejected, provider errors are sanitized, and keys never reach the browser or logs. Provider failure preserves the message for explicit retry. Missing configuration shows an unavailable state while diary saving and manual editing remain usable. Configuring a remote provider sends the selected profile and saved personal memory to that provider. No sample mode, fake chat responses or model calls on page load are shipped in the product.

The prompt treats active preferences as established knowledge and asks Buddy to connect relevant interests naturally, add a useful observation or idea, and avoid rediscovering them or presenting an interest checklist. Replies default to 3–5 conversational sentences and at most two concise recommendations. An explicit request for language, format or brevity (including one sentence) takes precedence over that default, while approval/privacy and the JSON response contract stay mandatory. Direct requests to `api.deepseek.com` additionally disable thinking, cap the entire generated JSON reply at 1,536 output tokens, and enable JSON output. This avoids DeepSeek's default thinking mode and its much larger output allowance. Other compatible endpoints keep their existing provider parameters. A response stopped at the token limit is reported without an automatic paid retry; the entry remains saved. There is no cumulative spending cap, and input tokens are still billed.

## AI usage panel

Chat and Diary include a **Usage** toolbar button that opens an accessible modal dialog. Opening and closing it preserves the composer position, transcript scroll and unsent draft. Escape, Close and a backdrop click dismiss it; keyboard focus returns to the toolbar button. Details scroll inside the dialog on small screens. It shows the last request's model, provider-reported input/output/total tokens, optional cached-input and reasoning counts, a recorded total for the selected conversation, and per-message attempts. Cached-input and reasoning details are not added to totals again. Missing/invalid counters remain unknown, never estimated as zero. Old conversations remain readable without usage records.

The adapter reads `usage` from the OpenAI-compatible response envelope, separately from generated JSON, and reports it before parsing/validating the reply. `turns[].usage[]` stores each attempt's timestamp, token metadata and context counts in the private Buddy file. Explicit retries append attempts; replaying a completed request does not duplicate usage. Provider failures can have unknown counts, and a process/storage failure can prevent recording a billed request. Conversation deletion removes these records. This panel is not an account-wide billing ledger.

Context Usage displays the exact serialized character count, context version/load time and included message/memory/preference/contact/decision counts. New requests have no app character cap; historical records with the former `character_limit` remain readable. `LLM_CONTEXT_WINDOW_TOKENS` still supports a verified model token window when configured, and provider input/output tokens remain authoritative. No additional model calls are made for usage reporting.

## Workstation setup

Merge these keys into `IdentityRepository/local.settings.json` under `Values`, without replacing other settings:

```json
{
  "QFF_AI_MODE": "live",
  "LLM_BASE_URL": "https://your-compatible-endpoint.example/v1",
  "LLM_MODEL": "your-configured-model",
  "LLM_API_KEY": "",
  "LLM_TIMEOUT_MS": "30000",
  "LLM_CONTEXT_WINDOW_TOKENS": ""
}
```

Supply the actual key locally. HTTPS is required except for loopback HTTP, where an unauthenticated provider may omit the key. URL credentials/query strings/fragments are rejected. Keep settings Git-ignored and restart the Functions host after changes. `disabled`, missing mode, and the former design-only `sample` setting leave Buddy unavailable and make no model calls.

For the lower-cost DeepSeek setup, use `LLM_BASE_URL=https://api.deepseek.com`, `LLM_MODEL=deepseek-flash` and `LLM_TIMEOUT_MS=60000`, with the DeepSeek key in `LLM_API_KEY`. The provider-specific output/thinking defaults above apply automatically. As checked on 23 November 2026, Flash is cheaper than V4 Pro in the [official pricing table](https://api-docs.deepseek.com/quick_start/pricing/); prices and peak/off-peak rates can change. The [DeepSeek Chat Completions contract](https://api-docs.deepseek.com/api/create-chat-completion/) documents `thinking`, `max_tokens` and JSON output.

For Gemini's OpenAI-compatible endpoint, use `LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/`, `LLM_MODEL=gemini-2.5-flash` and the Gemini key in `LLM_API_KEY`. Gemini requests use Bearer authentication, JSON output, a 1,536-token cap and `reasoning_effort=none` for Gemini 2.5 (`low` for later Gemini model families). See [Google's OpenAI compatibility guide](https://aistudio.google.com/docs/openai).

## Future matching

The existing preference IDs, `kind`, signed affinity, optional want subtype and context scope carry the needed inputs without a new matching schema. A future matcher should use **active** records, prioritize shared positive interests, compare wants/goals against the other person's dislikes for potential friction, consider strength/context, and give self-reported values relatively little weight. Missing information means unknown, not agreement. Outcomes should be recommendations with uncertainty and permitted explanations, never absolute judgments or disclosures of the other person's private profile. No matching engine, calibrated compatibility probability, embedding pipeline or cross-person query is implemented here.

## Verification and changed files

Run the repository tests and UI build, then the existing browser check (which starts a test-only OpenAI-compatible HTTP server and an empty temporary identity repository). All test data is removed afterward; tests do not write to checked-in profiles or contact live providers.

- `IdentityRepository/src/buddy.ts`: chat/diary orchestration with structured context v2, durable recommendations, retry deduplication, later review and approval validation.
- `IdentityRepository/src/buddy-memory.ts`, `Identities/.gitignore`: optional private file storage, validation, revision and size limits, Git exclusions.
- `IdentityRepository/src/buddy-provider.ts`: workstation configuration and modular provider adapter.
- `IdentityRepository/src/buddy-preferences.ts`: category mapping, the explicit-goal guard and duplicate comparisons.
- `IdentityRepository/src/repository.ts`, `contracts.ts`, `index.ts`: compatible fields, atomic approval persistence and routes.
- `QFFIdentity/src/buddy.ts`, `main.ts`, `api.ts`, `style.css`: chat, dated diary, recommendations and history UI, navigation, active-record filtering and bounded request timeout.
- `IdentityRepository/src/buddy.test.ts`: classification, approval, duplicates, stale review, profile isolation, source preservation, restart persistence, diary dates/focus, unavailable provider, retry deduplication, deletion during generation, receipt recovery and file validation/permissions.
- `QFFIdentity/buddy-browser-check.mjs`, `browser-check.mjs`: real browser → Functions → controlled provider → diary/chat → reload → later approval → repository files, history deletion, failure retry, plus editor regressions and responsive states at 320–1366px.
- Both READMEs, `IdentityRepository/package.json` and `local.settings.json.example`: integration/setup/test instructions.

Future work: live-model business scenario evaluation, stronger semantic memory/duplicate retrieval for large profiles, encrypted/exportable archives, persisted QFF inference provenance and lineage, multi-source review, preference-version restoration, and confirmed contextual-pattern suggestions beyond explicit context mentions. Production authentication remains outside this local feature.


## Contact fact recommendations

The structured context supplies all contacts owned by the active profile, allowing references such as “she” to use earlier conversation context. The model must ask when the target is ambiguous. A separate `contact_updates` output array proposes changes to an existing contact's name, age, gender, location, occupation or summary with exact user evidence. The persisted `contact_update` proposal binds its target, field, previous value and identity revision on the server. Users review/edit the value, archive/restore, or explicitly approve it. Approval changes one field in the owner's `contacts/<contact-id>/<contact-id>-identity.json` under existing locks and stores a receipt; it cannot redirect a write to another person's authoritative identity. Preferences continue using the properties file and existing approval flow. For a newly introduced person, `contact_creates` proposes a contact with explicit user evidence. The Recommendations card lets users edit name, age, gender, location, occupation and notes, archive it, or approve creation in their own contacts directory. A server-selected name-based ID and atomic creation receipt prevent duplicate retry writes. Pending/archived names and existing contacts suppress repeat proposals; duplicate names detected at approval require review instead of overwriting. Questions do not establish personal facts. Custom detail labels and known identity IDs remain Contacts-form actions.

Contact folder IDs are chosen at creation and remain stable after later display-name edits. Buddy uses the name reviewed at approval; manual creation still accepts an explicit ID. Name-derived IDs retain letters and numbers (including Korean), replace separators with hyphens, and avoid existing paths under the owner write lock.


Buddy prioritizes answering the current conversational request before extracting profile information. Reply length follows the request rather than a fixed sentence count. Relevant memories and constraints inform the response without reciting the profile; follow-up questions are reserved for consequential gaps. Planning, listening and factual questions receive different treatment, while all recommendation approvals remain explicit. The prompt distinguishes saved information from unverified current locations, hours and availability. This does not add search or map tools and does not guarantee model accuracy.


Reply feedback uses the same durable turn, generation lease and retry path as chat. Typed feedback kinds reference a completed reply in the selected conversation; the backend derives the original question for repeated rewrites. The context distinguishes active conversation feedback from historical feedback elsewhere. Rewrites preserve original answers, append a labelled revised answer, keep unsent drafts and suppress recommendation extraction at the service layer. Ordinary subsequent messages can still produce reviewed recommendations. Feedback is scoped conversation guidance, not automatic training or an edit to approved preferences.


### Practical recommendations in Buddy chat

When the user requests an activity or plan, Buddy prioritises the current request and explicit constraints, then relevant saved preferences and goals, then variety. It normally offers one suitable option with a short reason; a request for several options takes precedence. This is prompt guidance, not a numerical ranking engine. It does not add live search or verify opening hours, distance or availability.

A provider response may include `recommendation: true` when the reply contains an actionable recommendation. The optional boolean is validated and stored on the existing Buddy turn; older turns without it remain readable. Only marked replies show **Another suggestion** and **Not for now**, alongside existing reply feedback controls. The former requests a materially different option under the original constraints. The latter asks for a brief acknowledgement without another recommendation or follow-up. The backend always clears the recommendation marker for that acknowledgement.

Both actions reuse the existing feedback request, original-question linkage, durable memory and retry handling. They require a completed recommendation in the selected conversation. Feedback turns cannot extract profile, preference or contact proposals, even if the provider returns them. Subsequent turns receive the conversation's feedback and earlier replies to avoid repeating declined options unless the user reopens them; feedback in other conversations remains historical, not a permanent dislike. This is contextual guidance to the model, not a guarantee of semantic relevance or novelty. Profile changes still require the separate reviewed approval flow. No new API, store or migration is required; feedback and the optional marker live in `<id>-buddy.json`.

### Manual profile review

AI Buddy → Profile Organizer → Identity Repository → Buddy → review preview → Apply changes or Cancel

The [Organizer prompt](prompts/profile-organizer.md) uses the shared classification guide. The request excludes conversation history, other identities and contact records. The preview expires after ten minutes or a new preview for that identity. Applying checks the current revisions. Reclassified attributes retain a private recovery copy. Combined preferences retain superseded originals. A suggested rewrite stays pending in Recommendations. Questions go to Missing Info without being marked as asked. An existing question can be resolved with evidence from a saved preference. Priority changes retain request counts. No scheduler runs this task.
