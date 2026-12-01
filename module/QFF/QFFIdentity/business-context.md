# QFFIdentity UI: Business Context

## Overview

QFFIdentity is the customer-facing browser UI for managing identity information and personal preferences. Users directly edit their own profile (name, location, occupation, age, gender, custom details), create/maintain preferences (likes/dislikes, wants/goals, values/boundaries), and manage affinity contexts. AI Buddy assists with consolidation, clarification, and preference proposals through chat and dated diary entries.

## Bounded Context

**Name:** QFFIdentity (Customer Identity Management UI)  
**Domain:** Personal Identity & Preference Self-Service  
**Key Responsibility:** Provide customers with direct control over their own profile, preferences, and affinity contexts; enable explicit approval of AI-assisted suggestions while keeping manual editing available.

## Context Diagram

```mermaid
flowchart LR
    subgraph Customer["👤 Customer"]
        User["Identity user"]
    end

    subgraph UI["🖥️ QFFIdentity Browser UI<br/>(Bounded Context)"]
        subgraph Editors["Editors"]
            ProfilePage["Profile Editor<br/>name, location, age,<br/>occupation, gender,<br/>custom details"]
            PreferencesPage["Preferences Editor<br/>add/edit/delete<br/>interests, wants,<br/>values, boundaries"]
            ContextsPage["Contexts Editor<br/>manage named contexts<br/>& identity-wide affinities"]
        end

        subgraph BuddyFeature["AI Buddy"]
            Chat["Chat Mode<br/>conversations,<br/>context building"]
            Diary["Diary Mode<br/>dated entries,<br/>hope/reflection"]
            Recommendations["Recommendations<br/>pending/approved/<br/>archived proposals"]
            Contacts["Contacts Mgmt<br/>owned contact records"]
        end

        subgraph Services["Application Services"]
            FormValidation["Form Validation<br/>field-level errors"]
            DraftManagement["Draft Management<br/>unsaved edits"]
            Concurrency["Concurrency Handling<br/>revision conflicts"]
            UIState["UI State<br/>pagination, filters,<br/>narrow/wide layout"]
        end
    end

    subgraph API["🏛️ Identity Repository API<br/>(Bounded Context)"]
        ProfileOps["Profile Operations<br/>GET/PATCH identity<br/>GET/POST/PUT/DELETE preferences"]
        BuddyOps["Buddy Operations<br/>chat, diary, approve,<br/>archive recommendations"]
    end

    subgraph Backend["⚙️ Optional Proposal Handler<br/>(co-hosted with IdentityRepository)"]
        ProposalGen["Proposal Generation<br/>OpenAI-compatible API<br/>disabled/sample/live mode"]
    end

    User -->|Edit, review,<br/>approve| ProfilePage
    User -->|Add/edit/delete<br/>preferences| PreferencesPage
    User -->|Manage contexts<br/>& affinities| ContextsPage
    
    User -->|Chat, diary,<br/>recommendations| BuddyFeature
    
    ProfilePage -->|Form validation<br/>& draft| Services
    PreferencesPage -->|Form validation<br/>& draft| Services
    ContextsPage -->|Form validation<br/>& draft| Services
    
    Editors -->|Save & load<br/>snapshots| API
    BuddyFeature -->|Save & retrieve<br/>conversations| API
    Recommendations -->|Explicit approval| API
    
    Recommendations -->|Optional:<br/>generate proposals| Backend
    Backend -->|Configured provider<br/>settings| ProposalGen
```

## Interactions by Actor

| Actor | Component | Interaction | Backend Aggregate Affected |
|-------|-----------|-------------|---------------------------|
| **Customer** | Profile Editor | Edit own name, location, age, occupation, gender, custom details | Profile (Identity) |
| **Customer** | Preferences Editor | Add, search, filter, edit, delete preferences with affinities | Profile (Preferences) |
| **Customer** | Contexts Editor | Manage named context scopes; set identity-wide affinities | Profile (Preference affinities) |
| **Customer** | AI Buddy Chat | Send messages; receive responses with optional proposals | BuddyMemory (Conversations, Proposals) |
| **Customer** | AI Buddy Diary | Write dated entries (today/future); save without AI if disabled | BuddyMemory (Conversations) |
| **Customer** | Recommendations | Review proposals; edit, archive, restore, or approve | BuddyMemory + Profile (on approval only) |
| **Customer** | Contacts Manager | Create, view, edit, delete personal notes about other people | Contact (owned by this user) |

## Bounded Context Boundaries

**Inbound:**
- Identity Repository API (profile reads, preference CRUD, buddy operations, approval commands)
- Optional Proposal Handler (generate preference suggestions)
- Verified Entra ID or social login (production: identity claims)

**Outbound:**
- Identity Repository API (all mutations via standardized contracts)
- QFFViz (read-only: derived analytics, not controlled by this UI)
- QFFMatcher (backend: matching service, not UI-owned)
- QFF Repository (backend: derived vectors/mappings, not persisted in browser)

