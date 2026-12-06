# IDT Function App - Business Context

## Bounded Context

The Identity Digital Twin (IDT) Function App is a **bidirectional analytical engine and digital interface** for the identity to the world. It hosts a single **Analytical Agent** that generates pattern-driven insights and receives input from external parties (analysts, services, individuals). 

The IDT:
- **Serves** authorized parties via Public API (read analytical insights)
- **Receives** input from authorized parties via Public API (observations, questions, data)
- **Records** all external input as separate **input data** (never modifies identity; not identity source data)
- **Traces** input back to source (who, when, what, confidence)
- **Preserves** identity authority (input stored separately; identity owner controls what gets incorporated into identity)

The IDT is the **identity's digital face to the world**—queryable, responsive, and transparent about its provenance.

## Stakeholders & Interactions

```mermaid
graph TB
    Owner["👤 Identity Owner"]
    Analyst["👥 Data Analyst<br/>(approved access)"]
    Service["🔧 External Service<br/>(approved input)"]
    
    QFFIdentity["QFFIdentity<br/>(owner control center)"]
    
    IdentityRepo["Identity Repository<br/>(authoritative identity data)"]
    PublicAPI["Public API (IDT)<br/>(bidirectional interface)"]
    
    AnalyticalAgent["🤖 Analytical Agent<br/>(pattern-driven, read + write input)"]
    
    Owner -->|logs in| QFFIdentity
    QFFIdentity -->|edit identity/preferences<br/>chat with Buddy<br/>approve proposals| IdentityRepo
    
    Analyst -->|query twin state<br/>view insights<br/>provide observations| PublicAPI
    Service -->|query twin<br/>provide input data| PublicAPI
    
    PublicAPI -->|coordinates| AnalyticalAgent
    AnalyticalAgent -->|reads computed twin<br/>from cache/compute| IdentityRepo
    AnalyticalAgent -->|receives & records<br/>input data<br/>never modifies identity| IdentityRepo
    
    IdentityRepo -->|owns identity data<br/>controls what input<br/>becomes identity| PublicAPI
```

| Stakeholder | Query Interaction | Input Interaction | Via | Authorization |
|-------------|-------------------|-------------------|-----|----------------|
| Data Analyst | Query twin state and insights | Provide observations, context | IDT Public API | Identity owner approval |
| External Service | Query identity twin state | Provide measurement data, events | IDT Public API | Identity owner approval |
| Analytical Agent (Internal) | Pattern analysis and insights | Record input with provenance | Public API (internal) | Full twin access; analytical guardrails |
| Identity Repository | Authoritative source for identity | Receives input records (separate store) | IDT reads/writes via API | Coordinated integration |

## Aggregates

### Digital Twin

A computed representation of an identity's current state, historical interactions, and learned patterns (computed on-demand from Identity Repository data). The twin includes insights derived from both identity data and external input.

**Properties:**
- `identity_id` - stable internal identifier (owner of this twin)
- `twin_version` - increments when Identity Repository source changes OR new input is received
- `identity_revision` - link to identity source revision for traceability
- `input_revision` - link to latest input record revision (see Input Data aggregate)
- `computed_at` - timestamp of last computation
- `current_state` - runtime observations (capacity, interaction patterns, trust signals)
- `interaction_timeline` - ordered list of interactions (immutable events, identity-sourced)
- `input_timeline` - ordered list of external input (immutable events, external-sourced)
- `decision_log` - decision history (immutable events)
- `computed_metrics` - trust progression, social capital, affinity weights (computed from both sources)
- `analytical_insights` - learned patterns, detected trends, confidence scores

**Invariants:**
- Never copied or stored permanently; computed on-demand
- Linked to identity via stable ID and source revision
- Linked to input data via input revision (but input is separate store)
- All contained events are immutable; history preserved
- Analytical Agent reads full twin (identity + input) for pattern detection
- Stored in: Identity Repository (identity source); Identity Repository (input data, separate); IDT compute cache (temporary)

### Input Data

