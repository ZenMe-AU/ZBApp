# IDT Bidirectional Interface - Architecture Expansion

## Evolution of IDT Concept

### Previous Understanding (Read-Only)
```
Analysts → IDT Public API → query twin → analytical insights
```

### New Understanding (Bidirectional)
```
External Parties ⇄ IDT Public API
├─ Query:  read twin state, read insights
└─ Provide: submit observations, measurements, events, context

All external input recorded separately with full provenance
(who said what, when, with what confidence)
```

## Key Concept: IDT as Identity's Digital Face to the World

The IDT is **not just an interface for analysts to read data**. It's a **living, responsive interface** where other people can:
- **Ask questions** about the identity's state and patterns
- **Share observations** (what they've seen or measured)
- **Provide context** (events, circumstances, measurements)
- **Contribute data** (expertise, measurements, feedback)

All contributions are transparently attributed and never automatically become identity fact.

## Input Data vs. Identity Data: The Critical Distinction

| Aspect | Identity Data | Input Data |
|--------|---------------|-----------|
| **Authority** | Identity owner | External parties |
| **Storage** | identity.json | Separate input store |
| **Modification** | Only owner (direct) or Buddy (approved) | Never modifies identity |
| **Provenance** | Self-sourced | Explicitly attributed |
| **Example** | "My response rate: 80%" | "Analyst A observed: 85%" |
| **Owner decision** | Direct ownership | Review & decide to incorporate |

## Example: How Bidirectional Input Works

```
Day 1: Alice creates her identity
├─ Alice's self-reported: "I respond to 80% of messages"
└─ Stored in: identity.json

Day 2: Analyst A observes Alice in a study
├─ Analyst A submits via IDT Public API: 
│  "Alice's response rate in our study: 85%"
├─ Stored as: Input Data (not in identity.json)
│  - From: Analyst A
│  - Confidence: 0.9
│  - Timestamp: Day 2
└─ Twin recomputes immediately

Day 3: Analyst B does another study
├─ Analyst B submits: "Response rate: 92%"
├─ Stored as: Input Data (attributed to Analyst B)
└─ Analytical Agent generates insight:
   "Response rate varies by context:
    - Self-reported (Alice): 80%
    - Study A (Analyst A): 85% 
    - Study B (Analyst B): 92%
    - Average: 85.7% (confidence: 0.85 based on consensus)"

Day 4: Alice reviews her twin
├─ Sees: "Others report higher response rates than I self-report"
├─ Decides: "I'll update my preference to 85%"
├─ Creates: New preference record (supersedes old "80%")
├─ Linked to: Input data for full audit trail
└─ Result: 
   - Identity reflects owner's decision
   - Input data unchanged (shows what others said)
   - Full provenance preserved
```

## Why Bidirectional is Powerful

### For Analysts
- Not just reading data; can share observations
- Twin recomputes with new insights immediately
- Clear attribution: confidence in each piece of input

### For the Identity Owner
- Sees what others think/observe
- Decides what becomes "official" identity
- Complete transparency about data sources
- Input never automatically overwrites identity

### For the Twin System
- More complete picture (identity + external observations)
- Analytical insights can mark source mix (identity: 60%, input: 40%)
- Conflict detection (self-reported vs. observed)
- Learning from external feedback

## Architectural Implications

### Input Data Store (New)
- Stored in Identity Repository (but separate from identity.json)
- Maintains full provenance (source, timestamp, confidence)
- Never automatically modified
- Owner can review and decide to incorporate

### Analytical Agent Enhancement
- Reads both identity data AND input data
- Generates insights that mark source mix
- Confidence scores factor in source reliability
- Can detect consensus or divergence between sources

### Access Control Expansion
- **read_only:** Query twin only (can't submit input)
- **read_write:** Query twin + submit input (new capability)
- Input types can be restricted (observations only? measurements? context?)

### Twin Computation Changes
- Twin version increments on new input (not just identity changes)
- twin_version = max(identity_revision, input_revision)
- Twin snapshot includes both identity state + input timeline
- Insights computed fresh each time (reflects current input)

## Public API Changes

### Query Endpoints (unchanged)
```
GET /twin/{identity_id}
  - Query twin state (filtered per access record)

GET /twin/{identity_id}/insights
  - Query analytical insights (filtered per access record)
```

### Input Endpoints (new)
```
POST /twin/{identity_id}/input
  - Submit external observation
  - Input: { type, content, confidence, context }
  - Returns: { input_id, timestamp, acknowledgment }
```

### Access Control
- **read_only:** Only GET endpoints allowed
- **read_write:** GET + POST endpoints allowed
- Input types restricted per access record
- Time ranges enforced

## Implementation Checklist

### Database/Storage
- [ ] Add Input Data table/collection in Identity Repository
- [ ] Schema: input_id, identity_id, source_identity_id, type, content, confidence, timestamp, status
- [ ] Add input_revision tracking to twin schema
- [ ] Ensure input data is immutable (write-once)

### APIs
- [ ] Extend Twin Query service to include input timeline
- [ ] Add Input Submission endpoint (POST /twin/{id}/input)
- [ ] Update access control checks (read_only vs. read_write)
- [ ] Add input type validation per access record

### Analytical Agent
- [ ] Update to read input data alongside identity data
- [ ] Enhance insights to mark source mix (identity %, input %, etc.)
- [ ] Add confidence factors based on source reliability
- [ ] Support source-divergence detection insights

### Owner Experience (QFFIdentity)
- [ ] Show external input in twin view (attributed, with confidence)
- [ ] Allow owner to review input before incorporating
- [ ] Link new preferences to input data (audit trail)

### Testing
- [ ] Fixture: Analyst A submits input → twin recomputes
- [ ] Fixture: Multiple analysts submit conflicting input → insights mark divergence
- [ ] Fixture: Owner reviews input → creates preference → linked to input
- [ ] Fixture: Access revoked → no more input acceptance from that party
- [ ] Security: Identity owner cannot submit input (rejected)

## Key Principles (Updated)

1. ✅ **Source Authority** - Identity JSON authoritative; input is separate annotation
2. ✅ **Data Ownership** - Owner controls what becomes identity; input is external provenance
3. ✅ **Bidirectional Interface** - Query AND input; people can talk to the twin
4. ✅ **Separation of Concerns** - Buddy (owner) ≠ Analytics (external) ≠ Identity (owner's decision)
5. ✅ **Non-Destructive** - Input never modifies; supersession only
6. ✅ **Full Transparency** - All input attributed; confidence marked; sources clear
7. ✅ **Audit Trails** - Every insight and input traces to source
8. ✅ **API-First** - Service boundaries enforced
9. ✅ **Security Isolation** - Private ops (Buddy, identity edits) separate from public ops (input)
10. ✅ **External Sourcing Only** - Input from others only; owner edits directly or via Buddy

---

## Summary

**IDT transforms from read-only analytical engine to bidirectional digital interface:**
- External parties query twin and provide input
- Input recorded separately with full provenance
- Twin recomputes immediately with new insights
- Owner reviews external observations and decides what to incorporate
- Identity authority preserved; owner always in control
- Complete transparency about data sources and confidence

**This makes IDT the identity's true "digital face to the world"** — responsive, transparent, and grounded in the owner's authority.
