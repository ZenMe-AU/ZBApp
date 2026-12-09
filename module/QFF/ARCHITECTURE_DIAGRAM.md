# QFF System Architecture

The whole QFF solution is in fixture mode. This diagram shows overall component dependencies, including the implemented fixture IDT preview, AI-backed Matcher API and QFF Expert research and versioned snapshot storage, plus planned canonical matching, broader IDT integrations and canonical semantic derivation; minute-batched profile/preference embedding refresh and Matcher vector ranking with one batched AI assessment are implemented. Planned dependency arrows do not imply those integrations are implemented.

Arrows point from a component to the dependency it calls or accesses. Detailed protocols, storage schemas, workflows, and implementation status belong in the component documentation linked below.

```mermaid
flowchart TB
  subgraph UI["User interfaces"]
    IdentityUI["QFFIdentity"]
    MatcherUI["QFFMatcher"]
    ExpertUI["QFF Expert UI"]
    Viz["QFFViz"]
    Modeler["QFFModeler"]
    Lineage["QFFLineage"]
  end

  subgraph Services["Services"]
    IdentityRepo["Identity Repository"]
    QFFRepo["QFF Repository"]
    Matcher["Matcher service"]
    Derivation["Semantic derivation service"]
    IDT["Identity Digital Twin"]
    Expert["QFF Expert Func"]
  end

  subgraph Storage["Data stores"]
    IdentityJSON["Identity JSON store"]
    AgentJSON["Agent JSON Store"]
    LanceDB["LanceDB"]
    Events["Lineage event files"]
  end

  LLM["LLM provider"]

  IdentityUI --> IdentityRepo
  IdentityUI --> IDT
  MatcherUI --> Matcher
  ExpertUI --> Expert
  Viz --> IdentityRepo
  Viz --> QFFRepo
  Modeler --> IdentityRepo
  Modeler --> QFFRepo
  Modeler --> Derivation
  Lineage --> Events

  Matcher --> IdentityRepo
  Matcher --> QFFRepo
  Derivation --> IdentityRepo
  Derivation --> QFFRepo
  Expert --> Matcher
  Expert --> IDT
  Expert --> QFFRepo
  Expert --> AgentJSON
  Expert --> LLM
  IDT --> IdentityRepo
  IDT --> LLM
  IdentityRepo -->|"Batched index changes"| QFFRepo
  IdentityRepo --> IdentityJSON
  IdentityRepo --> LLM
  QFFRepo --> LanceDB
```

## Boundaries

- Identity Repository owns identity source data and Buddy interactions. IDT uses it for the individual twin and external input; IDT does not depend on QFF Repository.
- QFF Expert packages specialist search criteria for Matcher. Matcher compares against all fixture identities and returns matching ordinary identity IDs and a short summary. Expert queries the corresponding IDTs as needed and supplies an AG Grid findings dataset to Expert UI. Revised criteria can narrow or expand the list. No security filtering or pairwise IDs are required for this fixture workflow. Expert does not access Identity Repository directly.
- QFF Repository is the runtime access boundary for LanceDB, including saved Expert analytical results. QFF Expert owns its agent definitions.
- QFFLineage reads lineage event files; it does not imply that planned flows have executed.

## Expert research design

The [agreed iterative search architecture](./QFFExpert/design-architecture.md) records the workflow, Definition/Execution/result distinctions, implementation status and unresolved contracts. It supersedes earlier Expert pairwise/authorization prerequisites for fixture mode. Service dependency arrows above do not imply those integrations already exist.

## Component documentation

- [Identity Repository](./IdentityRepository/readme.md) and [QFFIdentity](./QFFIdentity/readme.md)
- [IDT](./IDT/func/README.md) and [QFF Expert](./QFFExpert/README.md)
- [QFFMatcher](./QFFMatcher/readme.md) and [QFF Repository](./QFFRepository/readme.md)
- [QFFViz](./QFFViz/readme.md), [QFFModeler](./QFFModeler/readme.md), and [QFFLineage](./QFFLineage/README.md)
- [Semantic Derivation and batched embedding refresh](./SemanticDerivation/README.md)
- [Canonical ontology implementation plan](./plan-canonical-ontology.md) for Matcher and semantic derivation

See the [QFF business context](./business-context.md) for users, outcomes, and business information flows.