External information provided BY OTHER PEOPLE about the identity (observations, measurements, events, context). Input is marked with its external source and never automatically modifies identity; the identity owner decides whether to incorporate it.

**Properties:**
- `input_id` - unique UUID
- `identity_id` - who this input is about
- `input_type` - observation, measurement, event, context, question_response, etc.
- `source_identity_id` - who provided this input (analyst, service, other person)
- `source_type` - analyst, service, external_party, peer, etc.
- `content` - the actual input (text, structured data, etc.)
- `confidence` - source's confidence in the input (0.0-1.0, optional)
- `context` - optional contextual notes (why this input was provided, what it relates to)
- `created_at` - timestamp
- `status` - received, validated, incorporated, rejected (owner decision)

**Invariants:**
- Write-once, immutable upon creation
- **External source only** - never submitted by the identity owner themselves
- Never modifies identity data
- Stored separately in Identity Repository (not in identity.json)
- Owner can review and decide whether to incorporate into identity
- Attributed to source (traceability; who said what)
- Confidence scores indicate reliability and reliability tracking
- Full audit trail of what external observers reported
- Never deleted; supersession only (via new input record with contradiction/correction)
- When owner incorporates into identity, new preference record created (linked to input for provenance)

### Analytical Insight

A read-only observation generated by Analytical Agent about identity patterns, computed from both identity data AND external input.

**Properties:**
- `insight_id` - unique UUID
- `identity_id` - who this insight is about
- `insight_type` - trust_progression, interaction_pattern, decision_consistency, input_consensus, input_divergence, etc.
- `observed_data` - what agent analyzed (e.g., "Last 10 interactions + 5 inputs")
- `finding` - what agent discovered (e.g., "Response rate: 85%; input consistency: 92%")
- `confidence` - analytical confidence (0.0-1.0)
- `sources_analyzed` - breakdown of which sources contributed to insight (identity: 60%, input: 40%, etc.)
- `created_at` - timestamp

**Invariants:**
- Generated by Analytical Agent (analytical guardrails only)
- Read-only; never leads to preference changes
- Visible only to analysts with approved access
- Derived from both identity and input data
- Traces confidence back to source mix (identity-sourced vs. input-sourced)
- Stored in: Identity Repository
- Cannot trigger any data modification

### Analyst Access Record

Metadata controlling what an analyst or service can read and write via Public API (stored in Identity Repository).

**Properties:**
- `access_id` - unique UUID
- `identity_id` - owner granting access
- `accessor_identity_id` - who can access (analyst, service, etc.)
- `access_type` - read_only, read_write (can query and provide input)
- `allowed_read_fields` - set of fields visible (biographical? interactions? insights? metrics? input?)
- `allowed_input_types` - set of input types they can submit (observations, measurements, events, etc.)
- `allowed_time_range` - optional (start_date, end_date)
- `created_at` - timestamp
- `revoked_at` - null until revoked

**Invariants:**
- Owner can revoke at any time
- Public API enforces field filtering per record
- Public API enforces input type restrictions per record
- Full audit log of access grants/revocations
- Stored in: Identity Repository (owned by identity)

## Domain Services

### Twin Synthesis (Private API)
Read authoritative identity data via Identity Repository API; compute and return a queryable digital twin snapshot with Buddy proposals and analytical insights.

**Input:**
- `identity_id` - which identity (must match authenticated owner via fixture)

**Output:**
- Digital Twin snapshot with current state, interaction timeline, decision log, computed metrics, Buddy proposals, analytical insights, external input timeline

**Invariants:**
- Authentication enforced (owner can only access own twin)
- Always validates source revision before serving
- Returns versioned snapshot linking back to source
- Includes pending Buddy proposals
- Includes analytical insights from Analytical Agent
- Includes external input data with source attribution

### Twin Query (Public API)
Serve portions of a digital twin and analytical insights to authorized analysts and services.

**Input:**
- `identity_id` - which identity to query
- `accessor_identity_id` - who is querying (analyst, service, external party)
- `query_type` - what fields (interactions only? insights only? input? computed metrics?)

