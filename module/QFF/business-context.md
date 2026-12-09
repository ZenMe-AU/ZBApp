# QFF - Business Context

## Bounded Context

Quest Friend Finder (QFF) helps people describe themselves and their preferences, discover compatible connections, and decide how to interact. It also supports analytical research and stewardship of the information used for matching, while keeping identity-owned information separate from derived information.

This is the combined ecosystem view. The fixture IDT preview and Expert research/Matcher integration with saved research are implemented; broader external-input flows remain planned. Fixture-mode identities are simulated. The [agreed Expert workflow](./QFFExpert/design-architecture.md) searches all fixture identities without security filtering or pairwise IDs. See the [system architecture](./ARCHITECTURE_DIAGRAM.md) and component documentation for implementation status.

## System Diagram

```mermaid
flowchart LR
  Person("👤<br/>Identity user")
  External("👤<br/>External party")
  Analyst("👤<br/>Data analyst")
  Modeler("👤<br/>Canonical modeler")
  Specialist("👤<br/>Domain specialist")
  Operator("👤<br/>Lineage viewer")
  LLM["LLM provider"]
  LineageRecords["Lineage records"]

  subgraph Identity["Identity and interaction"]
    IdentityUI["QFFIdentity"]
    IdentityRepo["Identity Repository"]
    IDT["IDT Public API"]
  end

  subgraph Matching["Matching and derived information"]
    Matcher["QFFMatcher"]
    QFFRepo["QFF Repository"]
    Derivation["Semantic derivation"]
  end

  subgraph Analysis["Research and stewardship"]
    ExpertUI["QFF Expert UI"]
    Expert["QFF Expert"]
    Viz["QFFViz"]
    ModelerUI["QFFModeler"]
    Lineage["QFFLineage"]
  end

  Person -->|Manage identity and preferences| IdentityUI
  Person -->|View own digital twin| IdentityUI
  IdentityUI -->|Twin view and insights| Person
  Person -->|Discover connections| Matcher
  External -->|Direct identity interaction| IDT
  External -->|Conduct analytics| ExpertUI
  Analyst -->|Analyze information| Viz
  Modeler -->|Curate concepts| ModelerUI
  Specialist -->|Collect research insights| ExpertUI
  Operator -->|Explore lineage| Lineage

  IdentityUI -->|Identity and preferences| IdentityRepo
  IdentityUI -->|Own twin query| IDT
  IDT -->|Twin view and insights| IdentityUI
  IdentityRepo -->|Identity and observations| IDT
  IDT -->|External observation| IdentityRepo
  IdentityRepo -->|Identity and preferences| Matcher
  QFFRepo -->|Derived matching information| Matcher
  ExpertUI -->|Search definition, execution request and revised criteria| Expert
  Expert -->|Dataset| ExpertUI
  ExpertUI -->|Dataset| External
  Expert -->|Matching request| Matcher
  Matcher -->|Matching identity IDs and short summary| Expert
  Expert -->|Identity question and matching context| IDT
  IDT -->|Finding and information gap| Expert
  ExpertUI -->|Dataset| Specialist
  Expert -->|Analytical result| QFFRepo
  IdentityRepo -->|Identity information| Viz
  Viz -->|Identity corrections| IdentityRepo
  QFFRepo -->|Derived information| Viz
  Viz -->|Analyst override| QFFRepo
  IdentityRepo -->|Preferences| Derivation
  QFFRepo -->|Concept catalogue| Derivation
  Derivation -->|Derived mappings| QFFRepo
  ModelerUI -->|Derivation request| Derivation
  IdentityRepo -->|Preferences| ModelerUI
  ModelerUI -->|Concept and mapping decisions| QFFRepo
  QFFRepo -->|Concept catalogue| ModelerUI
  LineageRecords -->|Lineage metadata| Lineage
  IdentityRepo -->|Buddy request| LLM
  LLM -->|Buddy response| IdentityRepo
  IDT -->|Analytical context| LLM
  LLM -->|Analytical response| IDT
  Expert -->|Analytical instructions| LLM
  LLM -->|Analytical response| Expert
```

## User Interactions

