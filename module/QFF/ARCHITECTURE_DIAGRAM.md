# QFF System Architecture

The whole QFF solution is in fixture mode. This diagram shows overall component dependencies, including planned components and integrations such as IDT, QFF Expert, Matcher service, and semantic derivation; it is not a statement that they are implemented.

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
  IdentityRepo --> IdentityJSON
  IdentityRepo --> LLM
  QFFRepo --> LanceDB
```

## Boundaries

- Identity Repository owns identity source data and Buddy interactions. IDT uses it for the individual twin and external input; IDT does not depend on QFF Repository.
- QFF Expert obtains specialist-scoped pairwise IDs from Matcher and queries IDT. It does not access Identity Repository directly.
- QFF Repository is the runtime access boundary for LanceDB, including planned Expert analytical results. QFF Expert owns its agent definitions.
- QFFLineage reads lineage event files; it does not imply that planned flows have executed.

## Component documentation

- [Identity Repository](./IdentityRepository/readme.md) and [QFFIdentity](./QFFIdentity/readme.md)
- [IDT](./IDT/func/README.md) and [QFF Expert](./QFFExpert/README.md)
- [QFFMatcher](./QFFMatcher/readme.md) and [QFF Repository](./QFFRepository/readme.md)
- [QFFViz](./QFFViz/readme.md), [QFFModeler](./QFFModeler/readme.md), and [QFFLineage](./QFFLineage/README.md)
- [Canonical ontology implementation plan](./plan-canonical-ontology.md) for Matcher and semantic derivation

See the [QFF business context](./business-context.md) for users, outcomes, and business information flows.