**Output:**
- Filtered twin snapshot (only approved fields visible)
- Filtered analytical insights (only approved fields visible)
- Filtered input data timeline (only approved input types and time ranges)

**Invariants:**
- Authorization checked via Analyst Access Record (read_only or read_write)
- Only approved fields returned; others filtered or null
- Buddy proposals NEVER visible to analysts
- Input data visible only if accessor has explicit approval for input queries
- Read access always allowed for read_only and read_write; write access only for read_write
- Access logged for audit

### Input Submission (Public API - External Sourced Only)
Accept input from external parties (analysts, services, other people) about the identity. This is how other people communicate observations, measurements, and context into the digital twin.

**Who can submit:** External parties with approved read_write access (defined in Analyst Access Record)
**Who CANNOT submit:** The identity owner themselves (they edit identity directly or via Buddy)

**Input:**
- `identity_id` - who this input is about
- `accessor_identity_id` - who is submitting this input (external party)
- `input_type` - observation, measurement, event, context, question_response, etc.
- `content` - the actual input (text, structured data, etc.)
- `confidence` - optional confidence score (0.0-1.0)
- `context` - optional contextual notes

**Output:**
- Input Data record stored with full provenance
- Acknowledgment with input_id and timestamp
- Twin recomputed immediately (twin_version increments; insights regenerated)

**Invariants:**
- Authorization checked via Analyst Access Record (must be read_write)
- Input type validated against allowed_input_types in access record
- **External source only** - accessor must NOT be the identity owner
- Write-once; never edited or deleted (supersession only)
- Attributed to source (accessor_identity_id, source_type, timestamp, confidence)
- Never modifies identity data directly
- Stored separately from identity.json
- Triggers twin re-computation (twin_version increments)
- Triggers analytical insights re-generation (agent sees new external input)
- Confidence scores preserved for uncertainty quantification

### Buddy Chat (Private API)
Conversational assistant for identity owner to explore, refine, and understand identity state.

**Input:**
- `identity_id` - owner (must match authenticated user)
- `message` - user's message to Buddy
- `context` - optional (current_intent, scope)

**Output:**
- Buddy's response (conversational)
- Potential proposal (if Buddy detects refinement opportunity)

**Invariants:**
- Authentication enforced (owner only)
- Buddy has access to full identity and twin state
- Buddy uses conversational guardrails
- Proposals require explicit owner approval
- Buddy reasoning never visible to analysts
- Buddy conversations stored in buddy.json (identity-owned)

### Approval Workflow (Private API)
Review and approve/reject Buddy proposals to incorporate into identity.

**Input:**
- `identity_id` - owner (must match authenticated user)
- `proposal_id` - which proposal to review
- `decision` - approve or reject
- `rationale` - optional explanation

**Output:**
- Decision recorded
- If approved: new preference/contact record created in identity
- If rejected: proposal archived

**Invariants:**
- Authentication enforced (owner only)
- Approval creates new immutable preference record (not an edit)
- Rejection archived; not deleted
- Full audit trail preserved
- Never automatic; always requires explicit owner decision

### Analytical Agent (Internal)
Pattern detection and insight generation over both identity data and external input.

**Input:**
- Identity data (read via API)
- Input data (read via API)
- Current twin state

**Output:**
- Analytical Insights with:
  - Finding (what pattern was detected)
  - Confidence score
  - Sources analyzed (which data contributed: identity 60%, input 40%, etc.)
  - Insight type (trust_progression, input_consensus, input_divergence, etc.)

**Invariants:**
- Read-only access to both identity and input data
- Never modifies anything
- Operates under analytical guardrails (evidence-based, pattern-driven)
- Marks insights with source mix (transparency about data origin)
- Confidence includes both analytical certainty AND source reliability
- Runs on-demand when twin is queried or input is submitted
- Buddy learns from decision patterns

