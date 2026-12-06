# QFF Architecture - Quick Reference Checklist

## Project Status at a Glance

| Component | Status | Port | Depends On | Key Facts |
|-----------|--------|------|-----------|-----------|
| **IdentityRepository** | ✅ Phase 1 | 7181 | None | Tracks JSON fixtures; Buddy approval flow; Revision-checked writes |
| **QFFRepository** | ✅ Phase 1 | 7182 | None | LanceDB bootstrap; Only runtime owner of vectors |
| **QFFIdentity** | ✅ Partial | 5181 | IdentityAPI (7181) | Profile editor + AI Buddy; Customer approval only |
| **QFFViz** | ⚠️ Partial | 5180 | IdentityAPI (7181) | Vector tools disabled; Uses API adapter |
| **QFFMatcher** | 🚧 Phase 2 | 5183 | MatcherService | Privacy-scoped customer matches |
| **QFFModeler** | 🚧 Phase 3 | 5182 | Both APIs | Analyst model curation SPA |
| **QFFLineage** | ✅ Viewer | 5188 | None | Pure visualization; event JSON files |
| **MatcherService** | 🚧 Phase 2 | - | Both APIs | Privacy enforcement at service level |
| **DerivationService** | 🚧 Phase 2 | - | Both APIs | Backend vector/mapping generation |

---

## Critical Design Principles (Never Violate)

### Privacy
- ✅ **Customers** see only their own data + de-identified aggregates
- ✅ **Analysts** access full cross-identity data through authorized APIs
- ✅ **Services** enforce privacy at backend, never rely on UI hiding
- ✅ **Never expose counterpart evidence** in customer match results
- ✅ **No identity profiles copied** into QFF-derived records; link by ID only

### Source Authority
- ✅ Identity JSON is **authoritative** for preference source
- ✅ QFF-owned data is **secondary** (can be recomputed)
- ✅ **Never overwrite existing preferences** - approvals create new records
- ✅ **Preserve original records** for audit trail
- ✅ Supersession links point from new → sources

### Vector Invalidation
- ✅ **Text changes immediately invalidate vectors**
- ✅ **Refresh detects stale vectors** on each embedding cycle
- ✅ **Weight-only changes don't invalidate** submode embeddings
- ✅ **No vectors in identity JSON** - belong in QFF Repository only

### Score Terminology (Strictly Enforced)
- ✅ `embedding_similarity` - retrieval/ranking only; NOT correctness
- ✅ `confidence_score` - uncalibrated heuristic; versioned; threshold use only
- ✅ `probability` - Phase 5+ only; requires held-out calibration + metadata
- ✅ **Keep scores separate** in storage with version metadata
- ✅ **Never imply upgrade** between similarity → confidence → probability

### Approval Flow
- ✅ Customer approval creates **new preference** with approved wording
- ✅ Marks source preference(s) `superseded_by: [new_id]`
- ✅ **Preserves all originals** (never deletes or overwrites)
- ✅ Atomic write: new pref + supersession + archive in one transaction
- ✅ **Analyst overrides ≠ customer approval** - distinct workflows

### Repository Boundaries
- ✅ **Identity Repository owns:** identity data, preferences, relations, contacts, Buddy state
- ✅ **QFF Repository owns:** concepts, vectors, mappings, derivation runs, transactions
- ✅ **Never** in Identity JSON: derived vectors, embeddings, model metadata
- ✅ **Never** in QFF Repository: copies of full profiles or preference text
- ✅ **Link by stable IDs** - identity_id, preference_id, concept_id

---

## Running QFF Locally - Quick Commands

### Start All Components

```powershell
# Terminal 1: Identity Repository
$env:FUNCTIONS_WORKER_RUNTIME = "node"
$env:QFF_FIXTURE_MODE = "1"
pnpm --filter qff-identity-repository start

# Terminal 2: QFF Repository
$env:FUNCTIONS_WORKER_RUNTIME = "node"
$env:QFF_FIXTURE_MODE = "1"
pnpm --filter qff-repository start

# Terminal 3+: Individual UIs (optional)
pnpm --filter qff-identity dev              # Port 5181
pnpm --filter qff-viz dev                   # Port 5180
pnpm --filter qff-modeler dev               # Port 5182
pnpm --filter qff-matcher dev               # Port 5183
pnpm --filter qff-lineage dev               # Port 5188
```

### Key Test Commands

```powershell
# Full QFF test suite
pnpm exec vitest run module/QFF/vitest

# Generate test report
pnpm exec vitest run module/QFF/vitest --reporter=json --outputFile="$env:TEMP\qff-vitest-results.json"
node module/QFF/vitest/report.mjs "$env:TEMP\qff-vitest-results.json" "$env:TEMP\qff-repository-performance.json"

# Individual component tests
pnpm --filter qff-identity-repository test
pnpm --filter qff-repository test

# Migrate fixtures (assign GUIDs, remove vectors)
pnpm --filter qff-identity-repository migrate:fixtures
```

### Health Checks

