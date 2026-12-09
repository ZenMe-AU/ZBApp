# Identity Digital Twin (IDT) - Integration with QFF Architecture

> Current fixture Expert integration: see [design architecture](./func/design-architecture.md). Expert supplies ordinary identity IDs, questions and matching context; no pairwise IDs, security filtering or specialist-access grants are prerequisites. The implemented API is the owner-preview metadata/query path; broader analytical models, access controls and input-submission flows described below are not evidence of implementation. The Buddy/IDT service separation remains unchanged.

## Overview

The Identity Digital Twin (IDT) is a **bidirectional digital interface and analytical engine** that synthesizes identity state for external access via a Public API. The IDT hosts a single **Analytical Agent** that generates pattern-driven insights from identity and external input data.

External parties (analysts, services, individuals) can:
- **Query** the digital twin (read insights, see state)
- **Provide input** (observations, measurements, events, context)

All external input is recorded separately with full provenance (who said what, when, with what confidence) and never automatically modifies identity data. The identity owner decides what external observations to incorporate.

**Separation of concerns:**
- **Identity Repository (7181)** - Owns identity data, Buddy agent, Private API, stores input data separately
- **IDT Function App (7183)** - Owns Analytical Agent and Public API, reads identity + input via API, never modifies identity
- **QFFIdentity (5181)** - Owner's control center; calls both Identity Repository (edits/Buddy) and IDT Public API (view twin state)

## Position in QFF Architecture

```
QFF System
├── Identity Repository (port 7181)
│   ├── Authoritative source: identity, preferences, relations, contacts
│   ├── Input Data store (external observations, separately stored)
│   ├── Buddy Agent (conversational, LLM-driven, approval-based)
│   │   └── Proposes preferences, contacts
│   │   └── Requires owner approval
│   │   └── Accessed by owners via QFFIdentity Private API
│   └── Private API (owner-only, fixture auth)
│       ├── Twin reads (computed on-demand from identity data)
│       ├── Buddy chat and approvals
│       └── Analyst access control
│
├── QFF Repository (port 7182)
│   └── Authoritative source: concepts, vectors, mappings
│
├── Identity Digital Twin (NEW)
│   └── Function App (port 7183)
│       └── Analytical Agent (pattern-driven, read-only)
│           ├── Reads identity via Identity Repository API (never stores)
│           ├── Reads input data via Identity Repository API (never modifies)
│           ├── Generates insights, trends, patterns
│           ├── Never modifies identity data
│           └── Accessed by external parties via Public API
│       └── Public API (bidirectional interface)
│           ├── Requires approval (from Identity Repository Analyst Access Record)
│           ├── Query endpoints: read twin state, read insights (read_only or read_write)
│           ├── Input endpoints: submit external observations (read_write only)
│           ├── Field-filtered per access record
│           └── All input attributed to external source
│
├── QFFIdentity (port 5181)
│   ├── Owner's control center
│   ├── Edits identity directly (Identity Repository API)
│   ├── Views digital twin snapshot (Identity Repo Private API)
│   ├── Chats with Buddy, approves proposals (Identity Repo Private API)
│   ├── Controls external access (Identity Repo Private API)
│   └── Can query IDT to view external input (IDT Public API, optional)
│
├── QFFViz (port 5180)
│   └── Analyst analytics (QFF-owned data)
│
├── QFFMatcher (port 5183)
│   └── Customer match requests
│
├── QFFModeler (port 5182)
│   └── Analyst model curation
│
└── QFFLineage (port 5188)
    └── Lineage viewer
```

## Key Design Decisions

### IDT is Bidirectional: Query AND Accept External Input
- **Decision:** IDT Public API accepts both read requests (query twin) and write requests (provide external input)
- **Who provides input:** External parties only (analysts, services, other people) — NOT the identity owner
- **Why:** Enables the digital twin to be a living, responsive interface; people can talk to it
- **Input storage:** Recorded separately from identity.json with full provenance (who, when, confidence)
- **Implication:** Twin recomputes immediately when new input arrives; insights reflect external observations
- **Data ownership preserved:** Input never modifies identity directly; owner decides what to incorporate

### IDT Never Modifies Identity Data
- **Decision:** IDT computes twin on-demand via Identity Repository API; never stores, caches, or modifies identity data
- **External input stored separately:** Input Data records stored in Identity Repository but NOT in identity.json
- **Why:** Preserves data authority; reduces attack surface; ensures single source of truth
- **How:** Twin links by stable ID (identity_id) to authoritative source; input data linked separately by input_revision
- **Implication:** All identity mutations happen in Identity Repository only; IDT cannot modify anything

### Buddy Agent Stays in Identity Repository
- **Decision:** Buddy agent (conversational, approval-based) lives in Identity Repository where it owns the data
- **Why:** Buddy requires write access (proposals, approvals); aligns data authority with data ownership
- **Separation:** Buddy is for owner self-reflection; external input is for external observers
- **How:** Identity Repository exposes Private API for Buddy interaction; IDT accesses via API, never directly
- **Implication:** IDT has zero knowledge of Buddy reasoning; no data bleeding risk

