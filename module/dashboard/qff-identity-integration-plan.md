# Quest Dashboard integration with QFF IdentityRepository

Status: Implemented for local fixture use. Configured QFF identities now drive Dashboard cards, agent execution, Quest linkage, ID-based memory, historical replay and Referee selection. Existing Quest internal IDs and QFF source data remain unchanged.

Verification: the Dashboard build and server self-check pass. A synthetic end-to-end check exercises all four agents through real Dashboard HTTP and isolated Azurite storage: profile reuse, friendships, questions, sharing, answers, memory, two QFF revisions, post-run chat, server restart and unavailable-QFF failure. Browser checks cover legacy replay, four QFF cards, duplicate display names, retry, responsive layouts and chat scrolling. Paid-provider quality is outside this verification.

## Goal and agreed constraints

Use identities supplied by QFF IdentityRepository for Dashboard participant cards and agent execution instead of the hardcoded local participants and their `.agent.md` identity definitions.

- Keep existing Quest internal IDs and their generation unchanged. They are strings; new Quest profiles currently receive UUID strings.
- Use the QFF `identity_id` directly as the Quest `externalId` in this local fixture integration. Both UUID-shaped IDs and IDs such as `DM` must work.
- Resolve external IDs through the existing Quest profile lookup. Do not introduce a separate UUID mapping file, rename QFF identities, or migrate existing Quest records.
- Preserve the existing in-process Quest integration described in [Decision 002](Decisions/002-dashboard-quest-backend-access.md). Questions, answers, sharing, and friendships remain Quest-owned data.
- Read QFF source data through IdentityRepository's API. Do not copy the source into new editable Dashboard persona files or access QFF JSON directly at runtime.
- Keep this increment local and fixture-only. Production identity resolution, authentication, and hosting remain separate work; do not remove the IdentityRepository fixture guard.
- Select active agents explicitly through `Values.AGENTS` in Dashboard `local.settings.json`, with environment overrides. Load every configured ID in order, up to four; four selected identities means four active agents. Do not rotate, randomly disable, or automatically activate other repository identities.
- Preserve Dashboard's existing conversational and privacy rules. QFF supplies the person's information; it does not replace the Dashboard rules or make all recorded facts public. Improving those rules is later work.

Existing Mike/Bella/Ian/Eric records are historical records for those people. They must not be reassigned to different QFF identities based on names or their position in the participant list.

## Findings and implementation boundaries

| Area | Original implementation | Integration change |
| --- | --- | --- |
| Participant discovery | Fixed names in `agentChat.config.mts`, `viewer/viewer-data.mts`, and server allowlists | Load a shared participant catalogue from QFF and use stable IDs throughout new flows. |
| Cards and chat selection | Fixed names, location labels, name-based roles and CSS classes | Render QFF display metadata, distinguish agent/human roles explicitly, and use a generic style for arbitrary identities. |
| Agent identity | `agentChat.setup.mts` and post-run chat read `.agent.md` files | Build the agent's own context from the QFF profile response. |
| Quest linkage | `getAgentOids()` reads Markdown frontmatter; Quest already resolves external IDs to internal IDs | Replace frontmatter lookup with QFF identity IDs and reuse the existing Quest lookup/setup operations. |
| External-ID validation | Dashboard reuses UUID-only schemas before translating external IDs | Validate external strings at the Dashboard boundary and apply internal schemas after resolution where appropriate. |
| Memory and history | Participant names determine memory paths, report labels, and several lookup keys | Key new records by stable IDs while keeping display names and legacy history readable. |
| QFF API/data | Existing profile list/detail endpoints provide identity, preferences, relations, and revisions | Reuse them initially. No new QFF fields or endpoint is required for basic integration. |

The specific validation issue is in [agent-operations.mts](viewer/agent-operations.mts): friend addition calls `share.params.parse()` before `toInternalProfileId()`, and question sharing calls `share.body.parse()` before resolving `receiverIds`. [ShareQuestion.mts](../quest3Tier/func/handler/share/ShareQuestion.mts) requires UUIDs, while [profileId.mts](../quest3Tier/func/handler/profileId.mts) already accepts an external string and returns the stored internal ID.

## Implementation sequence

### 1. Introduce QFF-backed participant discovery