```powershell
# Check services are responding
curl http://localhost:7181/api/v1/health    # Identity API
curl http://localhost:7182/api/v1/health    # QFF API

# List available fixtures
curl http://localhost:7181/api/v1/profiles

# Read one profile
curl http://localhost:7181/api/v1/profiles/AP

# Get QFF catalogue
curl http://localhost:7182/api/v1/catalogue
```

---

## Fixture Identities (Test Data)

```
AP (Aisha Patel)       - 24 preferences
├─ Technology peer
├─ Outdoor activity friend
└─ Community volunteer

DM (Daniel Mercer)     - 23 preferences
├─ Technology peer
├─ Christian friend
└─ Outdoor activity friend

ET (Emma Thompson)     - 25 preferences
├─ Technology peer
├─ Christian friend
└─ Culture & photography friend

LO (Liam O'Connor)     - 22 preferences
├─ Melbourne sport friend
├─ Melbourne culture friend
└─ Outdoor activity friend

MR (Marcus Reed)       - 21 preferences
├─ Melbourne sport friend
├─ Community volunteer
└─ Outdoor activity friend

SC (Sarah Chen)        - 47 preferences
├─ Christian friend
├─ Melbourne culture friend
└─ Outdoor activity friend

TOTAL: 162 preferences across 6 identities
```

**Key Properties:**
- Each has stable GUID `preference_id`
- Vector-only fields removed (Phase 1)
- Optional `XX-test-context.json` for baseline narratives
- Identity-wide affinities use `"persona": ""`

---

## Common Tasks & Workflow

### For Customer (via QFFIdentity)
1. ✅ Edit profile: name, age, location, occupation, summary
2. ✅ Manage preferences: add/edit/delete with keyword + definition + kind (interest/want/value/boundary)
3. ✅ Set persona affinities: label preferences with named personas (e.g., "Technology peer")
4. ✅ Chat with AI Buddy: ask for preference suggestions
5. ✅ Review Buddy proposals: shown in pending queue
6. ✅ Approve/archive proposals: creates new preference or dismisses suggestion
7. ✅ Manage contacts: add/edit known contacts

### For Analyst (via QFFViz + QFFModeler)
1. ✅ Explore profiles: read all identities, preferences, relations
2. ✅ Cleanse data: edit preferences via Identity API (revision-checked)
3. ✅ Save overrides: QFF-owned records in QFF Repository (Phase 2+)
4. ✅ Curate concepts: add/edit canonical concepts (Phase 3+)
5. ✅ Review mappings: approve/reject inferred preference→concept links (Phase 2+)
6. ✅ Trigger derivation: start backend semantic run with selected versions (Phase 2+)
7. ✅ Analyze vectors: view score distributions, heuristic confidence ranges (Phase 2+)

### For Platform Operator
1. ✅ Deploy locally: start both repositories with fixture mode
2. ✅ Migrate fixtures: assign missing GUIDs, remove vector fields
3. ✅ Monitor health: check API health endpoints
4. ✅ Run tests: validate integration boundaries
5. ✅ Review lineage: inspect OpenLineage DAGs in QFFLineage viewer

---

## API Endpoints Summary

### Identity Repository (Port 7181)

**Profiles:**
- `GET /api/v1/profiles` → list fixture selectors
- `GET /api/v1/profiles/{externalId}` → read profile + revisions
- `POST /api/v1/profiles` → create fixture (fixture mode)
- `DELETE /api/v1/profiles/{externalId}` → delete entire profile

**Preferences:**
- `POST /api/v1/profiles/{externalId}/preferences` → add preference
- `PUT /api/v1/profiles/{externalId}/preferences/{preferenceId}` → update with revision check
- `DELETE /api/v1/profiles/{externalId}/preferences/{preferenceId}` → delete preference

**Identity:**
- `PATCH /api/v1/profiles/{externalId}/identity` → edit biographical fields

**Contacts:**
- `GET /api/v1/profiles/{externalId}/contacts` → list contacts
- `POST /api/v1/profiles/{externalId}/contacts` → create contact
- `GET/PATCH /api/v1/profiles/{externalId}/contacts/{contactId}` → read/edit contact

**AI Buddy:**
- `GET /api/v1/profiles/{externalId}/buddy/memory` → read conversations + decisions
- `POST /api/v1/profiles/{externalId}/buddy/messages` → chat/diary + get recommendation
- `POST /api/v1/profiles/{externalId}/buddy/proposals/{id}/review` → refresh proposal
- `POST /api/v1/profiles/{externalId}/buddy/proposals/{id}/archive` → archive proposal
- `POST /api/v1/profiles/{externalId}/buddy/proposals/{id}/restore` → restore from archive
- `POST /api/v1/profiles/{externalId}/buddy/approvals` → confirm proposal → creates new preference

### QFF Repository (Port 7182)

**Catalogue:**
- `GET /api/v1/catalogue` → read active concepts + staleness (Phase 1 ✅)

**Planned (Phase 2+):**
- Concepts CRUD
- Mapping storage + retrieval
- Vector storage + search
- Derivation run persistence
- Match transaction logging

