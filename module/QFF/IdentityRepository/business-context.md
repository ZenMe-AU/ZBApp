# Identity Repository — Business Context

Updated 10 December 2026. Identity Repository owns identity source records, the Buddy personal assistant, reviewed updates and knowledge gaps. IDT is a separate representative service. Expert reaches source information through Matcher and IDT, not by reading this repository directly.

## Implemented context

```mermaid
flowchart LR
  User["Identity user"]
  UI["QFFIdentity UI"]
  IDT["IDT representative"]
  Matcher["Matcher"]
  Dashboard["Dashboard agents"]
  Worker["Semantic Derivation"]
  QFF["QFF Repository"]
  LLM["LLM provider"]
  subgraph Repo["Identity Repository"]
    API["Profile, preference, contact and source APIs"]
    Records["Identity-owned JSON<br/>Profile, preferences, contexts,<br/>contacts and observations"]
    Buddy["Buddy backend"]
    Memory["Buddy conversations, memory,<br/>proposals, archive and approvals"]
    Missing["Missing Info and linked questions"]
    Capture["Minute-based source revision reconciliation"]
  end
  User <-->|"Manage, chat, review and approve"| UI
  UI <--> API
  UI <--> Buddy
  UI <--> Missing
  API <--> Records
  Records -->|"Latest owned context"| Buddy
  Buddy <--> Memory
  Buddy <-->|"Generate replies and proposals"| LLM
  Buddy -->|"Explicit statements and approved Organizer changes"| Records
  Missing -->|"Dedicated question conversation"| Buddy
  IDT -->|"Read scoped sources and append events"| API
  Matcher -->|"Read profiles; match active preferences only"| API
  Matcher -->|"Register Expert gaps"| Missing
  Dashboard -->|"Read configured identity"| API
  Dashboard -->|"Submit unanswered questions"| Missing
  Capture --> Records
  Capture -->|"Coalesced revision notifications"| QFF
  Worker -->|"Read index source view"| API
  API -->|"Append twin interactions"| History["Local twin history"]
```

## User outcomes and authority

| Action | Stored outcome |
| --- | --- |
| Edit profile | Identity fields and labelled personal details, with revision checks. |
| Edit preferences/contexts | Interests, wants, values and boundaries with context affinities and stable preference IDs. |
| Maintain contacts | What the current user knows about a contact; never the contact's authoritative profile. |
| Chat with Buddy | Conversation-scoped memory, replies and proposed changes. Buddy runs in this backend, not the browser. |
| Accept a proposal | Reviewed, supported update through the existing approval workflow. |
| Archive a proposal | Retain its content/history outside active review; archiving does not approve it. |
| Review Missing Info | See unanswered questions, discuss them with Buddy and approve supported updates. |

Practical recommendation feedback such as Another suggestion or Not for now stays in its conversation and does not automatically create authoritative preferences. Neither an Expert search nor a twin response silently approves identity changes.

## Consumer-specific data

- **Buddy:** latest owned personal information, preferences/boundaries, contexts, contact notes and conversation/memory context through the existing Buddy mechanism.
- **Matcher:** active preferences with kind and signed context affinities, projected from the existing profile response. Profile attributes and relations are excluded from matching. Private Buddy conversations, contact notes and pending proposals are excluded. Matcher can register knowledge gaps but cannot approve source facts.
- **IDT:** owner preview can include profile and attributed observations. External research receives active interests and goals only. Buddy and IDT are not the same role.
- **Embedding worker:** indexable profile fields/details and active preference text. Private conversations, contacts, relations and external observations are not indexed in this implemented slice.

Questions from conditional Expert searches enter the existing identity-owned Missing Info/Buddy queue. Registration deduplicates questions and does not add a separate AI call per identity. Dashboard ingestion retains its existing Buddy question preparation behavior. User-approved answers can update the owner’s source records and resolve linked questions.

## Refresh and fixture status

Direct JSON edits and API updates are detected by minute-based revision reconciliation when enabled. Identity Repository sends coalesced change batches to QFF Repository; a separate worker processes pending embeddings. This is snapshot reconciliation rather than database-log CDC. Matcher reads current facts independently of index freshness.

There are seven reviewed fixture profiles. Six have clearly labelled synthetic property, baby-product, car and broadband details. These latest scenario preferences are embedded in personal-detail text rather than separately added preference objects. JIO remains sparse as an unknown-data control. Existing preferences, including Daniel's approved golf interest, remain preserved.

Fixture guards and existing identity ownership checks remain. Production login/access-record enforcement and broader external-observation submission through IDT are deferred. These future capabilities are not required to run the current fixture workflow.

See [repository implementation](./readme.md), [Expert matching](../QFFExpert/conditional-matching.md), [IDT context](../IDT/func/business-context.md), [embedding refresh](../SemanticDerivation/README.md), and the [top-level business context](../business-context.md).
