# QFF Expert Func — Design Architecture

Status: fixture coordinator and manual saved research implemented. See [the API specification](./api-specification.md) for the selected prototype contracts and limits. Follow the [agreed fixture workflow](../design-architecture.md).

## Responsibility

Expert coordinates research. It receives the specialist's search, packages a matching request, obtains matching IDs and a short summary from Matcher, and queries the relevant IDTs for additional information as needed. It assembles findings for the UI's AG Grid table and updates that dataset when criteria change.

## Dependencies

```mermaid
flowchart LR
  UI["Expert UI"] --> Expert["Expert Func"]
  Expert --> Matcher["Matcher service"]
  Expert --> IDT["IDT"]
  Expert --> JSON["Research manifest JSON"]
  Expert --> QFF["QFF Repository"]
  Matcher --> LLM["LLM provider"]
  IDT --> LLM
```

Expert does not read Identity Repository or identity JSON directly. QFF Repository remains the only runtime access point for LanceDB. Expert has no direct LLM call. Matcher and IDT own their respective model interactions. Conditional searches forward the validated minimum match setting and register knowledge gaps through Matcher; they never approve source identity changes.

## Iterative execution

1. Package specialist criteria into a request for Matcher, which compares all repository fixture identities.
2. Receive matching identity IDs and a short summary.
3. Use the IDs, criteria and matching context to ask corresponding IDTs for more information where needed.
4. Assemble and return the findings dataset.
5. On revised criteria, obtain further IDT information to enrich/narrow the current list, or request new matches to expand it, querying additional IDTs as needed.

Matching summaries guide research; they are not authoritative identity facts. Preserve the distinction between Matcher explanations, IDT-supported findings and unknown information in the eventual dataset contract.

## Storage and contracts

Expert configuration CRUD goes through QFF Repository into its existing LanceDB dataset; see [Expert storage](../expert-storage.md). Expert retains the separate Research definition JSON manifests. Completed request steps and findings are saved in immutable snapshots behind QFF Repository. See [the storage contract](../saved-research.md) for paths, revisions, retry and failure handling. No source identity data is written.

Fixture requests use ordinary identity IDs without security filtering, owner-approval checks or pairwise-ID mapping. This does not turn research into a write operation on identity source records.

## Prototype decisions and remaining work

The API specification records the first prototype's direct criteria forwarding, explicit specialist action selection, repeated-candidate handling, IDT research payload, dataset, response identifiers and failure behavior. Durable background execution and cancellation remain open; manual result persistence is implemented. No queue, workflow engine or calibrated score is introduced.

## Verification

Use synthetic repositories and stubbed Matcher/IDT responses to verify orchestration and narrowing/expansion. Then verify the integrated UI-to-service-to-repository path. Tests must distinguish missing information from negative findings and ensure research does not mutate identity or Buddy data.

## Conditional Expert workflow (implemented 8 December 2026)

See [Expert definitions and conditional matching](../conditional-matching.md) for the independent Expert agent workspace, additive APIs, required/optional gates, scoring and thresholds, existing Missing Info/Buddy integration, persistence and verification. This supersedes earlier statements that Expert definitions or conditional evaluation are only planned. Legacy Research remains separate and backward compatible. QFF Repository continues to own the embedding index.