### Buddy Chat (Private API)
Owner chats or journals with Buddy Agent; Buddy reads full twin context, calls LLM, stores reply, generates proposals.

**Input:**
- `identity_id` - owner (must match authenticated user via fixture)
- `conversation_id` - which conversation thread
- `message` - owner's message (chat or diary)
- `mode` - "chat" or "diary"

**Output:**
- Buddy reply (conversational)
- Buddy proposals (preferences, contacts, etc.)
- Stored in Buddy file (buddy.json)

**Invariants:**
- Authentication enforced
- Buddy reads full twin (all interaction history, decisions, preferences)
- Buddy applies conversational guardrails (LLM system prompt - friendly, contextual, non-prescriptive)
- Proposals stored pending → owner must approve separately via Approval Processing
- No automatic preference creation

### Approval Processing (Private API)
Owner approves or rejects a Buddy proposal, triggering preference update or proposal archival.

**Input:**
- `proposal_id` - which proposal to approve/reject
- `identity_id` - owner (must match authenticated user)
- `action` - approve, reject, or edit
- `owner_rationale` - optional explanation

**Output:**
- If approved: New immutable preference record created; old preference marked superseded; proposal archived
- If rejected: Proposal archived with rejection rationale
- If edited: Modified proposal returned pending re-approval

**Invariants:**
- Authentication enforced
- Approval creates new linked events (never overwrites)
- Full audit trail preserved
- Twin recomputed to reflect approval

### Analyst Access Control (Private API)
Owner grants or revokes analyst access to their twin and analytical insights.

**Input:**
- `identity_id` - owner (must match authenticated user)
- `analyst_identity_id` - who to approve/revoke
- `action` - grant or revoke
- `allowed_fields` - which fields analyst can see (if granting)
- `allowed_time_range` - optional time bounds (if granting)

**Output:**
- Analyst Access Record created or revoked

**Invariants:**
- Authentication enforced
- Owner controls all access to their own data
- Changes take effect immediately
- Full audit trail of access grants/revocations
- Public API enforces these permissions
- Buddy proposals never exposed to analysts

### Buddy Agent (Private API - Internal)
Agentic layer that handles conversational interactions with owner; generates Buddy proposals based on conversation + full twin context.

**Input:**
- Full digital twin (private; sees all)
- Current conversation/diary message
- Previous conversation history
- All saved preferences, contacts, decision history

**Output:**
- Conversational reply (friendly, contextual, responsive to what owner needs now)
- Buddy proposals (pending approval)
- Buddy insights (stored for future context)

**Invariants:**
- Runs synchronously during Buddy Chat
- Applies conversational guardrails (LLM system prompt - prioritize conversation over data collection, avoid generic praise, respect privacy)
- Never writes to identity source
- Never writes to public API or analytical store
- Proposals stored only in Buddy file (buddy.json + buddy-archive.json)
- Learning based on decision history only

### Analytical Agent (Public API - Internal)
Agentic layer that analyzes twin data to detect patterns and generate analytical insights for analysts.

**Input:**
- Full digital twin
- Access control rules (which fields analysts can see)
- Recent interactions and decisions

**Output:**
- Analytical insights (read-only findings; never lead to preference changes)
- Stored in IDT twin store (marked as public insights only)

**Invariants:**
- Runs asynchronously; updates twin snapshot
- Applies analytical guardrails (pattern-driven, evidence-based, hypothesis-focused)
- Never writes to identity source
- Never writes to Buddy file
- Insights visible only via Public API (and only to approved analysts with access)
- Completely separate from Buddy proposals
- Cannot trigger automatic preference changes

### Agent Reasoning (Internal)
Agentic layer analyzes twin data to detect patterns, learn preferences, and generate proposals.

**Input:**
- Full digital twin (private; agents see all)
- Recent interaction events
- Recent decision records

**Output:**
- Agent insights (detected trends, confidence scores)
- Pending proposals (awaiting owner approval)

**Invariants:**
- Runs asynchronously; updates twin snapshot
- Never writes to identity source
- Never writes to public API without approval
- Learning based on decision history only

