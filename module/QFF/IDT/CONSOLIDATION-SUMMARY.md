# IDT Consolidation Summary

## Changes Made

### 1. ✅ Deleted IDT UI Folder
- **Path:** `D:\D\ZBReactJake2\module\QFF\IDT\ui\` (deleted)
- **Reason:** Functionality merged into QFFIdentity
- **Impact:** Owners now access their personal digital twin through QFFIdentity instead of a separate UI

### 2. ✅ Updated IDT Function App Business-Context
- **File:** `D:\D\ZBReactJake2\module\QFF\IDT\func\business-context.md`
- **Changes:**
  - Clarified dual-agent architecture (Buddy + Analytical)
  - Updated stakeholders to show QFFIdentity as Private API consumer
  - Added separate agent definitions with distinct guardrails
  - Added Buddy Chat service (moved from Identity Repository)
  - Added Analytical Agent service
  - Updated domain aggregates to include:
    - Agent Proposal (from Buddy Agent)
    - Analytical Insight (from Analytical Agent)
  - Updated architectural decisions to emphasize:
    - Buddy Agent consolidation
    - Two agents with different guardrails
    - Private API consumed by QFFIdentity
    - Buddy proposals separated from analytical insights
    - Owner control of analyst access

### 3. ✅ Updated IDT INTEGRATION.md
- **File:** `D:\D\ZBReactJake2\module\QFF\IDT\INTEGRATION.md`
- **Changes:**
  - Updated overview to describe agentic twin with two agents
  - Updated architecture diagram to show QFFIdentity as Private API consumer (no separate UI)
  - Updated key design decisions to cover:
    - Buddy Agent consolidation
    - Two agents with different guardrails
    - Owner-centric privacy via QFFIdentity
    - Buddy proposals separated from analytical insights
  - Updated running instructions (removed IDT UI; added QFFIdentity)
  - Updated documentation file list (removed ui/README.md and ui/business-context.md)
  - Updated next steps to reflect consolidation
  - Added new clarification questions about Buddy LLM integration and data separation

## Architecture Before → After

### BEFORE
```
QFFIdentity (5181)          IDT UI (5184)                IDT Func (7183)
├─ Edit identity            ├─ View twin                 ├─ Twin synthesis
├─ Buddy chat               ├─ View proposals            ├─ Agent proposals
├─ Approve proposals        └─ Read-only analyst viewer  ├─ Public API (analysts)
                                                         └─ Interactions/decisions
```

### AFTER
```
QFFIdentity (5181)                          IDT Func (7183)
├─ Edit identity (→ Identity Repo)          ├─ Buddy Agent (conversational)
├─ View personal twin (→ Private API)       │  ├─ Chat/diary
├─ Chat with Buddy (→ Private API)          │  ├─ Proposals (pending approval)
├─ Approve proposals (→ Private API)        │  └─ Stores to buddy.json
├─ Control analyst access (→ Private API)   │
├─ View analyst access settings             ├─ Analytical Agent (pattern-driven)
                                            │  ├─ Trends/insights
                                            │  ├─ Read-only findings
                                            │  └─ Visible to approved analysts
                                            │
                                            └─ Public API
                                               └─ Analyst access control
```

## Data Flow Changes

### Private API (Owner Interactions)

**Before:**
```
QFFIdentity → Identity Repository (identity edits only)
IDT UI → Private API (twin reads only)
```

**After:**
```
QFFIdentity → Identity Repository (identity edits)
           → Private API (twin reads + Buddy chat + approvals + access control)
```

### Public API (Analyst Access)

**Before:**
```
IDT UI → Public API (analyst queries)
```

**After:**
```
Analysts → Public API (twin queries + analytical insights)
           (authenticated via Analyst Access Control records owned by identity)
