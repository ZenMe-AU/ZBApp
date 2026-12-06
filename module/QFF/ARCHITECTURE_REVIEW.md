# QFF Architecture Review

**Date:** 2026-12-06  
**Scope:** QFF (Quest Friend Finder) and all sub-projects  
**Status:** Phase 1 implementation (Identity Repository and QFF Repository foundations completed)

---

## Executive Summary

QFF is a sophisticated system for discovering compatible connections during a two-hour flight through a questionnaire-driven approach. The architecture is designed with strong separation of concerns across six sub-projects, emphasizing:

- **Privacy-first design:** Customers access only their own data; analysts have cross-identity access through authorized APIs
- **Source-of-truth preservation:** Identity JSON remains authoritative; derived data (vectors, mappings) stored separately in LanceDB
- **Staged, non-intrusive development:** Phased implementation over 6 phases with careful simulation validation before moving forward
- **Explicit customer control:** Approvals create new preferences; existing records are never overwritten

---

## High-Level Architecture

### System Topology

```
Users & Stakeholders
├── Identity Users (view/edit/approve own profile via QFFIdentity)
├── Data Analysts (read/write all identity data via APIs; cleanse/override via QFFViz)
└── Platform Operators (admin via VSCode/tooling)

User Interfaces
├── QFFIdentity (profile editor + AI Buddy chat/diary)
├── QFFMatcher (customer match requests - privacy-preserving)
├── QFFViz (analyst analytics & data cleansing)
├── QFFModeler (analyst canonical model curation)
└── QFFLineage (analyst lineage visualization)

Backend Services
├── Identity Repository API (TypeScript/Node.js Azure Functions)
├── QFF Repository API (TypeScript/Node.js Azure Functions + LanceDB)
├── Matcher Service (Azure Functions - Phase 2)
└── Semantic Derivation Service (Node.js Azure Functions - Phase 2)

Data Repositories
├── Identity Repositories (isolated JSON per identity in module/QFF/Identities/*)
└── QFF Repository (LanceDB - QFF-owned derived data only)
```

### Data Flow Principles

1. **Identity users** → QFFIdentity → Identity Repository API → Identity JSON + LanceDB-indexed references
2. **Customers requesting matches** → QFFMatcher → Matcher Service → (reads Identity API + QFF API) → returns requester-scoped result
3. **Analysts** → QFFViz → (Identity API for cleansing + QFF API for overrides)
4. **Analysts modeling** → QFFModeler → (Identity API for inputs + QFF API for concepts/mappings + Derivation service for runs)
5. **Semantic derivation** → Derivation Service → (reads Identity API + writes to QFF API)

---

## Sub-Project Architecture Details

### 1. IdentityRepository

**Purpose:** API for identity-owned source records (preferences, identity details, relations, contacts)

**Key Design Decisions:**
- Tracks JSON files in `module/QFF/Identities/<identity_id>/` following the naming pattern `<id>-*.json`
- Resolves provider-scoped `external_id` (Entra ID/social login) to internal `identity_id`; fixture mode treats them as equal
- Each preference gets a stable GUID `preference_id` assigned once
- Supports revision-checked atomic writes to prevent concurrent overwrites
- **Removes vector-only fields** from JSON; derived vectors belong in QFF Repository

**API Endpoints:**
- `GET /api/v1/profiles` - List available fixtures
- `GET /api/v1/profiles/{externalId}` - Read complete profile with revisions
- `POST /api/v1/profiles` - Create fixture (fixture mode only)
- `PUT /api/v1/profiles/{externalId}/preferences/{preferenceId}` - Update preference with revision check
- `POST /api/v1/profiles/{externalId}/preferences` - Add new preference
- `DELETE /api/v1/profiles/{externalId}/preferences/{preferenceId}` - Delete preference
- `PATCH /api/v1/profiles/{externalId}/identity` - Edit identity details
- `DELETE /api/v1/profiles/{externalId}` - Delete entire profile
- **AI Buddy endpoints:** `/api/v1/profiles/{externalId}/buddy/messages`, `/approvals`, `/proposals/{id}/{review|archive|restore}`, etc.