**Data Contracts:**
- Profiles exchanged as snapshots with revision metadata
- Preferences grouped by kind (interest/want/value/boundary) on read; flattened on write
- Buddy conversations and proposals persisted only through API
- Proposals require explicit approval before becoming preferences
- No direct file access; all persistence through API

---

## User Interaction Model

### Direct Editing (Always Available)
Customers can directly edit their profile and preferences:
1. **Load:** Read profile snapshot from Identity Repository API
2. **Edit:** Modify fields locally (draft in memory)
3. **Validate:** Client-side field validation; show errors next to fields
4. **Save:** POST/PATCH to API with revision check
5. **Conflict:** If revision stale, reload latest & preserve draft for review

### Explicit Approval (of AI Suggestions)
Customer must approve AI-generated preferences before they become saved:
1. **Generate:** Backend calls LLM with selected preference(s) + instruction
2. **Review:** Show proposed keyword/definition + rationale + source preferences
3. **Edit:** Customer can refine the proposal before approval
4. **Approve:** Atomic write of new preference + supersession marks + inference link
5. **History:** Proposal moved to Archive; source preferences marked superseded

### Revision-Checked Concurrency
All writes to backend use optimistic concurrency locking:
- Every profile snapshot includes a revision hash
- PUT/POST/PATCH/DELETE require `If-Match: revision` header
- Stale revisions return `412`; UI preserves draft and offers "Load latest & keep draft"
- Conflict leaves stored records unchanged; customer reviews and retries

---

## Aggregates (from Identity Repository)

### Profile Aggregate
**Persistence:** Maintained by Identity Repository  
**UI Responsibility:** Direct editing of identity fields and preference CRUD

**Identity Fields:**
- name, age, gender, location, occupation, summary (optional)
- details: { label, value }[] pairs (custom fields)
- personas: { name, description }[] (approved by customer only; not auto-inferred)

**Preferences:**
- keyword, definition, kind (interest/want/value/boundary), want_type (wish/goal for wants)
- affinities: { persona (context name), affinity [-1, 1] }[]
- preference_id (stable GUID)
- buddy_approval (optional: { proposal_id, approved_at }) for approved suggestions

**UI Invariants:**
- Preference keyword/definition cannot be whitespace-only
- Affinities must be in range [-1, 1]
- No duplicate keywords within same kind (normalized comparison)
- Empty context name ("") is identity-wide; valid for all preferences

---

### BuddyMemory Aggregate
**Persistence:** Maintained by Identity Repository  
**UI Responsibility:** Send messages, review proposals, explicit approval

**Conversations:**
- conversation_id, title, mode (chat/diary), created_at, updated_at
- turns: { request_id, content, created_at, reply?, status }[]
- diary_date, diary_focus (for diary mode only)

**Proposals:**
- proposal_id, proposal_type (preference/contact_update/contact_create)
- status (pending/approved/archived/dismissed)
- category, evidence, reason, similar_preferences
- Generated fields (not from UI): proposed_keyword, proposed_wording, rationale
- Requires explicit customer approval to become a saved preference

**UI Invariants:**
- Buddy messages saved before provider call (can save without AI)
- Proposals never auto-approved; always require explicit confirmation
- Archived proposals retain lifecycle history; can be restored
- Deleted conversations remove messages but preserve approved preferences

---

### Contact Aggregate
**Persistence:** Maintained by Identity Repository (owned by customer)  
**UI Responsibility:** Create, view, edit customer's notes about other people

**Contact Identity:**
- contact_id, owner_identity_id, name (required), age?, gender?, location?, occupation?, summary?
- details: { label, value }[]

**Contact Preferences:**
- Attached to contact; customer's knowledge, not contact's private profile
- Same validation as Profile preferences

**UI Invariants:**
- Contact IDs derived from names (slugified) or user-supplied; unique per owner
- Contact is customer's data; edits never affect the contact's private profile
- Buddy can propose changes to contact fields before customer approval

---

## Application Services

### Form Validation Service
Enforces field-level constraints visible to customer:
- Preference keyword: 1–120 chars, non-whitespace
- Preference definition: 1–4000 chars, non-whitespace
- Context names: ≤120 chars (empty string is identity-wide)
- Identity fields: 200 chars (name, occupation, etc.); summary 4000 chars; age 0–150
- Custom detail labels: 120 chars each; values 4000 chars; ≤50 pairs
- Affinity values: [-1, 1]

**Output:** English error messages per field (Title, Description, Category, Context)

---

### Draft Management Service
Preserves unsaved customer edits:
- Keep form state in memory while editing
- If save fails (validation, network, conflict), retain draft
- Offer "Load latest & keep draft" on revision conflict
- Clear draft only on explicit discard or successful save

---

### Concurrency Handling Service
Manages optimistic locking:
- Load profile snapshot with revision
- Send revision in `If-Match` header on write
- Handle `412` (stale) by offering reload while preserving draft
- Handle `409` (concurrent write) with same recovery flow
- Never auto-retry stale writes or switch profiles mid-draft

---