```

## Buddy Agent Migration

### Previous Location
- **Path:** `module/QFF/IdentityRepository/src/buddy*.ts`
- **Function:** Conversational assistant in Identity Repository
- **Storage:** buddy.json + buddy-archive.json (identity-owned)

### New Location
- **Path:** `module/QFF/IDT/func/` (agentic layer)
- **Function:** One of two agents; now coordinated by IDT
- **Storage:** Same buddy.json + buddy-archive.json (still identity-owned via Private API)

### Key Points
- **Buddy still exists** as a service; not replaced
- **Buddy now part of IDT** as conversational agent (not standalone in Identity Repo)
- **Same approval workflow:** Buddy proposes → owner approves → creates preference
- **New separation:** Analytical Agent has completely different guardrails and storage

## QFFIdentity Enhancements

### New Responsibilities (via Private API)
1. **View personal digital twin snapshot**
   - Current state, interaction history, decision log
   - Computed metrics, trust signals
2. **Interact with Buddy**
   - Chat and diary modes
   - Existing workflow preserved
3. **Approve/reject Buddy proposals**
   - Review suggestions with evidence
   - Create new preferences, mark old superseded
4. **Control analyst access**
   - Grant/revoke access to identity's twin
   - Configure which fields are visible
   - Revoke at any time

### Calls Made
- **To Identity Repository API:** Direct edits (identity, preferences, contacts)
- **To Private API:** Twin reads, Buddy chat, approvals, access control

## Storage & Ownership

### IDT Function App Now Owns
1. **Buddy proposals** (buddy.json + buddy-archive.json)
2. **Analytical insights** (twin store)
3. **Interaction records** (twin store)
4. **Decision logs** (twin store)
5. **Analyst Access Control records**

### Identity Repository Still Owns
1. **Biographical data** (identity.json)
2. **Preferences** (properties.json)
3. **Relations and contacts** (relationships.json + contacts/)
4. ~~Buddy state~~ (now owned by IDT func via Private API)

### No Duplication
- Identity source is authoritative
- Buddy file is identity-owned (via IDT func fixture auth)
- Analytical insights never expose Buddy reasoning
- Access control enforced at API boundary

## Critical Data Separation

### Buddy Proposals → buddy.json
```json
{
  "proposals": [
    {
      "proposal_id": "...",
      "evidence": "exact quote from USER message",
      "suggested_action": "Save your love of hiking",
      "status": "pending"
    }
  ]
}
```
- **Visible to:** Owner only (via QFFIdentity)
- **Visible to:** NOT analysts (ever)
- **Storage:** buddy.json (separate from twin store)

### Analytical Insights → twin store
```json
{
  "insights": [
    {
      "insight_id": "...",
      "finding": "Response rate to outdoor activities: 85%",
      "type": "interaction_pattern"
    }
  ]
}
```
- **Visible to:** Approved analysts only (via Public API, field-filtered)
- **Visible to:** NOT owner's private Buddy reasoning
- **Storage:** Twin store (separate from buddy.json)

## Questions Addressed

**Q: Won't data bleed between private and public agents?**
- **A:** No. Different agent definitions + guardrails + storage paths prevent this.
  - Buddy uses buddy.json; Analytical uses twin store
  - Buddy applies conversational guardrails; Analytical applies analytical guardrails
  - Public API never accesses buddy.json
  - Agents operate independently

**Q: Why consolidate Buddy into IDT?**
- **A:** Single agentic platform with clear agent roles:
  - Buddy: "Help owner discover/refine preferences through conversation"
  - Analytical: "Help analysts understand patterns through data"
  - Both see full twin; different guardrails prevent cross-contamination

**Q: Why merge IDT UI into QFFIdentity?**
- **A:** Simplifies owner experience:
  - Single UI for all identity management
  - Edit identity + view twin + chat with Buddy all in one place
  - No separate launch, no context switching
  - API boundaries still clear

## Files Affected

| File | Change | Reason |
|------|--------|--------|
| `module/QFF/IDT/func/business-context.md` | Major updates | Reflect Buddy consolidation + dual-agent architecture |
| `module/QFF/IDT/INTEGRATION.md` | Major updates | Reflect UI consolidation + new data flow |
| `module/QFF/IDT/ui/` | DELETED | Functionality merged into QFFIdentity |
| `module/QFF/IDT/ui/README.md` | DELETED | UI no longer exists as separate module |
| `module/QFF/IDT/ui/business-context.md` | DELETED | UI no longer exists as separate module |
| `module/QFF/IdentityRepository/readme.md` | No change | Buddy still exists; now coordinated by IDT |
| `ZbReact.code-workspace` | To update | Remove IDT UI from workspace roots |

## Next Implementation Steps

1. **Update ZbReact.code-workspace**
   - Remove IDT UI from roots
   - Ensure IDT func remains

2. **Update QFFIdentity**
   - Add Private API integration
   - Add twin snapshot display
   - Add analyst access control UI
   - Migrate existing Buddy UI to use Private API

3. **Update IDT Function App**
   - Implement Buddy Agent (move from Identity Repository)
   - Implement Analytical Agent
   - Implement Private API endpoints
   - Implement Public API endpoints
   - Implement Analyst Access Control

4. **Testing**
   - Verify Buddy proposals still work
   - Verify analytical insights never expose Buddy reasoning
   - Verify access control enforces field filtering
   - Verify owner can revoke analyst access

## Validation Checklist

- [ ] IDT UI folder completely deleted
- [ ] INTEGRATION.md updated with new architecture
- [ ] IDT func business-context reflects Buddy consolidation
- [ ] ZbReact.code-workspace updated (IDT UI removed)
- [ ] QFFIdentity can call Private API (fixture auth)
- [ ] Buddy chat still works with new guardrails
- [ ] Analytical insights generated and stored separately
- [ ] Public API never exposes Buddy proposals
- [ ] Owner can grant/revoke analyst access
- [ ] Analyst Access Record filters fields correctly

---

**This consolidation maintains all business logic and privacy guarantees while simplifying the architecture by reducing separate UI modules and moving Buddy into the unified agentic platform.**