### Private API in Identity Repository (Owner Interactions)
- **Decision:** Private API (owner fixture auth) lives in Identity Repository
- **Buddy Chat:** Owner chats with Buddy agent (conversational guardrails, approval-based)
- **Twin Reads:** Twin computed on-demand from identity source + input data (all external observations visible)
- **Access Control:** Owner approves which external parties can see/input to their data
- **Why:** Owner interactions require owner auth and identity data authority
- **How:** QFFIdentity and IDT access via API calls, never directly

### IDT is Purely Public API (External Interactions)
- **Decision:** IDT hosts only the Public API for authorized external parties; no owner-facing functionality
- **What IDT owns:** Analytical insights only (computed on-demand, never stored permanently)
- **What IDT never owns:** Identity data, Buddy state, approval workflows, identity modifications
- **What IDT reads:** Identity data (via API, read-only) + Input data (via API, read-only)
- **Why:** Clean separation; IDT never modifies data; reduces security blast radius
- **How:** IDT reads identity via Identity Repository API (read-only); generates analytical views; exposes Public API

### Input Data is External Provenance, Not Identity
- **Decision:** Input from external parties is recorded separately from identity.json with full attribution
- **What it is:** Observations, measurements, events, context provided BY OTHER PEOPLE about the identity
- **What it's not:** Identity data, preferences, contacts, biographical information
- **Who can submit:** External parties with read_write access only (not the identity owner)
- **Owner decision:** Owner reviews external input and decides whether to incorporate into identity
- **Example:** Analyst says "Alice's response rate: 85%" → recorded as input data → owner can create new preference
- **Why:** Maintains data ownership; enables bidirectional interface; provides transparency about data sources

### Two Agents, Two Separate Systems
- **Buddy Agent (Identity Repository):** Conversational, LLM-driven, approval-based, generates proposals for owner
- **Analytical Agent (IDT):** Pattern-driven, evidence-based, read-only, generates insights for external parties
- **Why:** Prevents accidental behavioral bleeding; independent guardrails; different operational modes
- **How:** Buddy has write access (proposals) to Identity Repository; Analytical Agent has read-only access (via API)

### Immutable Events
- **Decision:** All interactions, decisions, approvals, and input are write-once, immutable records
- **Why:** Preserves audit trail; enables learning; prevents silent changes; supports supersession only
- **How:** Events stored with full timestamp, context, and provenance; corrections via supersession links

