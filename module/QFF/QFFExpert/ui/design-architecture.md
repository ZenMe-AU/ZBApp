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
- Show only confirmed matches in the ordinary table; retain all findings in saved research and log technical diagnostics to the browser developer console. Presentation filtering does not change the backend candidate set or matching criteria.
- Use ordinary fixture identity IDs; no pairwise-ID selection or security-filtering UI is required.

## Data and state

The UI consumes findings from Expert and keeps a criterion-specific presentation history. Explicit Save persists that history; the Saved research dialog reopens a chosen version without AI calls. The prototype API specification defines the endpoints, statuses, columns, pending/error behavior and list update rules. See [saved research](../saved-research.md) for versioned persistence of definitions, completed steps and findings. Do not present an unanswered criterion as a confirmed positive or negative finding.

The confirmed requirement is an iterative search interface plus AG Grid results, not a prescribed chat-only interface, fixed sequence of pages, or final visual layout.

## Current controls and deferred capabilities

Expert uses a full-width, auto-growing and vertically resizable question, followed by a compact control bar: saved expert, Reset, Save Expert, progress or match count, Min. match and Search. Controls wrap on mobile. The default 80% minimum is saved with each Expert in the existing QFF Repository LanceDB dataset and restored on selection. Save Expert shows the name and matching criteria. It also saves the minimum score selected in the search bar. Search and Ask twin use the visible criteria. The save dialog also supports confirmed deletion. See [Expert storage](../expert-storage.md). Expert defaults to descending numeric scores; missing scores appear last.

Progress appears only during requests, beside Save Expert on desktop. Completion replaces it with the confirmed match count. There is no user-facing diagnostics button or panel. Developer console groups prefixed `[QFF Expert]` contain request IDs, actual metrics, available token usage, candidate counts/statuses, the interpretation and processing errors; full profiles and evidence payloads are not logged. A failed follow-up keeps the earlier confirmed match. Request failures display a generic retry message while preserving previous results. Incomplete searches are not presented as completed searches with zero matches. Required/optional and matched/unmatched/unknown assessments remain available by clicking a matched profile. Console relocation is not an authorization boundary; fixture APIs and saved snapshots retain their existing contracts.

Diagnostics use the current local fixture access boundary. Collapsing a panel is not authorization; production role permissions are not implemented by this UI change.

Research retains explicit search/expand/narrow actions, selected twin questions, a trail and versioned saving/reopening. Export was excluded by user clarification. Definition rollback, templates, charts and production role management remain outside this slice.

Ask twin uses the visual structure of QFF Identity's digital-twin chat within the existing inspector: a recipient header, scrolling question/answer turns, optional evidence and unknowns, and a bottom composer. Pending dots and explicit per-twin retries replace the old question form/result report and drawer percentage. History is rendered from existing `ask` steps and filtered to the selected identities; saved Research restores those steps. No new chat persistence or backend endpoint is introduced. The existing IDT research request remains a criteria/question assessment without prior conversational history; the owner's private Twin chat implementation and Buddy memory remain separate.

## Verification

Use synthetic fixtures to verify initial criteria submission, display of returned findings, criterion-driven narrowing and expansion, and consistent candidate identity tracking. Test agreed pending/error states, keyboard access and responsive AG Grid presentation. The UI README lists the implemented unit, build and synthetic end-to-end browser checks.

## Conditional Expert workflow (implemented 8 December 2026)

See [Expert definitions and conditional matching](../conditional-matching.md) for the independent Expert agent workspace, additive APIs, required/optional gates, scoring and thresholds, existing Missing Info/Buddy integration, persistence and verification. This supersedes earlier statements that Expert definitions or conditional evaluation are only planned. Legacy Research remains separate and backward compatible. QFF Repository continues to own the embedding index.

Customer presentation keeps the existing service contracts: visible search labels, name/match/reason columns, a results area that keeps its available viewport height regardless of result count, with bounded scrolling, and a two-column criteria detail. Required/preferred labels and matched/unmatched/unknown states remain explicit. Evidence and interpretation are collapsed until requested; coverage remains visible beside the score. Internal identity IDs, source IDs and revisions are not rendered. Ask twin has one entry point in the profile tabs instead of a duplicate footer button.
