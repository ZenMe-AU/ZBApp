# Business Context Documents for User-Facing Systems

- Status: Accepted
- Date: 2026-12-01

## Context

Developers designing user interfaces or user-accessible APIs often conflate **business-level interactions** with **technical implementation details**. Business context diagrams become cluttered with CRUD operations, HTTP methods, and field names—information that belongs in API specifications, not architecture documentation.

Meanwhile, stakeholders and product teams need a clear view of:
- Who uses the system and what they're trying to accomplish
- What information flows between systems and domains (not how it flows)
- Domain boundaries and data ownership

Business context must be **business-focused**, not API-focused, to serve as a source of truth for domain design and cross-team communication.

## Decision

Every user interface (UI) or user-accessible API must include a **business-context.md** file at the module root that documents:

1. **System diagram** (Mermaid): Actors, systems, and information assets flowing between them
2. **User interactions table**: User type | System component | Business outcome (what the user achieves)
3. **System/domain interactions table**: Source system | Target system | Information asset (not operations)

Place the system diagram before both tables, followed by the user interactions table and then the system/domain interactions table.

The business context is **not** API documentation. Technical details (endpoints, HTTP methods, payload schemas) belong in separate `api-specification.md` or similar.

### Information Assets vs. CRUD Operations

**Information Assets** are the business concepts that flow:
- Identity (user profile data)
- Preferences (settings and contexts)
- Approvals (decisions on recommendations)
- Buddy conversations (dialogue history)
- Missing Info questions (gaps in knowledge)
- Contacts (relations between people)
- Events (things that happened: PreferenceApproved, IdentityUpdated)

**NOT** CRUD operations:
- ✗ "Read profile, Update identity fields, Add preference"
- ✓ "Exchange identity data", "Exchange preference updates"
- ✗ "POST /v1/profiles/{id}/preferences"
- ✓ "Preference asset"

## Business Context Template

### Mermaid Diagram Structure

```mermaid
flowchart LR
  User("👤<br/>User type")
  System["System/Component<br/>domain"]
  External["External system<br/>domain"]

  subgraph Domain["Domain name"]
    API["System API<br/>type"]
    Storage["Storage/resource"]
  end

  User -->|"Business goal or interaction"| System
  System -->|"Information asset name"| External
  API -->|"Information asset name"| Storage
```

**Key principles:**
- Label arrows with **information assets** (Preferences, Identity, Approvals), not CRUD verbs
- Render human stakeholders (users, analysts, owners) as a Unicode person with a line break, using the Mermaid node syntax `Person("👤<br/>User")` (label the role in place of `User`)
- Group related systems in subgraphs to show domain boundaries
- Use external systems (LLM, cloud services) to show integration points

### User Interactions Table

| User Type | System Component | Business Outcome |
| --- | --- | --- |
| Identity user | QFFIdentity | **Manage preferences.** Add, search, edit and delete personal preferences and their applicable contexts. |
| Analyst | QFFViz | **Analyze identities.** View and analyze stored profiles. Read-only. |

**Guidelines:**
- Focus on **what users accomplish** (outcomes, goals)
- One row per distinct user goal, not per API endpoint
- Avoid technical details (fields, HTTP methods)

### System/Domain Interactions Table

| Source System | Target System | Information Asset |
| --- | --- | --- |
| QFFIdentity | Identity Repository | Identity (profile data: name, age, location, etc.) |
| QFFIdentity | Identity Repository | Preference (setting, context, and revision) |
| QFFIdentity | Identity Repository | Approval decision (accepted or rejected proposal) |
| Identity Repository | LLM provider | Buddy message (conversation request) |
| Dashboard | Identity Repository | Missing Info question (unanswered gap) |

**Guidelines:**
- List **what information flows**, not how (no HTTP methods, endpoints, or JSON schema)
- Asset names should be **singular nouns** (Identity, Preference, not Identities, Preferences)
- Include external systems (LLM, cloud services, other bounded contexts)
- One row per distinct **asset type**; group related operations under one asset

### What NOT to Include

- API endpoint paths (e.g., `GET /v1/profiles/{id}`)
- HTTP methods (GET, POST, PUT, DELETE, PATCH)
- Request/response payload structure
- Authentication or authorization flows
- Performance characteristics (caching, timeouts)
- Field-level schemas or data types

**Move these to:**
- `api-specification.md` or generated OpenAPI/AsyncAPI docs
- Architecture decision records (ADR) if design is non-obvious
- Code comments if implementation detail

## Boundaries

**When to include a business-context.md:**
- Module has a user-facing UI (web, mobile, CLI)
- Module exposes an API intended for other systems (not just internal helper functions)
- Module owns a bounded context in domain-driven design

**When NOT required:**
- Internal utility libraries or helper functions (no external users)
- Shared code libraries (unless they define a public API boundary)
- Database migrations or build scripts (not user-facing)

**Scope:**
- Each business context describes **one module's view** of its users and interactions
- Cross-module interactions are shown but detailed in the target module's context
- If a system is very large, create separate contexts for each major subsystem

## Versioning and Change

Business context diagrams may become stale as systems evolve. When updating:

1. **Keep the business view** (user goals, information assets) stable
2. **Update the system topology** if new systems join or domain boundaries shift
3. **Refresh the interaction tables** if assets or user goals change
4. **Link to external docs** for detailed flows (see "Related to" section below)

## Related Decisions

- [002: Prefer CQRS for API Architecture](./cqrs.md) – CQRS patterns guide how commands and queries separate; business context shows what assets flow
- [001: Prefer BASE over distributed ACID](./base-over-distributed-acid.md) – eventual consistency affects how systems exchange information assets
- [DDD guide](../ArchitecturePatterns/DomainDrivenDesign.md) – bounded contexts and ubiquitous language inform business context design

## References

- C4 Model: [Context Diagram](https://c4model.com/) – system-level view of actors and systems
- Domain-Driven Design (Eric Evans): Ubiquitous language and bounded contexts
- Simon Brown: "Software Architecture for Developers" – clarity over technical depth in context diagrams