**Files Structure:**
```
Identities/
  <identity_id>/
    contacts/              # Contact references owned by this identity
      <contact_id>-identity.json
      <contact_id>-properties.json
    <id>-identity.json     # Biographical details + approved personas
    <id>-properties.json   # Preferences (interest/want/value/boundary)
    <id>-relations.json    # Known contacts + topic sharing
    <id>-buddy.json        # AI Buddy conversations + recommendations (pending)
    <id>-buddy-archive.json # Archived/approved recommendation history
    <id>-test-context.json # Optional legacy test narratives
```

**AI Buddy Integration:**
- Context built fresh on each request from: owner directory, identity, active/superseded preferences, conversations, diary, recommendations, contacts, decisions
- Stored in `<id>-buddy.json` (conversations + pending recommendations)
- Archive history in `<id>-buddy-archive.json` (approved/dismissed/restored lifecycle)
- Approval flow: proposal → explicit review → approval → creates new preference + marks sources superseded

**Identity Width Scope:**
- Affinity with `"persona": ""` applies identity-wide (no specific persona required)
- Named affinities for context-specific preferences
- Empty personas array `[]` = no affinity

**Running Locally:**
```powershell
$env:FUNCTIONS_WORKER_RUNTIME = "node"
$env:QFF_FIXTURE_MODE = "1"
pnpm --filter qff-identity-repository start  # Port 7181
pnpm --filter qff-identity-repository test
pnpm --filter qff-identity-repository migrate:fixtures  # Assign GUIDs, remove vectors
```

---

### 2. QFFRepository

**Purpose:** Exclusive owner of QFF-derived data - vectors, canonical concepts, mappings, derivation runs, match transactions

**Key Design Decisions:**
- **LanceDB as single runtime owner** - only QFF Repository accesses it (not clients or other services)
- **Link to identity records by stable IDs** - never copy full identity profiles
- **Active model authority** - `CanonicalModels/` has schemas/migrations/seed only; runtime state is authoritative
- **Vector metadata preserved** - embedding model/version/dimension stored with vectors, not in identity JSON
- **Dataset-level staleness** - track whole-dataset freshness, trigger full backend refresh on source changes
- **Vectors rebuild on source text changes** - invalidated when identity preference text is edited

**API Endpoints:**
- `GET /api/v1/catalogue` - Read active catalogue version, up to 100 concepts, staleness indicator
- **Planned (Phase 2+):** concept CRUD, mapping storage, derivation run persistence, match transaction logging

**Files Structure:**
```
QFFRepository/
  CanonicalModels/      # Versioned schema + initial seed (not editable; for bootstrap only)
  .data/                # Local LanceDB dataset (disposable, rebuilt from seed)
  src/
    repository.ts       # API endpoints
    types.ts            # Request/response shapes
```

**Concept Lifecycle:**
- Immutable IDs, definitions, optional aliases/examples/exclusions
- Typed relationships to other concepts
- Lifecycle status: `inferred` → `review` → `rejected`/`overridden`/`superseded`/`approved`
- Catalogue versioning tracks all changes

**Derived Mapping Records:**
- Link identity/preference ID + concept ID
- Store: relationship type, provenance/evidence, score method/values
- Versioning: model version, catalogue version, lifecycle status
- Never copy identity source; always link by ID

**Score Terminology (Critical):**
| Term | Use | Never Implies |
|------|-----|---------------|
| `embedding_similarity` | Vector retrieval/ranking only | Correctness or probability |
| `confidence_score` | Uncalibrated heuristic; versioned; for thresholds/review | Probability or certainty |
| `probability` | Phase 5+ only after held-out calibration | Anything until calibration metadata recorded |

**Running Locally:**
```powershell
$env:FUNCTIONS_WORKER_RUNTIME = "node"
$env:QFF_FIXTURE_MODE = "1"
pnpm --filter qff-repository start  # Port 7182
pnpm --filter qff-repository test
```

---

### 3. QFFIdentity

