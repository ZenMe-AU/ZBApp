# Identity Repository: Business Context

## Overview

The Identity Repository is a bounded context that manages identity-owned source records and AI-assisted preference refinement. It serves as the authoritative source for personal profile data, managed collaboratively by users directly and with AI Buddy assistance.

## Bounded Context

**Name:** Identity Repository  
**Domain:** Personal Identity & Preference Management  
**Key Responsibility:** Persist identity, preferences, contacts, and AI buddy interactions with optimistic locking and audit trails.

## Context Diagram

```mermaid
flowchart LR
    subgraph Users["👥 Users"]
        User["User<br/>editing own information"]
        Analyst["Analyst<br/>viewing synthetic data"]
    end

    subgraph Handlers["🔌 HTTP Handlers<br/>(API Binding Layer)"]
        Editor["QFFIdentity<br/>Profile Editor"]
        Buddy["AI Buddy<br/>chat/diary/review"]
    end

    subgraph BC["🏛️ Identity Repository<br/>(Bounded Context)"]
        subgraph Aggregates["📦 Aggregates"]
            Profile["Profile<br/>Root: Identity<br/>─ Preferences<br/>─ Relations<br/>─ Properties"]
            Memory["BuddyMemory<br/>Root: Identity<br/>─ Conversations<br/>─ Proposals<br/>─ Archives"]
            Contact["Contact<br/>Root: contact_id<br/>+ owner_identity_id<br/>─ Identity<br/>─ Preferences"]
        end

        DomainServices["Domain Services<br/>PreferenceMatching<br/>PreferenceValidation<br/>BuddyContext"]
        Repositories["Repositories<br/>ProfileRepository<br/>ContactRepository"]
    end

    subgraph Persistence["Persistence Layer"]
        Files["Fixture JSON Files<br/>ID-identity.json<br/>ID-properties.json<br/>ID-buddy.json<br/>contacts/"]
    end

    subgraph Consumers["Read-Only Consumers"]
        Viz["QFFViz<br/>Analytics Frontend"]
    end

    User -->|Read, create,<br/>edit, delete| Editor
    Editor -->|Domain Model<br/>Commands| BC
    
    User -->|Save memory;<br/>explicitly approve| Buddy
    Buddy -->|Domain Model<br/>Commands| BC
    
    Analyst -->|View profiles| Viz
    Viz -->|Query<br/>Read-only API| BC
    
    BC -->|Persist &<br/>retrieve aggregates| Persistence
```

## Interactions by Actor

| Actor | Handler | Interaction | Aggregate Affected |
|-------|---------|-------------|-------------------|
| **User** | QFFIdentity Editor | Directly read, create, edit, delete own profile | Profile, Contact |
| **User** | AI Buddy | Save conversations, diary entries; explicitly approve preference proposals | BuddyMemory, Profile (on approval only) |
| **Analyst** | QFFViz | View fixture profiles for analysis and data cleansing (read-only) | Profile (read-only) |

## Aggregates

### 1. Profile Aggregate
**Root Entity:** `Identity`  
**Identity:** `identity_id` (UUID, stable across provider logins in production)

**Owned Entities:**
- `Preference[]` – keyword, definition, kind (interest/want/value/boundary), affinities, optional want_type
- `Relations` – cross-identity relationship metadata
- `Properties` – revision tracking and preference GUID storage

**Invariants:**
- Preference GUIDs must be unique within the profile
- Affinity values in range [-1, 1]
- Duplicate preferences by keyword + definition are rejected
- Revision-checked writes prevent concurrent overwrites
- Contact preferences are updated only through Contact aggregate

**Lifecycle:**
- Created via `POST /api/v1/profiles`
- Preferences added/updated/deleted via PUT/POST/DELETE
- Identity fields updated via PATCH
- Entire profile deleted via DELETE with revision check

---

### 2. BuddyMemory Aggregate
**Root Entity:** `BuddyMemory`  
**Identity:** `identity_id` (1:1 with Profile)

**Owned Entities:**
- `BuddyConversation[]` – chat/diary entries with turns
- `SavedBuddyProposal[]` – preference, contact-update, contact-create proposals (pending/approved/archived/dismissed)
- `BuddyConversation[]` in archive – deleted conversations with lifecycle preserved

**Invariants:**
- Buddy file is optional (5 MiB limit per file: buddy.json, buddy-archive.json)
- Proposals require explicit user approval before they become preferences
- Archived proposals retain original content and lifecycle history
- Contacts referenced in proposals must exist in owner's contacts
- Same revision concurrency checking as Profile

**Lifecycle:**
- Created implicitly on first buddy message
- Conversations added via `POST /api/v1/profiles/{id}/buddy/messages`
- Proposals archived/restored/approved via dedicated endpoints
- Conversations deleted via DELETE with revision check

---

### 3. Contact Aggregate
**Root Entity:** `Contact`  
**Identity:** `{contact_id, owner_identity_id}` (composite)

**Owned Entities:**
- `Identity` – contact's name, age, gender, location, occupation, summary, details
- `Preference[]` – contacts owned by the user (analyst's knowledge, not the contact's private profile)

**Invariants:**
- Contact must belong to exactly one owner (enforced via path: `Identities/{owner_id}/contacts/{contact_id}/`)
- Contact ID derived from name or user-supplied; must be unique within owner's contacts
- Contact preferences use same validation rules as Profile preferences
- Contact identity changes tracked and may be proposed by Buddy
- Directory/file traversal and symlinks rejected

**Lifecycle:**
- Created via `POST /api/v1/profiles/{id}/contacts` (name required)
- Identity fields updated via PATCH with `identity_revision` check
- Preferences managed via same endpoints as Profile
- Deleted via DELETE; cascades into Profile's whole-profile deletion revision

---