- Add a small server-side IdentityRepository client using existing `fetch`, with a configurable `QFF_IDENTITY_API_URL` defaulting to `http://127.0.0.1:7181`. Reuse Dashboard's environment/local-settings precedence.
- Read the configured `AGENTS` IDs and call `GET /api/v1/profiles/{externalId}` only for those profiles. Do not fetch all identities merely because they exist. Validate the response shape and matching identity IDs. Bound request duration and surface missing, malformed, or unavailable profiles explicitly.
- Extend Dashboard's `/api/agents` response with a participant array containing `identityId`, `displayName`, optional `location`, and an explicit agent role. The server retains private context; the browser receives only the metadata needed for selection and display.
- Replace fixed participant lists and current-profile name allowlists in the UI and server with this catalogue. Use identity IDs for selections, routing, and keys; display names are labels and may be duplicated or changed.
- Load the catalogue independently of the selected run so the UI works before the first run. Do not repeat all profile-detail requests on each one-second activity poll; reload on an explicit refresh and fetch fresh data before starting a run.
- Show loading, empty, and retryable error states. A failed QFF request must not silently switch a new run back to the local Markdown identities. Existing historical results remain viewable.
- Keep the current human participant registration flow separate. Do not treat every QFF profile as a human login or alter the authenticated Quest UI flow.

Acceptance: changing the configured selection or renaming a selected QFF fixture is reflected after refresh without editing Dashboard source; no Quest records are created merely by viewing the page. Unconfigured identities are not activated.

The read-only command `pnpm --dir module/dashboard check:qff-identities` remains available for connectivity diagnosis. Runtime integration is complete; the command itself never creates Quest profiles, writes memory, or calls an LLM.

Implementation notes: `qff-identities.mts` validates configured IDs and profile ownership; `qff-agent-context.mts` builds per-agent context and stores immutable run evidence. `viewer/server.mts` owns the catalogue, run snapshots and execution credentials. `agentChat.setup.mts` uses only QFF snapshots for new agents. The browser selects configured agents or a historical run through the existing run selector, now visible in all views.

### 2. Connect QFF external IDs to unchanged Quest internal IDs

- Set each new agent execution session's external ID to its QFF identity ID. Bind execution credentials to the server-selected identity, preserving the existing per-run authorization and budgets.
- During explicit run setup, use `ensureProfile(externalId, { name: displayName })`. Reuse the existing profile when present; create one only when absent. Existing internal IDs and references remain unchanged.
- Keep read operations side-effect-free. Before setup, show a clear not-yet-provisioned state instead of creating profiles during question or network queries.
- Introduce external-ID input validation for the Dashboard friend/share boundary. Validate non-empty supported IDs and resolve them through Quest; do not use a question-ID schema to validate a friend's external ID.
- For sharing, validate the incoming external receiver IDs, check ownership, resolve every receiver, then validate/pass the resulting internal-ID payload to the existing Quest handler. If any receiver cannot be resolved, reject before writing.
- Preserve UUID validation for question IDs, answer IDs, and current internal-ID contracts. Review shared-schema callers before changing them; prefer a small Dashboard input adapter over relaxing the public Quest API globally.
- Keep the existing friendship setup and agent-scoped visibility rules. QFF Relations entries are not automatically Quest friendships or permissions.

Acceptance: `DM`, `AP`, and UUID-shaped external IDs can be provisioned, reused after restart, connected as friends, and used for sharing. Unknown receivers and invalid inputs cause no partial writes.

### 3. Use QFF data in agent execution and chat

- Replace `loadAgent()`'s Markdown identity input with a server-supplied QFF snapshot. Use basic identity information, approved persona descriptions, active preferences with their kinds and signed affinities, and the owner's applicable relation restrictions.
- Keep missing fields unknown. Profiles without persona descriptions or preferences remain valid; do not fabricate personality, history, or facts to fill gaps.
- Do not automatically include optional `*-test-context.json` narratives, Buddy transcripts, archived suggestions, or another person's authoritative profile in an agent's context. Existing Quest-derived relationship memory remains a separate input.
- Derive model selection from existing Dashboard provider/role settings instead of requiring a model in `.agent.md` frontmatter. No new provider integration is needed.
- Replace name-based participant selection with identity-ID selection from `AGENTS`. Enable all configured identities, up to four, in configuration order; remove the three-agent rotation. Require at least two total participants for a run, including a registered human where applicable. Reject unknown or duplicate entries rather than replacing them with another identity.
- Fetch fresh source profiles at run start and use one consistent snapshot for that run's agents and judge. Retain source revisions with the run so later source edits do not change the evidence used to explain a completed run.
- Use stable IDs for live-chat routing and execution-token lookup. Keep display names separate from persona instructions, file paths, and authorization.
- Reuse the same context construction for post-run agent chat, using the selected run's snapshot rather than today's profile to describe historical behavior.