**Purpose:** Customer-facing UI for profile editing, AI Buddy assistance, and explicit preference approval

**Current State:**
- Profile editor (identity fields, preferences CRUD)
- AI Buddy chat/diary integration with private file memory
- Recommendation review and approval workflow
- Three forms of assistance:
  1. **Chat** - conversational editing of preferences
  2. **Diary** - personal notes and reflection
  3. **AI recommendations** - structured preference proposals requiring explicit approval

**Key Design Decisions:**
- **Customer sees their data only** - no access to other profiles
- **Approvals create new preferences** - never rewrite existing ones
- **Approvals require explicit confirmation** - no silent saves of AI suggestions
- **Buddy proposals preserved in archive** - with approved/dismissed/restored lifecycle
- **Supersession linkage** - new approved preference links to sources it supersedes
- **Recommendation targets** - optional contact-specific recommendations stored with owner identity

**Browser Checks:**
- `buddy-browser-check.mjs` - AI Buddy chat/diary/approval flow
- `contacts-browser-check.mjs` - Contact management
- `editor-browser-check.mjs` - Profile editing

**Local Launch:**
- Port 5181 (Vite dev server)
- Uses local Identity Repository API (port 7181)
- Test profiles: AP, DM, ET, LO, MR, SC

---

### 4. QFFMatcher

**Purpose:** Customer-facing app for requesting matches and viewing permitted results

**Interaction Flow:**
1. Customer submits match request (with optional current intent)
2. App calls Matcher Service
3. Matcher Service reads minimum data via Identity Repository + QFF Repository APIs
4. Matcher computes concept-based match, returns requester-scoped result only
5. Match transaction persisted to QFF Repository

**Key Design Decisions:**
- **Privacy enforcement in service, not UI** - browser cannot hide fields; service controls what's returned
- **No counterpart details ever exposed** - only requester's own data or de-identified aggregates
- **Minimal transaction persistence** - match record is QFF-owned, does not copy full profiles
- **Stable request IDs + idempotent retries** - prevent duplicate logical matches
- **Similarity ≠ confidence ≠ probability** - keep distinct signals with version metadata

**Local Launch:**
- Port 5183 (Vite dev server)
- Uses Matcher Service (Phase 2 implementation)

---

### 5. QFFViz

**Purpose:** Analyst-focused data analytics and cleansing UI

**Current Status:**
- Phase 1: Local Identity Repository API adapter
- **Legacy features disabled:** vector writes, embeddings API, raw file editor
- **Legacy vector tools now return 503** - heatmaps, similarity plots, keyword maps

**Future Design (Phase 6 - not requirements):**
- Analyst workflows only (exploration, cleansing, overrides)
- Read identity data via Identity Repository API
- Save QFF-owned overrides via QFF Repository API
- Never access files or LanceDB directly
- Call Matcher Service for analyst match previews (not compute in browser)
- Show dataset-level staleness indicator
- Support full backend refresh for stale data

**Local Launch:**
- Port 5180 (Vite dev server)
- Requires local Identity Repository (port 7181) running first

---

### 6. QFFModeler

**Purpose:** Analyst-facing canonical model curation and mapping review

**Planned Pages (Phase 3 MVP):**
1. **Model Overview Dashboard** - version/run/count summary + AG Grid history
2. **Canonical Concept Editor** - AG Grid editing with definitions, aliases, examples, relationships
3. **Mapping Review** - AG Grid filtering of inferred/review/rejected/overridden mappings
4. **Derivation Runs** - select versions, trigger backend run, inspect results
5. **Score Distribution** - Plotly chart for similarity/confidence threshold exploration

**Key Design Decisions:**
- **SPA/API boundary** - no direct file/LanceDB access from browser
- **Backend execution only** - no embedding generation or clustering in browser
- **Analyst actions distinct from approval** - cannot confirm customer preferences
- **AG Grid + Plotly only** - one visualization per page (except dashboard)
- **Version preservation** - all edits tracked with model/catalogue versions

**Local Launch:**
- Port 5182 (Vite dev server)
- Requires both Identity Repository (7181) and QFF Repository (7182)