## Input Data vs. Identity Data: Critical Distinction

**Identity Data** (in Identity Repository)
- Source of truth about the identity
- Owned and controlled by identity owner
- Edited directly by owner or via approved Buddy proposals
- Examples: biographical data, preferences, contacts, relationships
- Authorization: Owner fixture auth (edit); Buddy proposals (pending approval)
- Source: Owner only (or approved via Buddy)

**Input Data** (in Identity Repository, separate store)
- Information PROVIDED BY OTHER PEOPLE about the identity (external sourced)
- Analysts, services, or other individuals observing and sharing information
- Attributed to source (who said this, when, with what confidence)
- Never automatically modifies identity
- Owner reviews and decides whether to incorporate into identity
- Examples: observations ("Alice seemed engaged"), measurements ("Alice's response rate is 85%"), events ("Alice was invited to conference"), context ("Alice was working from coffee shop")
- Authorization: Defined per Analyst Access Record (input_type, time_range)
- Source: External parties only (never from the identity owner themselves)

**Key Principle: Input is External Provenance, Not Identity**

The IDT's public face is a **digital interface that other people can speak into**. External observers provide input to the twin, but this input is marked as external and never becomes identity fact until the owner explicitly incorporates it. This maintains the owner's authority over their identity while enabling a transparent, bidirectional interface where others can provide context, observations, and feedback.

**Example Flow:**
```
Analyst A observes Alice and submits via IDT Public API:
"Alice's response rate in our study: 85%"
↓
Twin records:
- Input Data: { from: Analyst A, type: measurement, value: "85%", confidence: 0.9, timestamp: ... }
- NOT added to Alice's identity
↓
Analytical Agent sees input and generates insight:
"External observations (92% average) differ from Alice's self-reported data (80%)"
↓
Alice views her twin and sees:
"External parties report: 85%, 92%, 88% (with confidence scores)"
↓
Alice can decide:
"I'll update my identity preference to 90% (average of observations)"
↓
Result:
- New preference record created in identity (Alice's decision)
- Linked to input data for full audit trail
- Input data remains unchanged (marked as external source)
```

## Architectural Decisions

### IDT Public API is Bidirectional: Query AND Accept Input from Others
- **Decision:** IDT Public API accepts both read requests (query twin) and write requests (provide external input)
- **Why:** Enables the digital twin to be a living, responsive interface; people can talk to it
- **Who provides input:** External parties (analysts, services, other people) — NOT the identity owner
- **Implication:** Twin recomputes immediately when new input arrives; analysts get fresh insights; owner can review external observations
- **Data ownership preserved:** Input never modifies identity directly; owner decides what to incorporate

### Buddy Agent Moved to IDT Func
- **Decision:** AI Buddy (conversational agent) is hosted in IDT func alongside Analytical Agent
- **Rationale:** Consolidates agentic intelligence in one platform; Buddy has access to full twin context (interactions, decisions, preferences); QFFIdentity remains a UI-only consumer
- **Implementation:** Private API hosts Buddy Chat service; Buddy file (buddy.json) stored separately for Buddy lifecycle; completely separate guardrails from Analytical Agent

### Two Agents, Different Guardrails
- **Decision:** Buddy Agent and Analytical Agent share same data access but have fundamentally different definitions and guardrails
- **Rationale:** 
  - Buddy: Conversational, LLM-driven, approval-based (generates preference proposals)
  - Analytical: Pattern-driven, evidence-based, read-only (generates insights for analysts)
  - Separation prevents accidental behavioral bleeding (friendly chat tone ≠ statistical analysis)
- **Implementation:** Each agent has distinct system prompt/rules; Buddy writes to buddy.json; Analytical writes to twin store; no shared reasoning logic

### Private API Consumed by QFFIdentity
- **Decision:** QFFIdentity calls both Identity Repository API (edits) and Private API (twin reads/Buddy)
- **Rationale:** Consolidates owner experience in single UI; no separate IDT UI module; keeps API responsibilities clear
- **Implementation:** QFFIdentity fixture-auth routes calls; Private API validates authenticated user; enforces ownership (can only access own twin)

