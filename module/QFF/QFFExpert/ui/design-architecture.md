# QFF Expert UI — Design Architecture

Status: fixture research UI and saved research library implemented; see [run instructions](./README.md) and [prototype behavior](../func/api-specification.md). The [agreed fixture workflow](../design-architecture.md) is the cross-workspace source of truth. The workspace contains a Vite/TypeScript application using the existing AG Grid dependency.

## User workflow

The specialist defines search criteria, starts the research, reviews an AG Grid dataset, then supplies new criteria to refine it. Expert can begin with many candidates and narrow the list, or begin with a few and discover more through additional matching requests.

## Boundary

```mermaid
flowchart LR
  Specialist["Specialist"] -->|"Initial and revised criteria"| UI["Expert UI"]
  UI -->|"Definition and execution request"| Expert["Expert Func"]
  Expert -->|"Findings dataset"| UI
  UI -->|"AG Grid table"| Specialist
```

The browser calls Expert Func. It does not call Matcher, IDT, Identity Repository or LanceDB directly. Expert coordinates the work and returns the dataset.

## Confirmed interface responsibilities

- Accept the initial search and later criterion changes.
- Present findings as an AG Grid dataset table.
- Update the table when Expert enriches, narrows or expands the candidate list.
- Keep ordinary table display filtering distinct from revised research criteria that cause backend matching or IDT questions.
- Use ordinary fixture identity IDs; no pairwise-ID selection or security-filtering UI is required.

## Data and state

The UI consumes findings from Expert and keeps a criterion-specific presentation history. Explicit Save persists that history; the Saved research dialog reopens a chosen version without AI calls. The prototype API specification defines the endpoints, statuses, columns, pending/error behavior and list update rules. See [saved research](../saved-research.md) for versioned persistence of definitions, completed steps and findings. Do not present an unanswered criterion as a confirmed positive or negative finding.

The confirmed requirement is an iterative search interface plus AG Grid results, not a prescribed chat-only interface, fixed sequence of pages, or final visual layout.

## Not yet decided

The prototype uses a natural-language criteria field, explicit new-search/expand/narrow actions, selected twin questions, and an AG Grid with an evidence panel. Persistence, export, definition rollback, templates, charts and role management remain outside this slice.

## Verification

Use synthetic fixtures to verify initial criteria submission, display of returned findings, criterion-driven narrowing and expansion, and consistent candidate identity tracking. Test agreed pending/error states, keyboard access and responsive AG Grid presentation. The UI README lists the implemented unit, build and synthetic end-to-end browser checks.

## Conditional Expert workflow (implemented 8 December 2026)

See [Expert definitions and conditional matching](../conditional-matching.md) for the independent Expert agent workspace, additive APIs, required/optional gates, scoring and thresholds, existing Missing Info/Buddy integration, persistence and verification. This supersedes earlier statements that Expert definitions or conditional evaluation are only planned. Legacy Research remains separate and backward compatible. QFF Repository continues to own the embedding index.
