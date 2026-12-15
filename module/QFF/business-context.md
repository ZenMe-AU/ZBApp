# QFF — Business Context

Updated 13 December 2026 to reflect the implemented local fixture workflow and Expert configuration persistence.

## Purpose and scope

QFF helps people maintain their identity and preferences, learn with Buddy, and explore how their digital twin represents them. Specialists use QFF Expert to find compatible identities and investigate their needs using recorded evidence.

This page describes the working fixture flow. All fixture identities are available to Matcher, using their existing IDs. Production login, permissions and pairwise IDs are deferred; this is not a claim of production privacy enforcement. Canonical ontology matching and broader external-observation submission remain separate planned capabilities.

## Business context diagram

Arrows identify requests or information exchanged. Buddy belongs inside Identity Repository. Digital Twin is a separate representative, accessed through IDT.

```mermaid
flowchart LR
  Owner["Identity user"]
  Specialist["Domain specialist"]
  IdentityUI["QFFIdentity UI"]
  ExpertUI["QFF Expert UI<br/>Expert and Research"]
  Expert["QFF Expert service"]
  Matcher["QFFMatcher"]
  IDT["IDT<br/>Digital Twin representative"]
  subgraph Identity["Identity Repository"]
    API["Identity API and owned records<br/>Profile, preferences, contexts, contacts and observations"]
    Buddy["Buddy<br/>Personal assistant and conversation memory"]
    Missing["Missing Info and linked Buddy questions"]
  end
  QFFRepo["QFF Repository<br/>Expert configurations, derived index and research results"]
  Lance["Existing QFF LanceDB<br/>expert_configurations, embeddings and research snapshots"]
  Manifests["Expert-owned JSON<br/>Research manifests"]
  Worker["Semantic Derivation<br/>Refresh changed embeddings"]

  Owner -->|"Maintain information; review and approve changes"| IdentityUI
  IdentityUI -->|"Profile, Attributes, Preferences, Goals and contacts"| API
  IdentityUI <-->|"Conversation and reviewed proposals"| Buddy
  API -->|"Latest owned context"| Buddy
  Buddy -->|"Validated direct statements and approved proposals"| API
  IdentityUI <-->|"Review gaps and discuss with Buddy"| Missing
  Missing <-->|"Open questions and supported answers"| Buddy
  IdentityUI <-->|"View my digital twin"| IDT
  API -->|"Owner preview · profile, preferences and observations"| IDT
  API -->|"External research · likes, dislikes and goals"| IDT

  IDT -->|"Append interaction history, questions and pending suggestions"| API
  IdentityUI -->|"Settings gear · shared prompts, Buddy and Twin · own prompt only"| Prompts["Shared prompt files"]
  Prompts --> Buddy
  Prompts -->|"Owner preview"| IDT
  Buddy -->|"Manual Profile Organizer review"| IdentityUI
  Specialist <-->|"Define, run and inspect research"| ExpertUI
  ExpertUI <-->|"Expert configuration, minimum match and findings"| Expert
  Expert <-->|"Criteria, evidence and excluded attributes"| Matcher
  API -->|"Active likes, dislikes and goals"| Matcher
  QFFRepo -->|"Semantic relevance ranking"| Matcher
  Matcher -->|"Unanswered Expert conditions"| Missing
  Expert <-->|"Ask twins; narrow or enrich findings"| IDT
  Expert <-->|"Create, load, update and delete Experts; save and reopen research snapshots"| QFFRepo
  QFFRepo <-->|"Read and persist records"| Lance
  Expert <-->|"Versioned research manifests"| Manifests

  API -->|"Minute-batched source changes"| QFFRepo
  QFFRepo -->|"Pending refresh jobs"| Worker
  API -->|"Current indexable sources"| Worker
  Worker -->|"Updated embeddings"| QFFRepo
```

## User workflows

| Workspace | User action | Result |
| --- | --- | --- |
| QFFIdentity | Maintain profile, preferences, contexts and owned contacts | Current information remains in Identity Repository. |
| QFFIdentity / Buddy | Discuss gaps and review suggested changes | Approval writes supported profile/preference/contact changes; archiving preserves proposals without approving them. |
| View my digital twin | Explore a scenario through IDT | A representative answers from known identity information, preferences and attributed observations. It is separate from Buddy. |
| Expert | Enter criteria or load an Expert; set **Min. match**; Search | The normal table shows confirmed matches sorted by score descending. Unknowns, non-matches and failures remain in the API response and developer console; there is no customer diagnostics panel. |
| Expert | Save Expert | Save name, matching criteria and minimum score in the existing QFF Repository LanceDB. Type is not required or displayed. |
| Research | Search, Find more people, Narrow current candidates, Ask twins | Build and refine an exploratory dataset with a visible research trail. |
| Research | Save and reopen | Persist named, versioned research steps and findings. Export is not part of the agreed scope. |