| User type | System component | Business outcome |
| --- | --- | --- |
| Identity user | QFFIdentity | **Manage identity.** Maintain profile, preferences and contacts; interact with Buddy and review proposals. |
| Identity user | QFFIdentity | **View my digital twin.** Request a view of their selected fixture identity and explore insights based on identity information and external observations. QFFIdentity obtains the twin view from IDT. |
| Identity user | QFFMatcher | **Discover connections.** Receive matching suggestions and explanations without exposing another person's private information. |
| External party | IDT Public API | **Interact directly with an identity.** Query its twin and contribute observations without directly changing identity information. |
| External party | QFF Expert UI | **Conduct analytics.** Define searches, inspect findings in an AG Grid dataset, and refine criteria to narrow or expand the candidate list. |
| Data analyst | QFFViz | **Analyze information.** Explore identity and derived information and review corrections or overrides. |
| Canonical modeler | QFFModeler | **Curate shared concepts.** Review the catalogue and mappings used for matching and analysis. |
| Domain specialist | QFF Expert UI | **Collect research insights.** Discover matching fixture identities, ask their twins for further information and iteratively refine the research dataset. |
| Lineage viewer | QFFLineage | **Understand lineage.** Explore declared datasets and observed runs. |

## System/Domain Interactions

| Source system | Target system | Information asset |
| --- | --- | --- |
| QFFIdentity | Identity Repository | Identity |
| QFFIdentity | Identity Repository | Preference |
| QFFIdentity | Identity Repository | Contact |
| QFFIdentity | Identity Repository | Buddy conversation |
| Identity user | QFFIdentity | Own twin query |
| QFFIdentity | IDT | Own twin query |
| IDT | QFFIdentity | Twin view |
| IDT | QFFIdentity | Analytical insight |
| QFFIdentity | Identity user | Twin view |
| QFFIdentity | Identity user | Analytical insight |
| External party | IDT | External observation |
| Identity Repository | IDT | Identity |
| Identity Repository | IDT | External observation |
| IDT | Identity Repository | External observation |
| Identity Repository | QFFMatcher | Identity |
| Identity Repository | QFFMatcher | Preference |
| QFF Repository | QFFMatcher | Derived matching information |
| External party | QFF Expert UI | Agent definition |
| QFF Expert UI | QFF Expert | Agent definition |
| QFF Expert UI | QFF Expert | Agent execution request |
| QFF Expert | QFF Expert UI | Dataset |
| QFF Expert UI | External party | Dataset |
| QFF Expert UI | QFF Expert | Revised search criterion |
| QFF Expert | QFFMatcher | Matching request |
| QFFMatcher | QFF Expert | Matching identity ID and short summary |
| QFF Expert | IDT | Identity question and matching context |
| IDT | QFF Expert | Finding and information gap |
| QFF Expert | QFF Repository | Analytical result |
| Identity Repository | QFFViz | Identity |
| QFFViz | Identity Repository | Identity correction |
| QFF Repository | QFFViz | Derived information |
| QFFViz | QFF Repository | Analyst override |
| Identity Repository | Semantic derivation | Preference |
| QFF Repository | Semantic derivation | Concept catalogue |
| Semantic derivation | QFF Repository | Derived mapping |
| QFFModeler | Semantic derivation | Derivation request |
| Identity Repository | QFFModeler | Preference |
| QFFModeler | QFF Repository | Concept decision |
| QFFModeler | QFF Repository | Mapping decision |
| QFF Repository | QFFModeler | Concept catalogue |
| Lineage records | QFFLineage | Lineage metadata |
| QFF Expert UI | Domain specialist | Dataset |
| Identity Repository | LLM provider | Buddy request |
| LLM provider | Identity Repository | Buddy response |
| IDT | LLM provider | Analytical context |
| LLM provider | IDT | Analytical response |
| QFF Expert | LLM provider | Analytical instruction |
| LLM provider | QFF Expert | Analytical response |

## Related Contexts

- [QFFIdentity](./QFFIdentity/business-context.md), [Identity Repository](./IdentityRepository/business-context.md), and [IDT](./IDT/func/business-context.md)
- [QFFMatcher](./QFFMatcher/readme.md), [QFF Repository](./QFFRepository/business-context.md), and [QFF Expert](./QFFExpert/business-context.md)
- [QFFViz](./QFFViz/readme.md), [QFFModeler](./QFFModeler/readme.md), and [QFFLineage](./QFFLineage/README.md)