---

### 7. QFFLineage

**Purpose:** Analyst-focused OpenLineage visualization for QFF data/job lineage

**Key Features:**
- Visualizes QFF business interactions as OpenLineage jobs, datasets, runs
- Read-only viewer; editing updates JSON files in `events/`
- Baseline covers IdentityUser profiles → QFFIdentity actions → Identity Repository API → JSON files
- Purple cards = datasets; green cards = jobs
- Solid arrows = run events; dashed arrows = declared mappings/dependencies

**Files Structure:**
```
QFFLineage/
  events/
    baseline/              # Initial mappings
      qff-identity/        # QFFIdentity action jobs
      identity-repository-api/  # API write endpoints
      placeholders/        # Other system namespaces (TODO)
  schemas/                # Custom LineageDatasetFacet
```

**Guidelines:**
- One event per JSON file
- Use stable run IDs for all events in a run
- Include job/dataset/schema facets but no credentials or identity records
- Conditional approvals modeled but not (yet) implemented

**Local Launch:**
- Port 5188
- No dependencies (pure visualization)

---

## Implementation Phases & Current Status

### ✅ Phase 1: Foundations (COMPLETE)
- ✅ CanonicalModels schemas and seed
- ✅ Identity Repository API + JSON adapter
- ✅ QFF Repository API + LanceDB bootstrap
- ✅ Identity fixtures with stable GUIDs
- ✅ Remove vector-only fields from identity JSON
- ✅ Migration tooling (`migrate:fixtures`)
- ✅ QFFViz adapted for Identity API reads

**Verification:**
```powershell
pnpm exec vitest run module/QFF/vitest --reporter=json --outputFile="$env:TEMP\qff-vitest-results.json"
node module/QFF/vitest/report.mjs "$env:TEMP\qff-vitest-results.json" "$env:TEMP\qff-repository-performance.json"
```

### 🚧 Phase 2: Semantic Derivation, Matcher Integration (PLANNED)
- Semantic derivation service (reads Identity API → writes QFF vectors/mappings)
- Matcher service (independent Azure Functions app)
- QFF Repository extended APIs for vectors, mappings, runs, transactions
- Customer preference approval flow (QFFIdentity submits → Identity Repository atomically creates new + marks superseded)
- Simulation validation on fixtures before full implementation
- Embedding similarity/heuristic confidence separation

### 🚧 Phase 3: QFFModeler MVP (PLANNED)
- Analyst-only canonical model curation SPA
- Concept CRUD editor
- Mapping review with score distributions
- Derivation run management
- No direct file/LanceDB access

### 🚧 Phase 4: Repository & Derivation Enhancements (PLANNED)
- Version history and reversible decisions
- Pub/Sub and batch updates
- Clustering proposals
- Concept merge/split workflows
- Calibration diagnostics prep

### 🚧 Phase 5: Probability Calibration (PLANNED)
- Held-out evaluation datasets
- Reliability curves, Brier score analysis
- Versioned calibration models
- Model versioning and rollback
- Approval workflow for calibration updates

### 🚧 Phase 6: QFFViz Redesign (PLANNED)
- Analyst-focused workflows only (not requirements-driven from legacy UI)
- Remove obsolete pages (vector heatmaps, similarity plots)
- Support identity-wide preferences (`"persona": ""`)
- Full backend refresh for stale data
- API-only access (no files/LanceDB)

---

## Critical Design Decisions & Constraints

### Privacy & Authorization
- **Customers:** Access only own data + de-identified aggregates
- **Analysts:** Full cross-identity data read through authorized APIs
- **Service boundary enforcement:** Privacy controls in backend services, never in UI
- **No counterpart evidence in customer results:** Match explanations use requester's own data only

### Source Data Ownership
- **Identity-owned:** Biographical details, preferences, relations, contacts
- **QFF-owned:** Vectors, canonical concepts, mappings, derivation runs, match transactions
- **Never copy identity profiles into derived records** - link by stable IDs
- **Source JSON is authoritative** - derived data is secondary, can be recomputed

