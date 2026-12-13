# QFF System Architecture

Updated 13 December 2026. This diagram shows the implemented Expert / Research / Identity fixture dependencies, including Expert configuration storage. Arrows point from a component to the service or store it calls. Wider canonical-model and production integrations are described separately below.

```mermaid
flowchart TB
  IdentityUI["QFFIdentity UI :5181"]
  ExpertUI["QFF Expert UI :5191<br/>Expert and Research tabs"]
  Console["Browser developer console<br/>Request, timings, reported tokens and failures"]
  Browser["Browser storage<br/>Twin preview history"]

  subgraph IdentityRepo["Identity Repository :7181"]
    API["Profile, preference, contact and source APIs"]
    Buddy["Buddy backend<br/>Context, conversation, proposals and approval"]
    Missing["Missing Info API and Buddy question queue"]
    Capture["Minute-based revision reconciliation"]
  end
  IDT["IDT :7183<br/>Grounded digital-twin queries"]
  Expert["QFF Expert API :7191<br/>Search coordination and persistence"]
  Matcher["Matcher API :7192<br/>Intent, evidence validation, gates and scores"]
  Worker["Semantic Derivation worker"]
  QFFRepo["QFF Repository API :7182<br/>Index jobs, vector search, Expert configurations and research snapshots"]
  IdentityJSON["Identity-owned JSON<br/>Profile, preferences, contacts, observations,<br/>Buddy memory, archive and Missing Info"]
  ExpertJSON["Expert-owned JSON<br/>Research manifests"]
  Lance["Existing QFF LanceDB<br/>expert_configurations, research snapshots,<br/>embedding and canonical tables"]
  Jobs["QFF-owned index job state"]
  LLM["LLM providers"]
  Embedding["Embedding provider"]
  Azurite["Azurite :10000 / :10001 / :10002<br/>Local Functions storage and timer support"]

  IdentityUI --> API
  IdentityUI --> Buddy
  IdentityUI --> Missing
  IdentityUI --> IDT
  IdentityUI --> Browser
  ExpertUI --> Expert
  ExpertUI -->|"Log API diagnostics; no customer panel"| Console
  Expert -->|"Search"| Matcher
  Expert -->|"Ask twin and narrow"| IDT
  Expert --> ExpertJSON
  Expert -->|"Expert configuration CRUD and research results"| QFFRepo
  Matcher -->|"Read profiles; project active preferences only"| API
  Matcher -->|"Rank preference sources by identity"| QFFRepo
  Matcher -->|"One query embedding"| Embedding
  Matcher -->|"One batched intent and identity assessment"| LLM
  Matcher -->|"Register Expert knowledge gaps"| Missing
  IDT -->|"Read scoped twin sources"| API
  IDT --> LLM
  Buddy --> LLM
  Buddy --> IdentityJSON
  API --> IdentityJSON
  Missing --> IdentityJSON
  Capture --> IdentityJSON
  Capture -->|"Deliver coalesced source revisions"| QFFRepo
  Capture --> Azurite
  Worker -->|"Read current index sources"| API
  Worker -->|"Poll jobs, reuse vectors and publish generation"| QFFRepo
  Worker -->|"Embed changed text"| Embedding
  QFFRepo -->|"Reuse openDataset()"| Lance
  QFFRepo --> Jobs
```

## Service boundaries

- **QFFIdentity** manages the selected identity and provides separate Buddy and twin experiences. Buddy runs in Identity Repository; its context includes owned profile, preferences, boundaries, memory and contact information. IDT is the person's representative and uses a separate source view.
- **Expert UI** calls Expert API. Expert calls Matcher, IDT and QFF Repository, and owns research-manifest JSON. It does not call an LLM directly, read Identity Repository directly, or open identity files or LanceDB.
- **Matcher** reads every fixture through the profile API and projects only active preferences/context affinities for matching. Attributes and relations are excluded. It embeds the query, obtains semantic ordering, and makes one batched AI assessment. It validates evidence and calculates conditional scores in code. It can register questions through Identity Repository, but cannot approve or overwrite identity facts.
- **IDT** reads identity information, preferences and attributed external observations from Identity Repository. It does not depend on QFF Repository. Its own AI/validation calls are separate from Matcher's one-call budget.
- **QFF Repository** alone owns access to the derived LanceDB index, Expert configurations and saved research snapshots. **Semantic Derivation** accesses repositories through APIs, not files or LanceDB directly.
- **Revision reconciliation** runs every minute when enabled. The worker separately polls every minute, so derived updates may take roughly two minutes plus processing/retries. Matcher reads live facts even if the index is stale. This is not database-log CDC.

