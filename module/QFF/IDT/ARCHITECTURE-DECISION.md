# IDT Architecture Decision: Final Split for Security Isolation

> Current fixture Expert integration: see [design architecture](./func/design-architecture.md). Expert supplies ordinary identity IDs, questions and matching context; no pairwise IDs, security filtering or specialist-access grants are prerequisites. The implemented API is the owner-preview metadata/query path; broader analytical models, access controls and input-submission flows described below are not evidence of implementation. The Buddy/IDT service separation remains unchanged.

## Summary

After exploring a consolidated architecture (Buddy + Analytical agents in IDT with QFFIdentity as sole UI), we've decided to **split back out** for better security isolation:

- **Identity Repository (7181)** owns identity data, Buddy agent, and Private API
- **IDT Function App (7183)** owns Analytical Agent and Public API only
- **QFFIdentity (5181)** integrates both: calls Identity Repository (edits/Buddy) and IDT Public API (analyst insights)

## Rationale

### Security Isolation
Buddy and Public API in the same function app create a **data-bleeding risk:** accidentally exposing Buddy reasoning, proposal state, or identity details to analyst queries. Separate systems reduce attack surface and accidental leakage.

### Data Authority
Buddy requires write access to identity data (buddy.json, proposals); Analytical Agent should never write identity data. Keeping Buddy in Identity Repository (where the data lives) aligns authority with ownership.

### Operational Clarity
- **IDT is stateless**: reads only via API, computes on-demand, never modifies
- **Identity Repository is authoritative**: owns identity, Buddy state, approval workflows
- **QFFIdentity is the user surface**: single control center for owners; integrated experience despite dual-API backend

### Governance
Clear separation makes it easier to:
- Audit who can access what (Buddy is owner-only; analytics are analyst-approved)
- Rotate credentials (IDT has read-only identity token; Identity Repository has write capability)
- Scale independently (IDT can be stateless, cached; Buddy is in Identity Repository with state)

## Comparison: Consolidated vs. Split

### Consolidated (Rejected)
```
IDT Function App (7183)
├── Buddy Agent (conversational, approval-based)
│   └── Writes buddy.json, proposals
│   └── Private API (owner-only)
│
└── Analytical Agent (pattern-driven, read-only)
    └── Reads full twin
    └── Public API (analyst-approved)

Risk: Same app can access both owner's Buddy reasoning AND analyst queries.
Concern: Accidental data bleed, shared error handling, shared credential scope.
```

### Split (Adopted)
```
Identity Repository (7181)          IDT Function App (7183)
├── Buddy Agent                      └── Analytical Agent
├── Identity Data                       └── Public API (read-only queries)
├── Private API (owner-only)             └── Never modifies data
└── Approvals & Access Control

Separation: Buddy writes in owner boundary; Analytics read-only in analyst boundary.
Benefit: Clear isolation, reduced blast radius, independent scaling/governance.
```

## Implementation Impact

### No Changes to User Experience
- **Owner:** Still accesses Buddy and twin via QFFIdentity (single familiar UI)
- **Analyst:** Still queries twin insights via IDT Public API or QFFIdentity
- **UX unchanged:** Same control flow, same features, cleaner backend

### Backend Reorganization
1. **Identity Repository**: Add/clarify Private API contracts
   - Twin reads (computed on-demand from identity data)
   - Buddy chat and approvals
   - Analyst access control metadata

2. **IDT Function App**: Remove Buddy, focus on analytics
   - Single Analytical Agent
   - Public API only
   - Read-only queries to Identity Repository
   - No state storage (compute or cache only)

3. **QFFIdentity**: Dual-API integration (already planned)
   - Calls Identity Repository Private API (edits, Buddy, twin reads)
   - Calls IDT Public API (analyst insights, optional)

### Data Migration
- Buddy state (buddy.json) stays in Identity Repository
- Interaction/decision history: clarify ownership (stays in Identity Repository initially; IDT reads via API)
- Analytical insights: computed by IDT on-demand; optionally cached in Identity Repository for performance

## Questions Resolved

| Question | Consolidated | Split | Adopted |
|----------|--------------|-------|---------|
| **Where does Buddy live?** | IDT | Identity Repository | ✅ Identity Repository (owns identity data) |
| **Where do approvals live?** | IDT | Identity Repository | ✅ Identity Repository (owns identity data) |
| **Where do analytical insights live?** | IDT | IDT or Identity Repository | ✅ Computed by IDT, optionally cached in Identity Repo |
| **Where does Private API live?** | IDT | Identity Repository | ✅ Identity Repository (owner auth, identity data) |
| **Where does Public API live?** | IDT | IDT | ✅ IDT (analyst auth, read-only queries) |
| **Data bleeding risk?** | Medium (same app) | Low (separate apps) | ✅ Split reduces risk |

## Next Steps

1. **Update Identity Repository documentation** to clarify:
   - Private API contracts (twin reads, Buddy chat, access control)
   - Buddy agent guardrails and state management
   - What happens on preference approval (creates new record in identity)

2. **Simplify IDT to Public API only**:
   - Remove Buddy references
   - Single Analytical Agent
   - Read-only integration with Identity Repository
   - No approval workflows

3. **QFFIdentity integration**:
   - Calls Identity Repository for all owner interactions (edits, Buddy, twin)
   - Calls IDT for optional analyst insights (or omit if not needed in UI)

4. **Testing**:
   - Fixture mode: QFFIdentity logs in, edits identity, chats with Buddy
   - Analyst mode: Analyst logs in, queries twin insights via IDT Public API
   - Access control: Owner approves analyst, analyst gains access; owner revokes, access denied

## Principle: Separation of Concerns

**Identity Repository** = Data Authority
- Owns identity source, Buddy state, approval workflows
- Private API for owner-only interactions
- Authoritative for all identity mutations

**IDT** = Analytical Engine
- Read-only queries to identity data
- Generates insights, patterns, trends
- Public API for analyst-approved queries
- Stateless; never modifies data

**QFFIdentity** = User Experience Layer
- Single control center for owners
- Integrates dual backends (Identity Repo + IDT)
- Same familiar UI; cleaner backend separation

---

**Decision Date:** Current session
**Decision:** Split for security isolation. Buddy + Private API in Identity Repository; IDT Public API only.
**Previous Decision:** Consolidated Buddy + Analytical + Private/Public APIs in IDT (archived in CONSOLIDATION-SUMMARY.md)
