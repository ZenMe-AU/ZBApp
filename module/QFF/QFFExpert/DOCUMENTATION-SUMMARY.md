# QFF Expert Documentation - Completion Summary

> Historical documentation record. The fixture workflow, scope and implementation status below are superseded by the [agreed iterative search architecture](./design-architecture.md). Earlier claims about mandatory pairwise IDs, authorization, non-mergeable datasets and runnable Expert workspaces are not current fixture requirements or implementation guarantees.

## Task
Create comprehensive documentation for QFF Expert module, including:
- README for func and UI workspaces
- Shared business context for func, UI, and module level
- Update related business contexts (IDT, Identity Repository)

## Deliverables

### 1. QFF Expert Func

**[func/README.md](./func/README.md)**
- Overview of backend service for specialist-driven analytical data collection
- Privacy-preserving design with pairwise identity isolation
- Data storage strategy (JSON definitions + LanceDB results)
- Specialist workflow (Define → Deploy → Analyze & Download)
- Owned resources specification
- Run and verify instructions

### 2. QFF Expert UI

**[ui/README.md](./ui/README.md)**
- Overview of specialist interface for agent definition and analysis
- Specialist workflow: Define agents → Deploy → Analyze & Export
- Multiple specialist roles with pairwise ID isolation
- UI features: Agent editor, deployment dashboard, results browser, export
- Privacy & security guarantees
- Run and verify instructions

### 3. QFF Expert Module Level

**[README.md](./README.md)** - Overview of the complete component and its planned integrations.

**[business-context.md](./business-context.md)**
- Shared UI and function bounded context: Privacy-preserving analytical research platform
- Complete system overview showing all actors and components
- User interactions: Specialists conduct research, maintain role separation, identity owners control access
- System/Domain Interactions: QFF Expert obtains pairwise IDs and authorization from QFFMatcher, then queries IDT, which accesses Identity Repository
- Related Contexts: QFFMatcher service, IDT Agent, Identity Repository, storage, LLM Provider, and QFF Repository

### 4. Updated Related Business Contexts

**[IDT/func/business-context.md](../IDT/func/business-context.md)**
- Added QFF Expert to Related Contexts
- "Consumer of analytical insights; queries IDT twins using pairwise IDs to collect domain-specific research data for specialists"

**[IdentityRepository/business-context.md](../IdentityRepository/business-context.md)**
- IDT accesses identity and owner-controlled access records; QFF Expert does not interact directly with Identity Repository

## Key Design Concepts

### Privacy-Preserving Pairwise IDs
- Each specialist/identity pair receives unique, non-mergeable identifier
- Specialist A sees Identity X as `pairwise_X_A`
- Specialist B sees Identity X as `pairwise_X_C`
- Cross-dataset merging is mathematically impossible

### Multiple Specialist Roles
- Single human can operate multiple specialist agents
- Each role maintains separate pairwise IDs and datasets
- Role separation enforced by design, not just UI restrictions

### Analytical Data Only
- Specialists access only computed insights, never raw identity data
- All data filtered through IDT's access control and guardrails
- Results stored anonymized in LanceDB, keyed by pairwise ID

### Data Ownership
- Identity owners approve specialist access via Identity Repository
- Specialists can only collect data for identities they're approved to analyze
- Full audit trail of specialist access and data exports

## Standards Compliance

✅ **Business Context Standards** (per Documentation/Decisions/business-context.md):
- User Interactions: "User Type | System Component | Business Outcome" format
- System/Domain Interactions: "Source | Target | Information Asset" (no CRUD verbs)
- No technical details (endpoints, methods, schemas)
- No background colors in Mermaid diagrams
- Clear bounded contexts and related contexts

✅ **Information Assets (not CRUD operations):**
- Agent definition (analytical queries and prompts)
- Analytical insight (patterns, metrics, findings)
- Dataset (aggregated anonymized results)
- Pairwise identity (privacy-preserving identifier)
- Authorization record (specialist access approval)

## Files Created
1. [QFFExpert/README.md](./README.md)
2. [QFFExpert/business-context.md](./business-context.md)
3. [QFFExpert/func/README.md](./func/README.md)
4. [QFFExpert/ui/README.md](./ui/README.md)

## Files Updated
1. [IDT/func/business-context.md](../IDT/func/business-context.md) - Added QFF Expert to Related Contexts
2. [IdentityRepository/business-context.md](../IdentityRepository/business-context.md) - Added QFF Expert actors, flows, and interactions

## Related Documentation
- [Privacy-Preserving Features](./func/README.md#privacy-preserving-design)
- [Specialist Workflow](./func/README.md#specialist-workflow)
- [Business Context Standards](../../../Documentation/Decisions/business-context.md)
