# Prefer CQRS for API Architecture

- Status: Accepted
- Date: 2026-12-01

## Context

The repository contains multiple modules serving different business domains:
- Identity management with read-heavy profile queries and write-heavy preference updates
- Questionnaire systems mixing real-time queries with asynchronous event processing
- Analytics frontends (QFFViz) requiring optimized read access to derived data
- AI-assisted workflows (QFFIdentity, QFFLineage) with event sourcing needs

Monolithic read/write models force trade-offs:
- Query optimization can slow down command processing
- Read models can't be independently scaled or shaped for specific consumers
- Audit trails and event history become retrofits, not primary design elements
- Testing write and read logic requires coupling them together

## Decision

Prefer CQRS (Command Query Responsibility Segregation) for API architecture across the system:

**Commands (Writes):**
- Handle state changes through explicit command handlers
- Publish events to capture business intent and audit trail
- Enforce business invariants and transaction boundaries
- Optimize for correctness, not read throughput
- Return success/failure status, not query results

**Queries (Reads):**
- Access read-optimized models shaped for specific consumers
- Scale independently from write workloads
- Use eventual consistency to tolerate staleness
- Denormalize as needed for fast retrieval
- Never trigger side effects or business logic

## Boundaries

This preference does **not** mandate CQRS everywhere:

Apply CQRS when:
- Commands have complex business rules or multi-step workflows
- Read and write workloads scale differently
- Event history and audit trails are required
- Multiple consumers need different data shapes (derived models)
- Asynchronous processing improves responsiveness or resilience

Exclude CQRS when:
- It's an existing API (preserve current design)
- The user explicitly asked to exclude it

## Relationship to BASE Consistency

CQRS works well with BASE (eventual consistency):
- Commands apply locally and publish events immediately
- Read models consume events asynchronously and update
- Consumers tolerate temporary staleness (event propagation delay)
- No distributed transactions; async events replace two-phase commit

Combined pattern:
1. User submits command (e.g., "approve preference")
2. Command handler validates and publishes event (e.g., "PreferenceApproved")
3. Write model updated atomically with event
4. Read models subscribe and update asynchronously
5. Consumer sees updated state after propagation (eventually consistent)

This complements the [BASE over distributed ACID](./001-base-over-distributed-acid.md) decision.

## Relationship to Event Sourcing

CQRS + Event Sourcing is a natural pairing:
- Event Sourcing: Store the complete event log; rebuild state from events
- CQRS: Separate write model (event log) from read models (derived views)

Modules may choose:
- **CQRS only:** Separate read/write APIs; event logs optional
- **Event Sourcing only:** Complete audit trail; still monolithic read/write
- **CQRS + Event Sourcing:** Full audit trail + optimized read models (e.g., quest5TierEG, QFFLineage)
- **Neither:** Simple CRUD without separation or event history

Current module state:
- `quest3Tier`: Simple 3-tier (read/write monolithic)
- `quest5Tier`: Partial CQRS (direct calls mixed with async)
- `quest5TierEG`: Full CQRS + Event Sourcing
- `IdentityRepository`: Command-focused (read is query-only); events implicit
- `QFFIdentity`: Command-based API; read models on client

## Implementation Guidance

### Commands
- Explicit name: `CreatePreference`, `ApprovePreference`, `DeleteProfile`
- Accept input (e.g., preference keyword, definition, affinities)
- Return outcome (success/conflict/validation error)
- Publish events before returning to caller
- Idempotent: retries produce same visible outcome

### Queries
- Explicit name: `ListPreferences`, `GetProfile`, `SearchContacts`
- Accept filter/sort parameters
- Return data (never trigger mutations)
- May be served from cache or denormalized read store
- Scale queries independently from commands

### Events
- Describe what happened (past tense): `PreferenceCreated`, `ProfileDeleted`
- Include correlation/causation IDs for tracing
- Reference aggregates by ID, not content
- Immutable; published once and preserved for audit
- Consumers subscribe and build derived state

### Concurrency & Consistency
- Commands use optimistic locking (revisions, e-tags) to detect conflicts
- Read models tolerate eventual consistency (propagation delay)
- Compensation (reversal) is a forward action, not database rollback
- Failed commands leave no partial state; either commit or fail entirely

## Consequences

**Benefits:**
- Read workloads scale independently from write workloads
- Audit trails and event history are first-class, not retrofits
- Multiple read models serve different consumer needs (UI, analytics, matching)
- Async events decouple services; failures in one don't block others
- Testing write logic (commands) is simpler than testing monolithic read/write
- Eventual consistency tolerates partial infrastructure failures

**Costs:**
- Requires explicit separation; more code and coordination
- Eventual consistency means consumers see temporary staleness
- Event ordering and delivery must be managed (at-least-once, ordering)
- Debugging distributed flow harder than synchronous stack trace
- Schema evolution for events requires careful versioning

## Existing Gaps

This decision records the target; not all flows implement it perfectly:

- Identity Repository mixes query responses with write outcomes; pure CQRS would separate them
- QFFIdentity (UI) models commands implicitly; could be more explicit
- QFFLineage captures some events; not all business commands emit lineage events
- QFFViz reads directly; could benefit from dedicated read-model API

Address these gaps when modules evolve. Do not add generic event infrastructure in advance.

## Related Decisions

- [001: Prefer BASE over distributed ACID](./001-base-over-distributed-acid.md) – eventual consistency complements CQRS
- Architecture patterns: [CQRS.md](../ArchitecturePatterns/CQRS.md), [Event Sourcing](../ArchitecturePatterns/EventSourcing.md), [Event-Driven Architecture](../ArchitecturePatterns/EventDrivenArchitecture.md)
- Example implementation: [quest5TierEG](../../module/quest5TierEg/) (CQRS + Event Sourcing)

## References

- Wikipedia: [Command Query Responsibility Segregation](https://en.wikipedia.org/wiki/Command_Query_Responsibility_Segregation)
- Martin Fowler: [CQRS](https://martinfowler.com/bliki/CQRS.html)
- Greg Young: Event Sourcing and CQRS patterns