### Embedding & Vector Policy
- Text changes **immediately invalidate vectors**
- Stale vectors detected on each refresh (compare current text to cache)
- Weight-only changes do NOT invalidate submode embeddings
- Vectors rebuild from scratch on text edits
- **No vectors in identity JSON** - all stored in QFF Repository

### Score Terminology (Strictly Enforced)
- **embedding_similarity:** Retrieval/ranking only; never probability
- **confidence_score:** Uncalibrated heuristic; must be versioned; for thresholds/review only
- **probability:** Phase 5+ only; requires held-out calibration + metadata recording
- Scores kept separate in storage with model/version metadata

### Preference Approval Flow
1. AI Buddy generates proposal (optional `target_contact_id`)
2. Proposal stored in `<id>-buddy.json` (pending review)
3. Customer explicitly reviews + confirms
4. Approval atomically:
   - Creates new preference with approved wording
   - Marks source preference(s) `superseded_by`
   - Preserves original records (never overwrites)
   - Archives recommendation to `<id>-buddy-archive.json`
5. Analyst actions (overrides) never imply customer consent

### Identity-Wide Scope
- Affinity with `"persona": ""` applies to identity, not tied to specific persona
- Useful for general interests/boundaries that span all connection types
- Optional test-context personas are baseline only, never implied by derivation
- Persona-optional matching is distinct experiment from persona-grouped baseline

### Fixture vs. Production
- **Fixture mode:** `external_id` = `identity_id`, no authentication, test profile selection
- **Production:** Verified login ID (Entra/social) → separate lookup → `identity_id` resolution
- Local development uses synthetic data only (disposable)
- Never deploy fixture mode to hosted environments

---

## Repository Boundaries

### Identity Repository Owns:
- Identity biographical data (name, age, gender, location, occupation, summary, details)
- Preferences (keyword, definition, kind, affinities/personas)
- Relations (contacts + topic privacy lists)
- Contacts (owned by identity, stored under `contacts/`)
- Buddy conversations, diary, recommendations, approval decisions
- Revision tracking for atomic writes

### QFF Repository Owns:
- Canonical concepts (labels, definitions, aliases, examples, exclusions, relationships)
- Derived mappings (identity/preference → concept mappings)
- Vectors (concept, preference, kind embeddings)
- Derivation run records + status
- Match transaction records (minimal, QFF-only data)
- Embedding metadata (model, version, dimension)
- Catalogue versioning + staleness indicator

### UI/Service Access Rules:
| Component | Identity API | QFF API | Direct File Access |
|-----------|--------------|---------|-------------------|
| QFFIdentity | ✅ own profile only | ❌ | ❌ |
| QFFMatcher | ✅ via Matcher service | ✅ via Matcher service | ❌ |
| QFFViz | ✅ all (analyst auth) | ✅ all (analyst auth) | ❌ |
| QFFModeler | ✅ analyst auth | ✅ analyst auth | ❌ |
| QFFLineage | ❌ | ❌ | ❌ (pure viewer) |
| Matcher service | ✅ minimum needed | ✅ minimum needed | ❌ |
| Derivation service | ✅ via API | ✅ via API | ❌ |

---

## Fixture Overview (6 Synthetic Identities)

| ID | Name | Personas (Test Context) | Preference Count |
|----|------|------------------------|-----------------|
| **AP** | Aisha Patel | Technology peer; outdoor activity friend; community volunteer | 24 |
| **DM** | Daniel Mercer | Technology peer; Christian friend; outdoor activity friend | 23 |
| **ET** | Emma Thompson | Technology peer; Christian friend; culture & photography friend | 25 |
| **LO** | Liam O'Connor | Melbourne sport friend; Melbourne culture friend; outdoor activity friend | 22 |
| **MR** | Marcus Reed | Melbourne sport friend; community volunteer; outdoor activity friend | 21 |
| **SC** | Sarah Chen | Christian friend; Melbourne culture friend; outdoor activity friend | 47 |
| **TOTAL** | | | 162 preferences |