---

## Testing Checklist

### Unit Tests (✅ Phase 1)
- [ ] Preference GUID assignment is stable (unchanged across saves)
- [ ] Source fields preserved during edits (keyword, definition, kind, affinities)
- [ ] Revision-checked atomic writes (concurrent access rejected)
- [ ] AI Buddy approval creates new preference + marks source superseded
- [ ] Identity-wide affinities work without persona

### Integration Tests (✅ Phase 1)
- [ ] Identity Repository → QFF Repository boundary (link by ID, no copies)
- [ ] Text changes detected → vectors invalidated
- [ ] All 6 fixture identities migrate successfully

### Phase 2 Validation (🚧 Planned)
- [ ] Semantic derivation on all 6 fixtures
- [ ] Paraphrases map correctly to concepts
- [ ] Signed affinities preserved
- [ ] Matcher returns privacy-scoped results (no counterpart data)
- [ ] Match transaction persisted
- [ ] Idempotent request retries

### End-to-End (🚧 Phase 2+)
- [ ] Customer creates preference via QFFIdentity
- [ ] Buddy generates proposal
- [ ] Customer approves → new preference created + sources superseded
- [ ] Analyst reviews derived mappings in QFFModeler
- [ ] Analyst approves concepts
- [ ] Customer requests match → sees only their own explanation
- [ ] Lineage accurately reflects all flows

---

## Common Pitfalls to Avoid

### ❌ Never Do This

| Pitfall | Why | Correct Approach |
|---------|-----|------------------|
| Copy identity profile into QFF mapping record | Violates data boundary | Store only pref_id + concept_id links |
| Overwrite existing preference on approval | Loses audit trail + source context | Create new preference; mark source superseded |
| Store vectors in identity JSON | QFF-owned data should be in LanceDB | Vector write → QFF Repository only |
| Use confidence_score as probability | Uncalibrated; sets false expectations | Label explicitly as heuristic; defer prob to Phase 5 |
| Hide privacy controls in UI | Analyst could later bypass | Enforce privacy in service response |
| Auto-approve Buddy proposals | Requires explicit customer action | Save proposal → customer reviews → explicit approval |
| Access LanceDB directly from browser | Bypasses API contracts | All queries via QFF Repository API |
| Delete superseded preferences | Needed for audit + customer reference | Keep originals; mark with superseded_by link |
| Silently update preference text | Invalidates vectors; breaks reproducibility | Treat edit as new preference if needed |
| Treat test-context narratives as truth | Phase 2 persona-optional experiment separate | Don't publish inferred personas |

---

## Phase Dependencies (Do Not Skip Ahead)

```
Phase 1 ✅ (Complete)
  │
  ├─→ Phase 2 🚧 (Semantic derivation + Matcher + approval flow)
        │
        ├─→ Phase 3 🚧 (QFFModeler MVP)
        │     │
        │     ├─→ Phase 4 🚧 (Repository enhancements)
        │           │
        │           ├─→ Phase 5 🚧 (Probability calibration)
        │                 │
        │                 ├─→ Phase 6 🚧 (QFFViz redesign)
        │
        └─→ Production deployment (requires Phase 4+)
```

**Cannot start Phase 3 without Phase 2 complete.**
**Cannot deploy to production without Phase 4+ complete.**

---

## Documentation Files

| File | Purpose |
|------|---------|
| [ARCHITECTURE_REVIEW.md](./ARCHITECTURE_REVIEW.md) | Complete architecture review (this directory) |
| [ARCHITECTURE_DIAGRAM.md](./ARCHITECTURE_DIAGRAM.md) | Visual Mermaid diagrams (this directory) |
| [Readme.md](./Readme.md) | QFF mission, scenarios, design decisions |
| [plan-canonical-ontology.md](./plan-canonical-ontology.md) | 6-phase implementation plan + rationale |
| [IdentityRepository/readme.md](./IdentityRepository/readme.md) | Identity API contracts + design |
| [QFFRepository/readme.md](./QFFRepository/readme.md) | QFF Repository API + LanceDB schema |
| [QFFIdentity/readme.md](./QFFIdentity/readme.md) | Customer profile editor + Buddy design |
| [QFFViz/readme.md](./QFFViz/readme.md) | Analyst analytics UI (Phase 6 target) |
| [QFFModeler/readme.md](./QFFModeler/readme.md) | Analyst model curation UI (Phase 3) |
| [QFFMatcher/readme.md](./QFFMatcher/readme.md) | Customer matching UI (Phase 2) |
| [QFFLineage/readme.md](./QFFLineage/readme.md) | OpenLineage visualization |
| [QFFLineage/lineage-authoring-guide.md](./QFFLineage/lineage-authoring-guide.md) | How to update lineage events |

---

## Contacts & Approvals

**Architecture Owner:** [As defined in team]  
**Last Updated:** 2026-12-06  
**Next Review:** When Phase 2 begins

---

**This checklist is a living document. Update when:**
- Phase milestones complete
- API contracts change
- Deployment environment changes
- Security policies update
- Performance baselines established
