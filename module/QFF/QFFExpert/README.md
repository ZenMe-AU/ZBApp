# QFF Expert

QFF Expert coordinates iterative research across fixture identities. A specialist defines search criteria; Expert sends a matching request to QFFMatcher, receives matching identity IDs and a short summary, and asks the corresponding IDTs for further information as needed. Expert UI presents the findings in an AG Grid dataset table.

Revised criteria can narrow an existing list through IDT follow-ups or expand it through new matching requests. All repository fixture identities are candidates; ordinary identity IDs are used without security filtering or pairwise-ID mapping.

Read the [agreed workflow and architecture](./design-architecture.md), [business context](./business-context.md), [UI design](./ui/design-architecture.md), and [function service design](./func/design-architecture.md).

## Boundaries and status

Expert calls Matcher and IDT, not Identity Repository directly. Agent definitions are planned for an Expert-owned JSON store; analytical results are planned for LanceDB through QFF Repository. IDT remains the representative of one identity, while Expert coordinates the research dataset.

The first fixture research slice is implemented: Expert UI on port 5191, Expert Func on 7191, Matcher discovery, IDT research follow-ups, AG Grid results, narrowing and expansion. See [run instructions](./ui/README.md) and [the prototype API contract](./func/api-specification.md). Manual Save now persists named, versioned research. Saved research reopens criteria, completed request steps and findings after reload. See [saved research storage](./saved-research.md).

## Decisions still open

The business workflow is agreed. The first prototype's criteria, result columns, API payloads and update rules are recorded in its API contract. Saved snapshot contracts are implemented; durable background execution still requires design decisions. Earlier proposals for exports, templates, version rollback, audit and multiple specialist roles are not automatically part of the first release. Production authorization is future work, not a fixture prerequisite.

## Conditional Expert workflow (implemented 8 December 2026)

See [Expert definitions and conditional matching](./conditional-matching.md) for the independent Expert agent workspace, additive APIs, required/optional gates, scoring and thresholds, existing Missing Info/Buddy integration, persistence and verification. This supersedes earlier statements that Expert definitions or conditional evaluation are only planned. Legacy Research remains separate and backward compatible. QFF Repository continues to own the embedding index.