**Key Fixture Properties:**
- Each preference assigned stable GUID `preference_id`
- Vector-only fields removed (embedding, embedding_model)
- Test context optional (legacy narrative for baseline comparisons)
- Identity-wide affinities use `"persona": ""`
- Fixtures can be updated by agents (Git-tracked, not production data)

---

## Running QFF Locally

### Quick Start (All Components)

```powershell
# Terminal 1: Identity Repository
$env:FUNCTIONS_WORKER_RUNTIME = "node"
$env:QFF_FIXTURE_MODE = "1"
cd D:\D\ZBReactJake2\module\QFF\IdentityRepository
pnpm start          # Port 7181

# Terminal 2: QFF Repository
$env:FUNCTIONS_WORKER_RUNTIME = "node"
$env:QFF_FIXTURE_MODE = "1"
cd D:\D\ZBReactJake2\module\QFF\QFFRepository
pnpm start          # Port 7182

# Terminal 3: QFFIdentity (optional)
cd D:\D\ZBReactJake2\module\QFF\QFFIdentity
pnpm dev            # Port 5181, uses Identity API at 7181

# Terminal 4: QFFViz (optional)
cd D:\D\ZBReactJake2\module\QFF\QFFViz
pnpm dev            # Port 5180, uses Identity API at 7181

# Terminal 5: QFFModeler (optional)
cd D:\D\ZBReactJake2\module\QFF\QFFModeler
pnpm dev            # Port 5182, uses both APIs

# Terminal 6: QFFMatcher (optional)
cd D:\D\ZBReactJake2\module\QFF\QFFMatcher
pnpm dev            # Port 5183, uses Matcher service (Phase 2)

# Terminal 7: QFFLineage (optional)
cd D:\D\ZBReactJake2\module\QFF\QFFLineage
pnpm dev            # Port 5188, no dependencies
```

### Key Commands

```powershell
# Tests
pnpm exec vitest run module/QFF/vitest
pnpm --filter qff-identity-repository test
pnpm --filter qff-repository test

# Fixture migration
pnpm --filter qff-identity-repository migrate:fixtures

# Type checking
pnpm --filter qff-identity-repository types
```

---

## Critical Testing Strategy

### Unit Tests
- Preference GUID stability and assignment
- Source-field preservation during edits
- Revision-checked atomic writes (concurrent access)
- Buddy approval flow (new preference creation + supersession)
- Score terminology separation (similarity vs. confidence)

### Integration Tests
- Identity Repository ↔ QFF Repository boundary
- Preference text changes invalidate vectors
- Analyst reads through authorized APIs only
- Match requester scoping (no counterpart data leaks)
- Idempotent request retries

### Simulation Tests (Phase 2)
- Paraphrases map correctly
- Specificity hierarchy
- Unrelated meanings rejected
- Exclusions respected
- Signed affinities preserved
- Identity-wide vs. persona-scoped comparisons

### Browser Tests (Playwright)
- QFFIdentity approval workflow
- Buddy proposal review/archive
- Contact management
- QFFMatcher result privacy
- QFFViz analyst operations

---

## Known Gaps & Phase Dependencies

### Phase 1 → Phase 2 Blockers:
- ❌ Semantic derivation service not implemented
- ❌ Matcher service not implemented
- ❌ Preference approval flow not wired (QFFIdentity → Identity Repository atomicity)
- ❌ QFF Repository write APIs for vectors/mappings not exposed

### Phase 2 → Phase 3 Blockers:
- ❌ QFFModeler SPA not built
- ❌ Derivation run submission/status APIs not exposed
- ❌ Mapping review APIs not exposed

### Deferred Until Phase 4+:
- Multi-writer scaling
- Version history and reversible decisions
- Clustering proposals
- Concept merge/split
- Calibration diagnostics

### Production-Before Considerations (Not Phase Work):
- Authentication/authorization enforcement
- Hosted Identity Repository file storage
- Hosted LanceDB with encryption
- Backup/retention policies
- Multi-region disaster recovery
- Audit logging
- Rate limiting

---

