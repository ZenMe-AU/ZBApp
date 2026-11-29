# Complete the remaining local QFFIdentity workflows

Status: Plan only. No implementation code or data was changed while preparing this document.

This is a separate implementation plan for QFFIdentity. It does not modify or replace the [existing canonical ontology plan](../plan-canonical-ontology.md) in the parent directory.

## Summary

Implement the outstanding customer workflows in four small stages, keeping the existing UI, JSON storage, provider configuration, and fixture-mode guards.

The main gaps are persisted inference provenance, selected-preference consolidation, explicit keep/supersede choices, Relations editing, and persona-description approval. Production login and customer/analyst authorization remain deferred.

## 1. Add persisted proposals and provenance

Follow the selected-preference assistance design already documented in [QFFIdentity/readme.md](readme.md#optional-ai-assistance-for-the-prototype).

- Add a QFF Repository inference table through additive initialization. Preserve existing tables and data.
- Store the owning identity, inference reference, proposal type, original generated content, source preference IDs and snapshots, source revision, model, prompt version, and creation time. Keep archive metadata separate from immutable generation evidence.
- Add owner-scoped QFF Repository operations to create, read, list, archive, and delete these records. Retain the existing local-only guard.
- Access these operations through Identity Repository; the browser continues using its existing API boundary.
- Reuse the configured AI provider. Persist the inference successfully before returning a proposal for review. Provider or storage failures leave source preferences unchanged.
- Extend the existing Archive section to display these proposals alongside Buddy archives, preserving their different record types.

**Compatibility default:** existing Buddy chat and approvals remain independent of QFF Repository availability. New inference-backed workflows require QFF Repository. Historical Buddy receipts are preserved without inventing missing provenance.

## 2. Implement selected-preference review and atomic approval

Add selection and **Help me phrase this** to Preferences.

- Support 1–10 active preferences and an optional instruction, using the documented input/output limits. Send only the selected preferences and instruction.
- Review shows generated wording, rationale, original sources, editable final preference fields, and an explicit choice to **keep existing preferences** or **supersede selected sources**.
- Default to keeping existing preferences. Require explicit confirmation of every source being superseded and of differing kinds or context affinities.
- Regeneration creates a new inference reference. Archive preserves the proposal without changing preferences.
- Add profile-scoped proposal generation/listing and approval endpoints. Approval carries `inference_ref`, accepted preference fields, expected revision, and `superseded_preference_ids`.
- Validate ownership, proposal type, source membership, active source state, and revision on the server. Never trust source bindings supplied by the model or browser.
- Commit the new GUID, `inference_ref`, approval receipt, and all supersession marks in **one atomic properties-file write**.
- Use the inference reference for idempotence: retrying a completed approval returns the existing result.
- Preserve legacy `supersedes` strings; add `supersedes_ids` for multiple sources and support both when reading.
- Add the same explicit keep/supersede choice to existing Buddy refinements while retaining their local receipt mechanism.

Determine approval status from the authoritative identity receipt rather than requiring a second successful write to QFF Repository. Conflicts retain the draft and require renewed review; they never partially supersede sources.

## 3. Complete Relations and persona-description workflows

### Relations

- Add a Relations editor within Contacts for `contact_ref`, `topics_shared`, and `topics_private`.
- Include `relations_revision` in the profile response and add a revision-checked Relations update endpoint.
- Preserve existing references and unrelated metadata. At the time of investigation, the fixtures contained 22 references without matching owned Contact folders; show those references without forcing conversion or creating contacts automatically.
- Offer owned contacts for selection while allowing existing opaque references. Validate edited entries and reject newly introduced duplicate references or overlapping shared/private topics.
- Write only the current identity’s Relations file. Topic choices do not grant access to another identity.

### Persona descriptions

- Add **Suggest description** to existing named contexts, using selected active preferences associated with that context.
- Generate a pending `persona_description` inference through the same provider and provenance storage.
- Allow editing, regeneration, archiving, and explicit approval. Show the previous description when replacing one.
- Store approved descriptions in `identity.personas`, including their inference reference and approval receipt.
- Use a dedicated approval endpoint; ordinary profile editing must not bypass approval.
- Validate both identity and source-preference revisions under consistently ordered locks before saving.

This implements reviewed descriptions for existing contexts. Automatic persona discovery and clustering remain outside this increment.

## 4. Preserve retention, deletion, and compatibility

- Keep generated proposals, approved wording, receipts, and preference-source links after chat deletion. Remove conversation-derived quoted evidence from retained records associated with the deleted conversation.
- Do not copy Buddy transcripts into the new inference store.
- Extend whole-profile deletion to cover the new QFF records. Use a recoverable deletion marker: hide the profile, finish QFF cleanup, then remove local files. Retrying deletion resumes cleanup; a partial failure must not report complete success.
- Introduce no destructive backfill or automatic conversion of existing profiles, contacts, archives, or receipts.
- Update API contracts, lineage definitions, and documentation with each stage. Do not represent design metadata as executed lineage events.
- Keep existing uncommitted work intact and exclude local settings, credentials, and personal data from implementation commits.

## Verification and delivery

Deliver in order: provenance storage → preference review/approval → Relations → persona approval. Each stage must pass its focused checks before the next.

Use synthetic data and controlled provider responses to verify:

- Proposal content and provenance survive reloads; archived proposals leave active lists and appear in Archive.
- Keep-existing changes no sources; consolidation supersedes exactly the confirmed sources.
- Stale revisions, invalid ownership, unavailable services, and interrupted writes produce no partial approval.
- Duplicate submissions create only one preference or persona approval.
- Existing Buddy Accept, contacts, memory, archives, and profile editing continue working when QFF Repository is unavailable.
- Relations edits preserve unresolved references and never alter another identity.
- Persona generation alone changes nothing; approval changes only the reviewed description.
- Chat deletion removes quoted evidence while retaining approved content; interrupted profile deletion can resume.
- Browser checks cover selection, editing, conflicts, archive access, keyboard use, and narrow screens.

Run the relevant repository tests, UI type checks, and focused browser flows. Paid live-provider calls are not required for automated verification.

Production authentication, the full semantic/embedding pipeline, and automatic persona discovery are excluded. The resulting implementation remains a local fixture application, not a production-secure deployment.
