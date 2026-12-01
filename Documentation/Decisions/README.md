# Architecture Design Decisions

This folder contains Architecture Decision Records (ADRs) documenting strategic choices about how the system is built and operated.

## Decision Index

| Decision | Status | Date | Summary |
|----------|--------|------|---------|
| [001: Prefer BASE over Distributed ACID](./001-base-over-distributed-acid.md) | Accepted | 2026-10-27 | Use eventual consistency across service boundaries; no distributed transactions or two-phase commit |
| [002: Prefer CQRS for API Architecture](./002-cqrs-preferred-api-architecture.md) | Accepted | 2026-12-01 | Separate command (write) and query (read) APIs; enables independent scaling, audit trails, and event-driven integration |

## Decision Process

1. **Context:** Document the problem or design question
2. **Decision:** State the chosen approach clearly
3. **Consequences:** Explain benefits and costs
4. **Related Decisions:** Link to other ADRs and architecture patterns
5. **Status:** Accepted, Proposed, Superseded, etc.

## Related Documentation

- [Architecture Patterns](../ArchitecturePatterns/README.md) – documented implementations with trade-offs
- [Overview](../Overview.md) – system topology and module interactions
- Module-specific decisions go in each module's `readme.md` under "Design Decisions"