### Buddy Proposals Separated from Analytical Insights
- **Decision:** Buddy proposals (pending preference changes) stored separately from Analytical insights (read-only findings)
- **Rationale:** 
  - Buddy proposals → stored in buddy.json → owner must approve → creates preference
  - Analytical insights → stored in twin store → visible to approved analysts → read-only
  - Prevents accidental exposure of Buddy reasoning to analysts
- **Implementation:** Buddy Chat stores to buddy.json; Approval Processing enforces separation; Public API never returns Buddy proposals

### Owner Control of Analyst Access
- **Decision:** Owner explicitly approves which analysts can see their twin and what fields are visible
- **Rationale:** Respects data ownership; prevents unauthorized analysis; enables granular privacy control
- **Implementation:** Analyst Access Record checked on every Public API request; Public API filters fields; changes take effect immediately

### Approval-Required Workflow
- **Decision:** All Buddy proposals require explicit owner approval before creating preferences (never automatic)
- **Rationale:** Aligns with QFF's AI Buddy pattern; respects owner autonomy; preserves decision history for learning
- **Implementation:** Buddy Chat stores proposals pending → Approval Processing → creates new preference, marks old superseded

### Immutable Events for Audit
- **Decision:** All interactions, decisions, approvals, and agent reasoning stored as write-once records
- **Rationale:** Preserves audit trail; enables learning from past decisions; allows reversal via supersession only
- **Implementation:** Events have unique IDs, timestamps, full context; corrections via new events, never edits

### Non-Duplication of Identity Source
- **Decision:** Never copy identity biographical data or preferences into twin storage
- **Rationale:** Preserves source authority (Identity Repository); reduces storage; maintains single source of truth
- **Implementation:** Twin is computed view linking by ID; always reads current identity state via API

### Source-First Validation
- **Decision:** Always check identity source revision before serving computed views
- **Rationale:** Detects stale twins; ensures consistency between source and derived views
- **Implementation:** Twin carries identity_revision; validation on each read; triggers recomputation if stale

## Related Contexts

| Context | Relationship | Boundary |
|---------|--------------|----------|
| Identity Repository | Source of authoritative identity data | IDT reads via API; never modifies identity |
| QFFIdentity | Owner's control center for identity and twin | QFFIdentity edits identity via Identity Repo; calls Private API for twin reads/Buddy; calls Private API for access control |
| Matcher Service | Consumer of twin state for matching | Reads via Public API (service-level auth) |
| Derivation Service | Consumer of twin context for semantic analysis | Reads via Public API (service-level auth) |
| QFFViz | Analyst analytics and QFF-owned data | QFFViz shows QFF concepts/vectors/analytical models; IDT UI shows twin-owned interactions/decisions/insights |
| QFFModeler | Analyst model curation | QFFModeler curates concepts; IDT shows identity behavior/decision patterns |

## Owned Resources

The IDT Function App exclusively owns:

1. **Interaction records** - immutable events recording identity interactions
2. **Decision logs** - immutable records of identity decisions with owner rationale
3. **Buddy proposals** - pending suggestions from Buddy Agent awaiting owner approval (buddy.json)
4. **Analytical insights** - read-only findings from Analytical Agent
5. **Computed runtime state** - current twin version, interaction patterns, trust signals
6. **Analyst Access Control Records** - which analysts can see which fields
7. **Buddy file (buddy.json + buddy-archive.json)** - full Buddy lifecycle (conversations, diary, proposals, approvals)
8. **Audit trails** - full provenance linking all computed views to source revisions

The IDT Function App does NOT own and must not cache/copy:
- Identity biographical data (owned by Identity Repository)
- Preferences, relations, contacts (owned by Identity Repository)
- Vectors, embeddings, mappings (owned by QFF Repository)
- Canonical concepts (owned by QFF Repository)
