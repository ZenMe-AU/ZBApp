# IDT Function App - Business Context Refactor Summary

## Task
Refactor IDT Function App business context to follow design standards:
- Move technical details to separate information-model document
- Keep business-context.md focused on user interactions and information assets only

## Changes Made

### Refactored business-context.md
- **Before:** 336 lines (mixed business + technical)
- **After:** 48 lines (business-focused)

**Removed (now in information-model.md):**
- Aggregate definitions (Digital Twin, Input Data, Analytical Insight, Analyst Access Record)
- Service specifications (Twin Query, Input Submission, Analytical Agent)
- Technical properties, invariants, and storage details
- Architectural decision explanations
- Workflow examples and owner resource descriptions

**Retained (business-context focus):**
- Bounded context statement
- User Interactions table (what users accomplish)
- System/Domain Interactions (information assets, not operations)
- Related Contexts (connections to other modules)
- Mermaid diagram (clean, no background colors)

### Created information-model.md
New 450+ line document containing:
- All aggregates with properties and invariants
- Domain service specifications with I/O and guardrails
- Input Data vs. Identity Data distinction (business + technical)
- 8 architectural decisions with implementation details
- Owned resources specification
- Example workflow (analyst input submission)

## Compliance with Design Standards

✅ **Business Context Standards** (from Documentation/Decisions/business-context.md):
- User Interactions: "User Type | System Component | Business Outcome" format
- System/Domain Interactions: "Source | Target | Information Asset" (no CRUD verbs)
- No technical details (endpoints, methods, schemas)
- No background colors in Mermaid diagrams
- Clear bounded context
- Related contexts documented

✅ **Information Assets (not CRUD):**
- Twin state (computed insights)
- Input data (external observations)
- Access control (authorization metadata)
- Observation (external input)

## Related Documentation
- [business-context.md](./business-context.md) - Business-focused; user goals and information flows
- [information-model.md](./information-model.md) - Technical details; aggregates, services, decisions
- [README.md](./README.md) - Module overview and design context
- [Documentation/Decisions/business-context.md](../../../Documentation/Decisions/business-context.md) - Design standards
