# IDT Architecture Update - Summary

## Decision Made

After exploring a consolidated architecture where Buddy and Analytical agents both lived in IDT, we've decided to **split back out for security isolation**:

### Final Architecture

```
Identity Repository (7181)
├── Buddy Agent (conversational, approval-based)
├── Identity Data (authoritative source)
├── Private API (owner-only, fixture auth)
└── Analyst Access Control (identity-owned records)

IDT Function App (7183)
├── Analytical Agent (pattern-driven, read-only)
├── Public API (analyst-approved, field-filtered)
└── Never modifies data; never stores identity

QFFIdentity (5181)
├── Calls Identity Repository (edits, Buddy, twin reads)
└── Calls IDT Public API (analyst insights, optional)
```

## Why Split?

| Concern | Consolidated | Split |
|---------|--------------|-------|
| **Data Bleeding Risk** | Medium (same app can access Buddy + analytics) | Low (separate systems) |
| **Data Authority** | Mixed (Buddy writes, Analytical reads) | Clear (Identity Repo writes, IDT reads) |
| **Security Isolation** | Shared credential scope | Independent credentials |
| **Operational Clarity** | Two agents in one app | One agent per app |

## Files Updated

### 1. **IDT/func/README.md**
- Changed IDT from "agentic twin synthesis" to "read-only analytical engine"
- Clarified that IDT never stores or modifies data
- Explained why Buddy stays in Identity Repository
- Added architecture decision table

### 2. **IDT/func/business-context.md**
- Updated stakeholders: removed Private API for owners (now in Identity Repository)
- Changed aggregates: removed Agent Proposal, Buddy concepts
- Focused on Analytical Insight aggregate only
- Simplified to show IDT as purely analytical

### 3. **IDT/INTEGRATION.md**
- Updated architecture diagram: separated Identity Repository (Buddy + Private API) from IDT (Public API only)
- Rewrote key design decisions to explain the split
- Updated data ownership table: Identity Repo owns Buddy/approvals/access control; IDT owns analytical insights only
- Updated next steps to reflect the split

### 4. **IDT/ARCHITECTURE-DECISION.md** (NEW)
- Documents the final split decision and rationale
- Compares consolidated vs. split approaches
- Explains why we chose split for security isolation
- Lists implementation impact (no UX changes, cleaner backend)

## Key Principles

1. **IDT is stateless** - reads via API, computes on-demand, never stores identity data
2. **Identity Repository is authoritative** - owns identity, Buddy, approval workflows
3. **Clear separation** - Buddy reasoning in Identity Repository, analytics in IDT
4. **No data bleeding** - Public API never accesses Buddy state; Analytical Agent has zero knowledge of Buddy
5. **Owner controls access** - Analyst Access Records stored in Identity Repository (identity's authority)

## User Experience Impact

✅ **No change** - Owners still use QFFIdentity; analysts still query twin insights
- Owners access Buddy and twin via QFFIdentity (single familiar UI)
- Analysts query insights via IDT Public API (or through QFFIdentity)
- Same features, cleaner backend separation

## Next Steps

1. ✅ Document split decision (ARCHITECTURE-DECISION.md)
2. ✅ Update business-context to reflect Public API only (business-context.md)
3. ✅ Update integration doc with new data flow (INTEGRATION.md)
4. ✅ Update func README to explain read-only nature (README.md)
5. 🚧 Update Identity Repository documentation (to explain Private API + Buddy ownership)
6. 🚧 Implement IDT Public API (read-only Analytical Agent)
7. 🚧 Implement access control enforcement (read Analyst Access Records from Identity Repository)
8. 🚧 Test with QFFIdentity to verify data flow

---

**Architecture is now documented and ready for implementation with clear security boundaries.**