## Current interface behavior

Expert has a saved-expert picker, Reset and Save Expert. Its question occupies a full resizable row; the compact control bar includes Min. match and Search. Saving retains name, question and minimum score in QFF Repository’s existing LanceDB, without a Type field. Legacy type metadata remains readable.

Min. match defaults to 80%, accepts 0–100% whole numbers and is restored from the selected Expert. Expert forwards `match_threshold`; explicit settings override percentage wording. Existing JSON configurations are imported with an 80% default. See [Expert storage](./QFFExpert/expert-storage.md). Progress is shown only while a request runs; the match count replaces it afterwards; technical diagnostics remain in the browser developer console.

The normal table shows confirmed matches; unknowns, non-matches and processing failures remain in the API response and developer-console diagnostics. Expert sorts by numeric score descending (100 → 80 → 60). New searches and re-entering Expert restore that default. Research retains search/expand/narrow/Ask twin, its trail and saved snapshots. Scores and gates belong to conditional Expert search; categorical Research discovery does not acquire a percentage merely because it shares the table.

## Expert storage and inspection

Expert UI → Expert API → QFF Repository API → `openDataset()` → `expert_configurations` is the configuration save/load path. No separate database is used. The table stores separate physical columns for ID, revision, deletion state, version, name, question (`definition`), minimum match percentage and timestamps. Legacy `expert_type` is retained for compatibility. Existing `payload_json` configurations migrate into columns; Research snapshots retain their separate JSON payload storage. Existing JSON configurations are imported once per Expert process without overwriting DB records; retained JSON files are backups.