### UI State Service
Manages page layout and navigation:
- Selected profile ID (fixture mode only; production: verified identity)
- Current page: My Profile / My Preferences / My Contexts / AI Buddy
- Preference pagination: 10/50/100/200 items per page
- Filter state (search, category, context)
- Narrow vs. wide layout (responsive)
- Scroll position memory

---

### Buddy Proposal Service
Handles AI-assisted suggestions:
- **Generate:** POST to backend handler with selected preference IDs + instruction
- **Classify:** Determine category from proposed preference
- **Review:** Compare proposed wording with source preferences
- **Approve:** Capture final fields (keyword, definition, kind, personas), atomically write to Profile
- **Archive/Restore:** Move proposals between pending and archive; never approve on archive

**Modes:**
- **Disabled:** No proposal generation; manual editing only
- **Sample:** Deterministic proposals for known synthetic profiles (test/demo)
- **Live:** Call configured OpenAI-compatible API (production)

---

## Anti-Corruption Layer

**Identity Resolution (Production):**
- UI receives verified Entra ID or social login claims from Auth middleware
- Identity Repository resolves provider-scoped external_id to internal identity_id
- Fixture mode (development): Use simulated profile selector

**Proposal Handler Response:**
- Backend validates JSON structure before returning to UI
- Throws errors if proposed_keyword, proposed_wording, or rationale missing/invalid
- Caps returned text at 120, 2000, and 1000 characters respectively
- Never returns LLM provider keys or credentials

**Form Input:**
- Trim whitespace from all text inputs before validation
- Normalize preference titles/descriptions for duplicate detection
- Reject directory traversal in contact IDs
- Validate affinity values are numbers in [-1, 1]

---

## Consistency Model

**Strategy:** Eventual consistency with optimistic concurrency locks

**Mechanisms:**
- Revision-checked writes prevent silent overwrites
- Buddy proposals require explicit approval before mutating preferences
- Failed saves preserve draft for explicit retry (no auto-retry)
- Conflict leaves stored records unchanged; UI offers reload + keep draft
- Approved suggestions atomically write new preference + supersession marks (via backend)

**No Automatic Side Effects:**
- Generating a proposal never saves it
- Approving a proposal is a separate explicit action
- Archiving a conversation preserves approved preferences
- Deleting a conversation deletes only that conversation's messages; archive history survives

---

## User Experience Principles

### Readable Content
- Preference titles, descriptions, context names wrap fully without ellipsis
- Rows expand only as much as their content requires
- No fixed column widths; layout adapts to narrow screens
- Affinity gauges use 10 red negative + 1 zero marker + 10 green positive ticks (2px each)

### Manual Editing Always Available
- No "disabled" UI; all fields remain editable in disabled/sample/live/error states
- Failed AI proposals don't block manual editing
- Diary saving works even if AI is unavailable
- Explicit "Discard" button required; browser's default "unsaved changes" protection applies

### Explicit Confirmation
- Save: required before changes persist
- Delete: confirmation dialog with keyboard focus
- Approve proposal: show final fields before commit
- Archive proposal: separate from approval; can restore later

### Error Recovery
- Network failures show in status bar; "Retry" action available
- Revision conflicts: reload latest while preserving draft
- Failed proposals: retain selection/instruction; offer explicit retry
- Failed provider calls: preserve entry; no auto-retry

---

## Shared Code / Dependencies

**External Packages:**
- Vite (build tool only)
- TypeScript (type checking)
- No UI frameworks, component libraries, or validation packages in root
- No cross-module shared code (per design principle: "shared code only when explicitly approved")

**Internal Services Shared with Identity Repository:**
- Preference validation (PreferenceValidationService)
- Preference matching (PreferenceMatchingService)
- Contact CRUD validation (ContactService)

**Justification:** These enforce aggregate invariants. Both UI and Buddy must accept identical preferences, so sharing ensures consistency.

---

## Production Considerations

### Authentication & Authorization
- Fixture mode (development): simulated profile selector
- Production: Verified Entra ID or social login → verified provider claims → Identity Repository resolves to identity_id
- UI restricted to caller's own data; no cross-identity reads in UI

### Proposal Handler Deployment
- Currently co-hosted in Identity Repository Functions process (local)
- Production: Separate bounded service with same OpenAI-compatible API contract
- Credentials managed server-side; UI never sees keys
- Request timeout + 1 in-flight limit per profile to avoid duplicate charges

### Derived Data Ownership
- Inferred personas: not auto-discovered; pending user approval only
- Vectors/embeddings: owned by QFF Repository backend, not persisted locally
- Lineage provenance: captured through approval receipt (inference_ref) only

---

## Related Documents

- [AI Buddy Design](./ai-buddy-design.md) – implementation details for chat, diary, and proposal approval
- [Identity Repository API](../IdentityRepository/readme.md) – backend contracts
- [Business Context: Identity Repository](../IdentityRepository/business-context.md) – aggregate definitions and domain services
- [QFF Canonical Ontology](../plan-canonical-ontology.md) – governing requirements and long-term vision
