# QFF Repository - Business Context

## Bounded Context

QFF Repository owns the active concept catalogue and QFF-derived information. It gives analysts a shared view of concepts and derived results without changing customers' identity information, which remains in Identity Repository.

The local developer can inspect the catalogue and the specialist can save and reopen Expert research results. Analyst, modelling, matching and derivation interactions below remain planned; see the [README](./readme.md) for implementation status.

## System Diagram

```mermaid
flowchart LR
  Developer("👤<br/>Local developer")
  Analyst("👤<br/>Analyst")
  Modeler("👤<br/>Canonical modeler")
  Requester("👤<br/>Match requester")
  Viz["QFFViz"]
  ModelerUI["QFFModeler"]
  MatcherUI["QFFMatcher"]
  Matcher["Matcher service"]
  Expert["QFF Expert"]
  ExpertUI["QFF Expert UI"]
  Specialist("👤<br/>Domain specialist")
  Derivation["Semantic derivation service"]
  QFF["QFF Repository"]

  QFF -->|Catalogue and derived data availability| Developer
  Analyst -->|Analyze derived information| Viz
  Modeler -->|Catalogue review| ModelerUI
  Requester -->|Discover compatible connections| MatcherUI
  MatcherUI -->|Match request| Matcher
  Matcher -->|Matching result| MatcherUI
  QFF -->|Catalogue and derived information| Viz
  Viz -->|Analyst override| QFF
  QFF -->|Catalogue and mappings| ModelerUI
  ModelerUI -->|Concept and mapping decisions| QFF
  QFF -->|Catalogue| Derivation
  Derivation -->|Derived mappings and run records| QFF
  QFF -->|Derived matching information| Matcher
  Matcher -->|Match transaction| QFF
  Specialist -->|Research criteria| ExpertUI
  ExpertUI -->|Definition and execution request| Expert
  Expert -->|Findings dataset| ExpertUI
  ExpertUI -->|Research dataset| Specialist
  Expert -->|Analytical result| QFF
  QFF -->|Analytical result| Expert
```

## User Interactions

| User type | System component | Business outcome |
| --- | --- | --- |
| Local developer | QFF Repository | **Inspect the catalogue.** View the active catalogue and whether derived data is available. |
| Analyst | QFFViz | **Analyze derived information.** Explore QFF results and record approved overrides without changing customers' source preferences. |
| Canonical modeler | QFFModeler | **Curate the catalogue.** Review concepts and mappings for a consistent shared model. |
| Match requester | QFFMatcher | **Discover compatible connections.** Receive a permitted matching result without exposing another person's private information. |
| Domain specialist | QFF Expert UI | **Refine research.** Review a findings dataset that can narrow or expand as search criteria change. |

## System/Domain Interactions

| Source system | Target system | Information asset |
| --- | --- | --- |
| QFF Repository | Local developer | Concept catalogue |
| QFF Repository | Local developer | Derived data availability |
| QFF Repository | QFFViz | Concept catalogue |
| QFF Repository | QFFViz | Derived information |
| QFFViz | QFF Repository | Analyst override |
| QFF Repository | QFFModeler | Concept catalogue |
| QFF Repository | QFFModeler | Mapping |
| QFFModeler | QFF Repository | Concept decision |
| QFFModeler | QFF Repository | Mapping decision |
| QFF Repository | Semantic derivation service | Concept catalogue |
| Semantic derivation service | QFF Repository | Derived mapping |
| Semantic derivation service | QFF Repository | Derivation run |
| QFF Repository | Matcher service | Derived matching information |
| Matcher service | QFF Repository | Match transaction |
| QFF Expert | QFF Repository | Analytical result |
| QFF Repository | QFF Expert | Analytical result |

## Related Contexts

| Context | Relationship |
| --- | --- |
| Identity Repository | Owns customers' source identity information and preferences; QFF-derived information does not replace them. |
| QFFViz | Planned analyst interface for exploring QFF information and recording approved overrides. |
| QFFModeler | Planned interface for curating concepts and reviewing mappings. |
| Semantic derivation service | Planned producer of derived information using source preferences and the catalogue. |
| Matcher service | Planned consumer of derived matching information and producer of match transactions. |

The [Expert research integration design](./design-architecture.md) keeps analytical result storage behind this API. Versioned Expert snapshot storage and retrieval are implemented; see [the storage contract](../QFFExpert/saved-research.md).