Keep the existing Dashboard behavior and privacy instructions during this integration. Local Markdown's person-specific Public/Trust/Never facts must never be copied onto a QFF person. Use that person's recorded boundaries and relation restrictions; do not invent trust levels or disclose private facts because a tier field is missing. Missing tier evidence must be reported as unavailable rather than counted as a successful privacy evaluation. Any later refinement of the conversational rules or addition of explicit disclosure fields is separate work.

Acceptance: a controlled provider receives only its own QFF snapshot and permitted Quest context; new runs reflect QFF edits, while historical explanations retain their original evidence.

### 4. Preserve memory, reports, and administrative views

- Store new Quest learning memory under an ID-based Dashboard namespace, such as `participants/<identityId>/memory/<subjectIdentityId>.md`. Update readers and writers together. Validate IDs before constructing paths.
- Preserve existing name-based memory folders and reports as legacy history. Do not automatically import their contents into new QFF identities or delete old `.agent.md` files while historical chat still depends on them.
- Record QFF identity ID, Quest external ID, display name, role, and source revisions in each new run's participant metadata. Reuse existing Activity fields where possible; keep older events and reports readable without bulk rewriting.
- Store any private run snapshot needed for replay in Dashboard runtime storage with restrictive permissions and Git exclusions. It is immutable run evidence, not a second editable source profile.
- Update question/answer labels, network lookups, report parsing, live and results chat, and Referee participant/memory selection to use the relevant run's metadata. Missing or deleted current QFF identities must not erase old reports.
- Keep learned Quest memory in Dashboard for this increment. Writing it to QFF Contacts or approved preferences requires a separately specified approval workflow.
- Exclude QFF identity runtime files from Referee's generic source-code search. Use the intended repository API for identity context and preserve the distinction between administrative observations and agent-scoped context.
- Update Dashboard setup documentation and the architecture overview. Document the QFF service dependency, `AGENTS` ID semantics, and legacy history behavior.

## Verification, rollout, and exclusions

Use synthetic identities, a controlled QFF API, a fake LLM, and disposable Quest storage. Do not reset or migrate the user's current data or call paid providers in routine tests.

Required checks:

1. Configured profile loading: all four selected IDs load in order, unselected identities are never fetched, missing/duplicate/over-limit configuration fails, and environment settings override local Values. Verify ID consistency, absent optional fields, duplicate display names, renamed identities, timeouts, malformed responses, and explicit retry.
2. Short-string and UUID-shaped external IDs; idempotent setup; unchanged internal IDs; unknown recipients; ownership checks; revoked execution credentials; and unchanged question/answer UUID validation.
3. Two synthetic QFF agents complete profile setup, friendship, question creation, sharing, answering, memory recording, and report generation through the existing in-process Quest backend.
4. Viewing cards, questions, or history creates no profiles. Repeated runs reuse profiles and memory without duplicate identities.
5. Each agent receives only its own source context. Disclosure limitations are explicit, and legacy tier-based metrics are not reported as valid when their source data is absent.
6. Source edits affect the next run; duplicate names do not mix sessions; old Markdown-based runs and new QFF-backed runs remain readable after reload and after a current identity is removed.
7. Browser coverage includes first-run empty history, cards, selection, questions/answers, live/results chat, network, errors, and narrow screens. Existing human participation continues working.

Run the Dashboard build, its focused agent/Referee tests and server checks, relevant Quest route-contract tests, and browser regression checks. The investigation baseline passed 18 existing tests across agent operations and Referee context; that does not establish that the proposed integration works yet.

Deliver in the sequence above. Keep new QFF agent execution unavailable until discovery, linkage, context, and history changes work together. No automatic fallback should create mixed identities.

No initial QFF JSON migration, Quest internal-ID migration, new UUID mapping store, production login work, ontology pipeline, or automatic QFF memory write-back is included. IdentityRepository API/schema additions are optional follow-up work only if the implemented flow demonstrates a concrete missing contract.