## Architecture Strengths

1. **Clear ownership boundaries** - Identity vs. QFF data separated explicitly
2. **Privacy-first design** - Enforced at service level, not UI layer
3. **Non-destructive updates** - Approvals create new records; originals preserved
4. **Staged, testable implementation** - Phases allow simulation and validation before moving forward
5. **Reversibility** - Analyst decisions are distinct from customer confirmations
6. **Traceability** - Lineage captured in OpenLineage format
7. **Explicit controls** - No silent changes; all approvals require customer confirmation
8. **Embedding invalidation** - Stale vectors detected and refreshed on source text changes

---

## Architecture Concerns & Mitigations

| Concern | Current Mitigation | Phase Work |
|---------|-------------------|-----------|
| Fixture mode allows profile impersonation | Test-only feature; production resolves login | Phase 1 ✅; Phase 2 auth |
| Vectors invalidated by text changes | Refresh on each embedding generation | Phase 2 (validate) |
| Analyst/customer approval blurred | Strict API boundaries; Analyst actions in QFFViz/Modeler distinct from customer approval in QFFIdentity | Phase 3 (enforce) |
| Probability not calibrated | Scores kept distinct; `probability` deferred to Phase 5 | Phase 5 calibration |
| LanceDB access not restricted | Single API owner pattern; only QFF Repository opens DB | Phase 2 (validate) |
| Derived data staleness | Dataset-level indicator; full refresh on backend | Phase 2+ (implement) |
| Contact/recommendation targets | Server validates target belongs to owner | Phase 2 (implement) |
| AI Buddy cost control | No auto-retry on paid requests; config-driven model selection; spending cap TBD | QFFIdentity (ongoing) |

---

## Recommended Next Steps

### Immediate (Q1 2025)
1. ✅ Verify Phase 1 repository boundaries with integration tests
2. ✅ Confirm fixture migration preserves all preference data
3. ✅ Validate Identity Repository API request/response shapes on all 6 fixtures

### Phase 2 Preparation
1. 🚧 Design semantic derivation pipeline on 6 fixtures
2. 🚧 Validate paraphrase/specificity/hierarchy mapping behavior
3. 🚧 Build Matcher service with privacy-safe scoping
4. 🚧 Wire preference approval flow in QFFIdentity
5. 🚧 Implement QFF Repository write APIs for vectors/mappings

### Validation Checkpoints
- Semantic derivation simulation passes on all fixtures + edge cases
- Matcher returns correct requester-scoped results (no counterpart data leaks)
- Preference approval creates new record + marks source superseded
- Embedding similarity/confidence/probability scored separately with version metadata

---

## Glossary

| Term | Definition |
|------|-----------|
| **External ID** | Provider-scoped login ID (Entra ID object ID or social login subject); fixture mode treats it as identity ID |
| **Internal ID** | Stable, opaque `identity_id` assigned to each identity; production resolved via login verification |
| **Persona** | Named context for preferences (e.g., "Technology peer", "Community volunteer"); optional affinity label |
| **Identity-wide** | Preference affinity with `"persona": ""` applying to identity, not specific to named personas |
| **Preference** | Keyword, definition, kind (interest/want/value/boundary), and optional persona affinities |
| **Affinity** | Signed number (-1 to 1) + persona name; expresses relationship to context |
| **Embedding similarity** | Vector similarity for retrieval/ranking; not correctness probability |
| **Confidence score** | Uncalibrated heuristic from multiple signals; versioned; for thresholds/review only |
| **Probability** | Calibrated correctness estimate (Phase 5+); requires held-out evaluation + metadata |
| **Supersession** | Link from new approved preference to source preference(s) it replaces |
| **Buddy proposal** | AI-generated preference suggestion requiring explicit customer review/approval |
| **Concept** | Hand-curated shared ontology label with definition, aliases, relationships, lifecycle status |
| **Mapping** | Link from identity preference to canonical concept with score/provenance |
| **Derivation run** | Bounded backend job generating vectors/mappings; versioned with model/catalogue metadata |

---

**Document End**