### Owner Controls External Access
- **Decision:** Owner explicitly approves which external parties can see their twin and what they can do
- **Access types:** read_only (query only) or read_write (query + provide input)
- **What's controlled:** Which fields visible (identity? interactions? insights? input?); which input types allowed
- **Storage:** Analyst Access Record stored and enforced in Identity Repository (owner's data authority)
- **How:** IDT Public API checks access record on every request; filters fields per approval; revocation is immediate
- **Why:** Respects data ownership; prevents unauthorized access or input; full audit trail

### Twin Computation Includes External Input
- **Decision:** Twin computed on-demand from both identity source AND input data
- **Why:** External observations are part of the full picture; insights reflect what others have said
- **Performance:** Twin recomputes immediately when new input arrives; cache invalidates on new input
- **Transparency:** Analytical insights mark sources (identity: 60%, input: 40%, etc.)

### Source-First Validation
- **Decision:** Twin version increments when identity source revision changes
- **Why:** Ensures consistency; detects stale twins; triggers UI refresh
- **How:** Twin carries identity_revision; every read validates source before serving

## Relationship to Existing Components

| Component | Relationship | Boundary |
|-----------|--------------|----------|
| **Identity Repository** | IDT reads identity data via Public API; writes never | IDT never modifies identity; never permanently stores identity data |
| **QFF Repository** | Separate owner of shared concepts and derived data | IDT does not depend on or access QFF Repository |
| **IDT Function App** | Backend for Analytical Agent and Public API | Sole runtime owner of analytical insights only |
| **QFFIdentity** | Owner's control center; calls both services | Calls Identity Repo (edits/Buddy); calls IDT Public API (analyst insights) |
| **QFFViz** | Shows QFF-owned analytical data (vectors, mappings) | QFFViz for QFF analytics; IDT for behavior/interaction analysis |
| **QFFMatcher** | May read twin state for match computation | IDT Public API provides twin snapshots (read-only) |
| **Derivation Service** | May read twin context for semantic analysis | IDT Public API provides interaction history (read-only) |

## Data Ownership Summary

```
Identity Repository          QFF Repository               IDT
├── Identity                ├── Concepts                 ├── Analytical Insights
├── Preferences             ├── Vectors                  ├── Interaction Analysis
├── Relations               ├── Mappings                 ├── Trend Detection
├── Contacts                ├── Derivation runs          └── Computed Twin Views
├── Buddy Conversations     └── Match Transactions          (temporary, read-only)
├── Buddy Proposals
└── Analyst Access Control

Authority: Identity JSON    Authority: LanceDB          Authority: Computed
           for identity              for analytical            on-demand from
           source data              data                     Identity Repository
```

## Running IDT Locally

### Start IDT and Its Consumers

```powershell
# Terminal 1: Identity Repository (port 7181)
$env:FUNCTIONS_WORKER_RUNTIME = "node"
$env:QFF_FIXTURE_MODE = "1"
pnpm --filter qff-identity-repository start

# Terminal 2: IDT Function App (port 7183)
$env:FUNCTIONS_WORKER_RUNTIME = "node"
cd D:\D\ZBReactJake2\module\QFF\IDT\func
pnpm start

# Terminal 3: QFFIdentity (port 5181) - consumes both Identity Repo (Private API) and IDT (Public API)
cd D:\D\ZBReactJake2\module\QFFIdentity
pnpm dev
```

## Documentation Files

| File | Purpose |
|------|---------|
| [IDT/func/README.md](file:///D:/D/ZBReactJake2/module/QFF/IDT/func/README.md) | Function App overview & design alignment |
| [IDT/func/business-context.md](file:///D:/D/ZBReactJake2/module/QFF/IDT/func/business-context.md) | Bounded context, aggregates, domain services, agents |
| [IdentityRepository/README.md](file:///D:/D/ZBReactJake2/module/QFF/IdentityRepository/README.md) | Buddy agent, Private API, identity data ownership |

**Note:** IDT UI has been consolidated into QFFIdentity. Owners access their personal digital twin and Buddy through QFFIdentity; analysts access analytical insights through IDT Public API.

## Key Principles (Alignment with Top-Level QFF)

1. **Source Authority** - Identity JSON is authoritative; IDT reads via API, never copies or stores
2. **Data Ownership** - Identity owner controls what analysts can see; full audit trail of access
3. **Separation of Concerns** - Identity Repository owns identity + Buddy; IDT owns analytics only
4. **Non-Destructive Operations** - All interactions/decisions immutable; supersession only
5. **Clear Boundaries** - Each component owns specific data; no duplication or cross-storage
6. **Audit Trails** - Every computed view and decision links back to source revision and timestamp
7. **API-First** - All access via service APIs; no direct file or database access across boundaries
8. **Security Isolation** - Private operations (Buddy, edits) separate from public operations (analyst queries)

## Integration with QFF Phases

**Current Status:** IDT at business-context level; function app underway

**Phase Integration:**
- **Phase 1 (✅ Complete):** Identity Repository + QFF Repository foundations
- **Phase 2 (🚧 Planned):** Semantic derivation + Matcher
  - **IDT Integration:** Matcher may read twin state for match computation via IDT Public API
  - **IDT Integration:** Derivation may read twin context for semantic analysis via IDT Public API
- **Phase 3+ (🚧 Planned):** QFFModeler, enhancements
  - **IDT Integration:** QFFModeler may reference twin data for behavior analysis via IDT Public API

## Next Steps for IDT Development

1. ✅ Create func workspace (done)
2. ✅ Consolidate IDT UI into QFFIdentity (done - deleted separate ui folder)
3. ✅ Populate README with business-context-level overview (done)
4. ✅ Create business-context documents (done)
5. ✅ Split architecture: Buddy + Private API → Identity Repository; IDT → Public API only (done)
6. 🚧 Implement IDT Function App:
   - Twin synthesis service (read Identity Repository API, never store)
   - Analytical Agent (pattern-driven, read-only)
   - Interaction analysis service
   - Public API contracts and validation
   - Analyst access control enforcement (read access records from Identity Repository)
7. 🚧 Update Identity Repository documentation:
   - Clarify Buddy agent + Private API contracts
   - Document Private API endpoints (twin reads, Buddy chat, approvals, access control)
8. 🚧 Integrate with QFFIdentity:
   - Add Private API calls to Identity Repository (edits, twin reads, Buddy)
   - Add Public API calls to IDT (optional analyst insights)
9. 🚧 Wire into QFF test fixtures:
   - Generate sample interaction/decision history
   - Validate twin computation on all 6 fixtures
10. 🚧 Integrate with backend services (Phase 2):
    - Matcher reads twin state if needed via IDT Public API
    - Derivation accesses twin context if needed via IDT Public API

## Questions for Clarification

As you develop IDT further, consider:

1. **Twin Computation Cost:** What's the performance cost of on-demand synthesis? Should there be a TTL cache (seconds/minutes)?
2. **Caching Strategy:** Compute fresh on every request, or cache briefly for analyst browsing sessions?
3. **Interaction Scope:** Should interactions be scoped to flight context only, or persistent across flights?
4. **Social Capital Metrics:** Which metrics should be computed (reciprocity, consistency, trust level)?
5. **Analyst Workflows:** Which analyst tasks drive IDT? Understanding identity behavior? Debugging matches? Learning patterns?
6. **Private/Public Data Separation:** How to ensure analytical insights never reference Buddy reasoning or private Buddy state?
7. **Access Record Synchronization:** How often does IDT refresh analyst access records from Identity Repository (immediate check vs. cached)?

---

**IDT is intentionally scoped to business-context level.** Detailed service contracts, API schemas, and implementation details will be developed as you iterate on the design.