Expert starts with an 80% minimum. The user can choose 0–100%; Save Expert persists it with that Expert and selection restores it. The explicit setting takes precedence over percentage wording in the criteria. Configurations use separate columns in QFF Repository’s `expert_configurations` table, rather than a single JSON payload. Changing the minimum clears findings; Search performs a new evaluation. The question occupies a full-width resizable row. Progress appears beside Save Expert while searching, then gives way to the match count. Technical diagnostics, including reported matching token usage, are logged in the browser console.

## What a match means

AI extracts preference conditions only and evaluates each against current active preferences. Personal attributes (residence, student/parent status, occupation, possessions and financial means) are excluded even when explicitly requested. “Likes studying” can match a preference; “is a student” cannot. Friendship discovery requires confirmed interest in making friends; unknown willingness gives 0% when no requested preference is supported. Code validates source ownership and exact citations, applies declared shared requirements across audience alternatives, evaluates required AND/OR conditions and calculates the score. Requester occupation and offered services are separated from candidate requirements in the existing Matcher prompt; this is not a separate AI service. Explicit clarification remains necessary when a location or other condition could apply to only one audience. The default weight is 1 for each applicable condition.

**Match score = matched known-condition weight / total known-condition weight × 100.**

Unknown conditions are excluded from that denominator. Evidence coverage separately reports how much of the applicable condition set is known. A high score with low coverage does not mean every condition is confirmed. The score is not purchase probability or embedding similarity.

- A failed mandatory requirement prevents a match, regardless of score.
- An unknown required gate, or no known conditions, yields Missing info.
- A satisfied required gate and a positive score at or above the chosen minimum yields Match. Zero supported preferences never yields a confirmed match, even with a 0% minimum.
- Invalid or unverifiable model responses remain failed checks, not non-matches.

A fresh Expert search uses one batched Matcher AI assessment and one query embedding. A threshold-only change can reuse the last verified assessment after checking current sources, skipping both calls. Ask twin and Research narrowing use separate IDT calls; Buddy also has its own calls. Expert itself does not directly call an LLM. Current vector search orders all fixture candidates and their sources; it does not prune the list to a top-k subset.

## Data and learning boundaries

Identity Repository supplies Matcher and external IDT research with active interests (likes and dislikes) and explicit goals, including signed context affinities. Names are display metadata. Neither model receives personal attributes, observations, values, boundaries, wishes, outstanding questions or Buddy history from the profile. Owner preview and Buddy retain their separate access. A free-text goal or context can indirectly reveal a fact. Source filtering cannot prevent all such inferences.

Expert conditional searches can register unanswered conditions in the existing identity-owned Missing Info/Buddy queue. Registration does not make an additional per-person AI call. The user can discuss a question with Buddy and approve a supported update. Missing Info/Buddy may still learn attributes, preferences or other information; learning a fact does not authorize matching on it. The next search reads the latest approved preferences; the embedding index catches up through periodic reconciliation.

QFF Repository owns Expert configurations, the derived vector index and saved research snapshots in its existing LanceDB dataset. Expert owns research-manifest JSON. Legacy Expert configuration JSON is imported without changing the original backup files; subsequent configuration edits use LanceDB. See [Expert storage and viewing saved records](./QFFExpert/expert-storage.md#viewing-the-table).

Semantic Derivation reads current sources through APIs and embeds changed text. Identity/source IDs and revisions keep records separate. This is minute-based snapshot reconciliation, not database-log CDC; worker polling adds another interval and generation time.

The [19 synthetic profiles](./Identities/README.md) include six reviewed commercial profiles and a sparse JIO control. Available funds are attributes. Spending limits attached to purchase goals can contribute to matching.

## Wider ecosystem and planned work

QFFViz, QFFModeler and QFFLineage remain separate workspaces for analysis, canonical-model stewardship and lineage. Their broader correction/override, canonical derivation and match-transaction flows are not implied to be implemented by the Expert fixture diagram above. External observation submission through IDT, production access policies and binding transactions are not introduced here.

## Related documentation

- [System architecture and runtime boundaries](./ARCHITECTURE_DIAGRAM.md)
- [Expert business context](./QFFExpert/business-context.md) and [conditional matching](./QFFExpert/conditional-matching.md)
- [Matcher business context](./QFFMatcher/business-context.md)
- [Identity Repository business context](./IdentityRepository/business-context.md) and [IDT business context](./IDT/func/business-context.md)
- [QFF Repository business context](./QFFRepository/business-context.md) and [embedding refresh](./SemanticDerivation/README.md)
- [QFFViz](./QFFViz/readme.md), [QFFModeler](./QFFModeler/readme.md), [QFFLineage](./QFFLineage/README.md)