The default dataset is `module/QFF/QFFRepository/.data/`; `QFF_DATASET_PATH` can override it. Active configurations can be inspected at `http://127.0.0.1:7182/api/v1/expert/configurations`. See [viewing the table](./QFFExpert/expert-storage.md#viewing-the-table) for UI, API and terminal options. Research snapshots are a separate, lazily created table; research manifests remain Expert-owned JSON.

## Search implementation map

| Step | Implemented location | Contract and responsibility |
| --- | --- | --- |
| Submit question and minimum | `QFFExpert/ui/src/main.ts`, `experts.ts` | UI calls `POST /api/v1/experts/search` with criteria and `match_threshold`. The UI does not interpret intent or calculate scores. |
| Coordinate request | `QFFExpert/func/src/index.ts`, `research.ts` | Expert sets `evaluation_mode: conditions` and enables Missing Info registration, then calls Matcher `POST /api/v1/matches`. Research discovery uses `/api/v1/research/search` and categorical matching instead. |
| Load current evidence | `QFFMatcher/func/src/identity-source.ts` | Identity Repository `GET /api/v1/profiles` and `GET /api/v1/profiles/{id}` supply current profiles; Matcher projects active preferences only. Display names remain metadata; attributes and relations are excluded. Each source retains its owning identity ID. |
| Order relevant sources | `QFFMatcher/func/src/retrieval.ts` | One query embedding; QFF Repository `POST /api/v1/index/search` orders identities and sources. Matcher requests `source_type: preference`. All fixtures and their fresh active preferences remain in the assessment. Similarity is not a match score. |
| Interpret and assess | `QFFMatcher/func/src/matching.ts`, `conditions.ts`, `provider.ts` | Shared audience instructions separate the specialist from prospective customers. One model call extracts required/optional conditions and audience alternatives, and assesses evidence. An exact-criteria plan cache reuses interpretation, never personal facts or assessments. |
| Validate and score | `QFFMatcher/func/src/conditions.ts` | Code checks identity ownership, preference source kind, exact quotes and complete conditions; applies AND/OR and declared shared requirements; computes score and coverage; applies the selected minimum. Unknown required gates cannot yield confirmed matches. |
| Register gaps | `QFFMatcher/func/src/missing-info.ts` | `POST /api/v1/profiles/{id}/missing-info/expert` records applicable unanswered conditions through Identity Repository. Other audience branches do not generate irrelevant questions. No identity fact is inferred or approved by this write. |
| Present results and diagnose | Expert `research.ts` → UI `main.ts` | API retains all categories and metrics. The customer table displays valid matches and readable criteria/evidence. Request IDs, timings, reported matching tokens and sanitized errors go to the developer console. |
| Save Expert configuration | Expert `agents.ts` → Repository `expert-configurations.ts` | Expert CRUD calls `/api/v1/expert/configurations` and `/{id}`. Repository reuses `openDataset()` and the existing `expert_configurations` LanceDB table. Saving does not run AI. |

For student-accommodation searches, purchase/investment intent can be a preference condition. Student/parent status, residence and available deposit are excluded under the 13 December preference-only policy. An intention to buy in Brisbane CBD differs from living there. The original ambiguous sentence is not guaranteed to yield the intended shared scope; explicitly naming the common requirement remains necessary.

## Current runtime limits

Expert and Matcher each allow one search operation at a time in their local process. Concurrent requests, including test searches sharing the same server, can receive HTTP 409. UI progress is a labelled time estimate, not a completed-candidate count. Execution timings and provider-reported matching `prompt_tokens`, `completion_tokens` and `total_tokens` flow through Matcher → Expert API → browser console for Expert and Research searches. Missing usage is omitted, not estimated as zero. These token counts cover the matching call only, not query embeddings, IDT follow-ups or Buddy. Console placement is not a production authorization boundary.

Previous findings can remain visible while editing criteria and after a failed request; they are the preceding search result, not a fresh evaluation. Research retains the existing per-step history and narrowing semantics. This diagnostics/documentation update does not redesign those state transitions.

## Data meaning and status

The score measures matched known preference conditions, not probability or vector similarity. Attributes never enter matching. No supported requested preference means 0%; a search with no eligible preference conditions returns an empty plan and preference-search guidance. Unknown optional conditions are excluded from its denominator; coverage is shown separately. Mandatory failures and unknown required gates prevent a confirmed match. OR alternatives are evaluated according to the validated required expression, with declared shared requirements applied to every branch. The score and coverage describe the applicable branch and optional conditions; other alternatives are collapsed in details. Ambiguous prose still needs explicit clarification; see [conditional matching](./QFFExpert/conditional-matching.md).

Missing Info → Buddy conversation → user approval → source update is the learning path. Search results, external observations and conversation statements do not automatically replace authoritative preferences. Contact records describe what the owning identity knows about someone else. Missing Info/Buddy can learn attributes too; that does not make attributes eligible for matching. IDT can answer factual questions, but Research membership classifications require preference evidence.

Fixture guards remain. Production authentication, pairwise identifiers, canonical ontology matching, broader external-observation submission and binding transactions are deferred. QFFMatcher's standalone UI is a starter; the implemented matching interaction is through Expert. QFFViz, QFFModeler and QFFLineage remain separate contexts, not dependencies of the current Expert search.

## Documentation

- [Business context](./business-context.md)
- [Expert](./QFFExpert/business-context.md), [conditional matching](./QFFExpert/conditional-matching.md), [saved research](./QFFExpert/saved-research.md), [fixture verification](./QFFExpert/fixture-testing.md)
- [Matcher](./QFFMatcher/business-context.md), [Identity Repository](./IdentityRepository/business-context.md), [IDT](./IDT/func/README.md)
- [QFF Repository](./QFFRepository/business-context.md), [Semantic Derivation](./SemanticDerivation/README.md)
- [QFFViz](./QFFViz/readme.md), [QFFModeler](./QFFModeler/readme.md), [QFFLineage](./QFFLineage/README.md)
- [Canonical ontology implementation plan](./plan-canonical-ontology.md)