## Value Objects

| Type | Immutable? | Used By | Constraints |
|------|-----------|---------|-------------|
| `Affinity` | ✅ | Preference | `{ persona: string, affinity: [-1, 1] }` |
| `PersonalDetail` | ✅ | Identity | `{ label (≤120 chars), value (≤4000 chars) }` |
| `Preference` | ✅ (via immutable Preference list) | Profile, Contact | GUID, keyword (≤120), definition (≤4000), kind, affinities (≤50), want_type |
| `BuddyProposal` | ✅ (until approved) | BuddyMemory | PreferenceProposal, ContactUpdateProposal, ContactCreateProposal subtypes |
| `BuddyConversation` | ✅ (append-only turns) | BuddyMemory | conversation_id, title, mode (chat/diary), turns |

## Domain Services

### PreferenceMatchingService
Identifies existing preferences to avoid duplicates and find similar ones.

**Methods:**
- `similarPreferences(input: PreferenceInput, existing: Preference[]): Preference[]`
- `samePreference(a: Preference, b: Preference): boolean`
- `newPreferenceDuplicate(input: PreferenceInput, existing: Preference[]): Preference | undefined`

**Justification:** Shared between Editor (direct user validation) and Buddy (proposal duplicate detection). Both must enforce identical matching rules.

---

### PreferenceValidationService
Enforces preference aggregate invariants.

**Methods:**
- `validatePreference(input: unknown): { preference: PreferenceInput, errors?: FieldErrors }`
- `preferenceErrors(input: unknown): FieldErrors | undefined`

**Justification:** Shared between Editor and Buddy; ensures UI and AI both create valid preferences.

---

### BuddyContextService
Assembles the user's complete data context for LLM generation (no caching; rebuilt every request).

**Methods:**
- `loadContext(folder: string, id: string): Promise<BuddyContext>`
- `reconcileBuddyApprovals(profile: Profile, memory: BuddyMemory): BuddyMemory`

**Context Includes:**
- Current identity and all preferences (active + superseded history)
- All saved conversations, diary entries, and decisions
- All owned contacts with their details and preferences
- Recommendation archive and restoration history
- No automatic slicing, truncation, or recency filters

---

### ContactService
Manages contact CRUD and validation.

**Methods:**
- `contactIdFromName(name: string): string` (slugify)
- `validateContactCreation(input: unknown): ContactCreation`
- `validateContactIdentity(identity: unknown): void`

**Justification:** Shared between direct contact edits and Buddy contact proposals; ensures both paths create valid contacts.

---

## Anti-Corruption Layer

**LLM Provider (buddy-provider.ts):**
- Validates JSON structure from LLM before construction
- Delegates domain object construction to BuddyService
- Throws descriptive errors if LLM response violates schema
- Never passes raw LLM data to aggregates

**Purpose:** Prevents untrusted external AI provider from introducing invalid preferences, contacts, or proposals into the domain model.

---

## Repository Pattern

Data access is abstracted behind repository methods:

**ProfileRepository:**
- `readProfile(folder: string, id: string): Promise<ProfileSnapshot>`
- `updatePreference(folder, id, prefId, revision, input): Promise<string>` (new revision)
- `deleteProfile(folder, id, revision): Promise<void>`
- etc.

**ContactRepository:**
- `readContact(folder, ownerId, contactId): Promise<ContactSnapshot>`
- `createContact(folder, ownerId, input): Promise<ContactSnapshot>`
- `updateContact(folder, ownerId, contactId, revision, input): Promise<ContactSnapshot>`

**BuddyMemoryRepository:**
- `readBuddyMemory(folder, id): Promise<BuddyMemorySnapshot>`
- `updateBuddyMemory(folder, id, memory, revision): Promise<string>`

**Fixture Adapter:**
- Implements repositories using local JSON files
- Production adapter will use authenticated API + persistent store

---

## Consistency Model

**Strategy:** BASE (eventual consistency)

**Mechanisms:**
- Optimistic concurrency locking via revision-checked writes
- Idempotent request UUIDs prevent duplicate Buddy proposals on retry
- Atomic file replacement ensures no partial writes
- Buddy proposals require explicit approval before mutating preferences (not automatic on chat completion)
- Contact/preference deletions cascade with consistent revision tracking

**No Distributed Transactions:**
- Buddy file and Profile file are separate, locked independently
- If Buddy approval write fails after Profile update, approval receipt is preserved and can be replayed

---

## Shared Kernel / External Dependencies

**External Shared Packages:**
- `@azure/functions` (framework only)
- Node.js built-ins (fs, crypto, path)
- **NO** UI component packages, validation libraries, or cross-module shared code

**Internal Shared Domain Logic:**
- Preference validation, matching, and duplicate detection (PreferenceValidationService, PreferenceMatchingService)
- Contact CRUD and identity validation (ContactService)
- Context assembly (BuddyContextService)

**Justification:** These are enforced by aggregate invariants. Duplication would create consistency risks.

---

## Bounded Context Boundaries

**Inbound:**
- QFFIdentity Editor (HTTP API)
- AI Buddy (HTTP API)
- QFFViz (read-only API)

**Outbound (Future):**
- QFFRepository (derived vectors, consolidated mappings)
- QFFModeler (lineage tracking)
- QFFViz (read-only queries)

**Data Contracts:**
- Profiles, Preferences, Contacts exchanged via JSON snapshots with revision metadata
- No tight coupling to consumers; read-only access via API
- Derived data (embeddings, lineage) owned by downstream contexts, not persisted here

---

## Design Decisions

See [IdentityRepository Design Decisions](./design-decisions.md) for:
- Stable source IDs and GUIDs
- Identity-wide persona scope
- Revision-checked writes
- Derived-data invalidation
- Contact ownership and scope
