> Current MCP architecture: [Repository MCP](../../IdentityRepository/mcp/README.md) and [IDT flow diagrams](../diagram.md). IDT hosts only the client; existing REST mode remains available.

# Identity Digital Twin - Function App

> Current fixture Expert integration: see [design architecture](./design-architecture.md). Expert supplies ordinary identity IDs, questions and matching context; no pairwise IDs, security filtering or specialist-access grants are prerequisites. The implemented API is the owner-preview metadata/query path; broader analytical models, access controls and input-submission flows described below are not evidence of implementation. The Buddy/IDT service separation remains unchanged.

## Overview

The IDT Function App is a **bidirectional digital interface and analytical engine** for identity data. It hosts a single **Analytical Agent** that generates pattern-driven insights while accepting external input from other people.

The IDT is **not a data store**—it is a computed, analytical service that:
- Reads identity data via Identity Repository API (never stores or modifies)
- **Accepts input from other people** (analysts, services, individuals) via Public API
- **Saves external input separately** (never modifies identity; owner decides what to incorporate)
- Generates analytical insights that combine both identity data and external observations
- Serves a **Public API** for authorized external parties to query and provide input
- Maintains strict data isolation, attribution, and audit trails

The IDT is the **identity's digital face to the world**—a queryable, responsive interface where other people can observe, ask questions, and provide context. All external input is transparently attributed and never automatically becomes identity fact.

## Purpose

Enable authorized external parties to query identity patterns and insights, while also accepting their observations and input. Maintain data ownership with the identity: external observations are recorded separately and transparently, never modifying identity until the owner decides to incorporate them.

## Key Responsibilities

1. **Read** authoritative identity data via Identity Repository API (read-only)
2. **Synthesize** a queryable digital twin representation (computed on-demand)
3. **Accept input** from external parties (analysts, services, other people) via Public API
4. **Record input separately** with full provenance (who, when, confidence) — never modifies identity
5. **Generate** analytical insights via Analytical Agent (combining identity data + external input)
6. **Serve** Public API endpoints for authorized external parties (bidirectional: query AND input)
7. **Enforce** access control (read Analyst Access Records from Identity Repository)
8. **Maintain** audit trails linking all insights and input back to source data

## Architecture Decisions (Aligned with Top-Level QFF)

### IDT is Bidirectional: Query AND Accept External Input
- **Decision:** IDT Public API accepts both read requests (query twin) and write requests (provide external input)
- **Why:** Enables the digital twin to be a living, responsive interface; people can talk to it
- **Who provides input:** External parties (analysts, services, other people) — NOT the identity owner
- **Implication:** Twin recomputes immediately when new input arrives; insights reflect external observations
- **Data ownership preserved:** Input never modifies identity directly; owner decides what to incorporate

### IDT Never Modifies Identity Data
- **Decision:** IDT computes twin on-demand via Identity Repository API; never stores, caches, or modifies identity data
- **External input stored separately:** Input Data records stored in Identity Repository but NOT in identity.json
- **Why:** Preserves data authority; reduces attack surface; ensures single source of truth
- **Implication:** All identity mutations happen in Identity Repository only; IDT cannot modify anything

### Buddy Agent Remains in Identity Repository
- **Decision:** Buddy agent (conversational, approval-based) lives in Identity Repository where it owns the data
- **Why:** Buddy requires write access (proposals, approvals); aligns data authority with data ownership
- **Implication:** IDT has zero knowledge of Buddy reasoning; no data bleeding risk

### Two Separate Systems for Clear Isolation
| Aspect | Identity Repository | IDT Function App |
|--------|----------------------|------------------|
| **Authority** | Identity, Buddy, Approvals | Analytical insights only |
| **API** | Private (owner-only) + Public (external parties, via IDT) | Public (external parties) |
| **Data Modified?** | Yes (preferences, contacts, Buddy) | No (read-only identity; write input data only) |
| **Input** | Direct edits by owner, Buddy proposals | External input from other people |
| **Credentials** | Writer (identity mutations) | Reader (identity queries) + Input writer (external only) |
| **Scaling** | Stateful (Buddy conversations, approvals) | Stateless/cached (compute on-demand) |

### Owner Controls External Access
- **Decision:** Owner explicitly approves which external parties can see their twin and what they can do
- **Access types:** read_only (query only) or read_write (query + provide input)
- **Storage:** Analyst Access Records stored in Identity Repository (identity's data authority)
- **Enforcement:** IDT Public API checks access record on every request; filters fields per approval
- **Revocation:** Immediate; no caching across access revocations
- **Revocation:** Immediate; no caching across access revocations

### Analytical Insights Are Computed on Demand
- **Decision:** Twin computed fresh from Identity Repository data; no permanent local copy
- **Why:** Ensures freshness; preserves authority; reduces storage
- **Performance:** May cache for seconds/minutes if needed; cache invalidates on identity source change

## Design Alignment with Top-Level QFF Decisions

### Source Authority
- **Identity JSON remains authoritative** - IDT reads via Identity Repository API, never copies or stores
- **Link by stable IDs** (identity_id) - no embedded identity data stored locally
- **Track source revisions** - twin version increments when identity source changes

### Privacy Preservation
- **Owners** access their twin and Buddy via QFFIdentity (calls Identity Repository Private API)
- **Analysts** access approved insights only via IDT Public API (field-filtered per access record)
- **Separation** - Buddy reasoning never visible to analysts; analytical insights never depend on Buddy state

### Non-Destructive Updates
- **Record all interactions** as immutable events (in Identity Repository or IDT as appropriate)
- **Never delete history** - mark superseded only
- **Preserve decision rationale** for audit and learning

### Clear Boundaries
- **Identity Repository owns:** Biographical data, preferences, relations, contacts, Buddy state, approval workflows, access control
- **IDT owns:** Analytical insights only (computed on-demand, not stored)
- **QFF Repository owns:** Vectors, mappings, semantic derivations; IDT does not depend on them or access QFF Repository.

## Running Locally

```powershell
$env:FUNCTIONS_WORKER_RUNTIME = "node"
pnpm start  # Port 7183 (loopback)
```

**Prerequisites:**
- Identity Repository (7181) running

**Integration:**
- IDT reads identity data via Identity Repository API
- IDT reads Analyst Access Records via Identity Repository API
- IDT generates insights for analysts via Public API
- QFFIdentity calls IDT Public API to show analyst insights (optional)

## Key Principles

1. **Read-Only by Design** - IDT never modifies identity data
2. **Stateless Engine** - Compute on-demand; no permanent state
3. **Data Authority Preserved** - All identity data authority in Identity Repository
4. **Approval-Required Access** - Analysts must have owner-approved access
5. **Audit Trails** - Every insight traces back to source identity data
6. **Separation of Concerns** - Buddy (Identity Repo) ≠ Analytics (IDT)

## Next Steps

1. Implement Analytical Agent (pattern detection, trend analysis)
2. Implement Public API contracts
3. Implement access control enforcement (read Analyst Access Records from Identity Repository API)
4. Integrate with QFFIdentity (optional Public API calls for analyst insights)
5. Test with fixture identities to verify no data leakage


### Local preview prompt

The owner preview reads [digital-twin.md](../../QFFIdentity/prompts/digital-twin.md) from the shared checkout on each request. Keep the relative file path available when running from dist. The local QFFIdentity **View Prompt** editor updates that file. IDT inserts the preview policy at `{{fixturePreviewPolicy}}`. The independent response review, source permissions and external research instructions remain in IDT.
