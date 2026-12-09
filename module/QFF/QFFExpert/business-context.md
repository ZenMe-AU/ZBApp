# QFF Expert — Business Context

## Bounded Context

QFF Expert enables specialists to define searches, discover matching fixture identities, gather further information from their digital twins and iteratively build a research dataset. The specialist can start with many matches and narrow the list, or start with a few and expand it through further searches.

The UI presents findings in AG Grid; the function service coordinates Matcher and IDT. The [agreed architecture](./design-architecture.md) distinguishes this workflow from still-open data/API contracts. Fixture research and named, versioned saved research are implemented. The specialist can reopen earlier findings and continue research.

This is fixture research: all repository identities are candidates, ordinary identity IDs are used, and security filtering and pairwise IDs are not required.

## System Diagram

```mermaid
flowchart LR
  Specialist("👤<br/>Domain specialist")
  UI["QFF Expert UI"]
  Expert["QFF Expert Func"]
  Matcher["QFFMatcher service"]
  IDT["IDT"]
  Identity["Identity Repository"]
  QFF["QFF Repository"]
  JSON["Expert definition JSON store"]
  LLM["LLM provider"]
  Specialist -->|"Search criteria and refinement"| UI
  UI -->|"Definition and execution request"| Expert
  Expert -->|"Matching request"| Matcher
  Identity -->|"Fixture identity and preference"| Matcher
  QFF -->|"Derived matching information"| Matcher
  Matcher -->|"Matching identity ID and short summary"| Expert
  Expert -->|"Identity question and matching context"| IDT
  Identity -->|"Identity and external observation"| IDT
  IDT -->|"Finding and information gap"| Expert
  Expert -->|"Findings dataset"| UI
  UI -->|"Research dataset"| Specialist
  Expert -->|"Agent definition"| JSON
  JSON -->|"Agent definition"| Expert
  Expert -->|"Analytical result"| QFF
  QFF -->|"Analytical result"| Expert
  Expert -->|"Analytical instruction"| LLM
  LLM -->|"Analytical response"| Expert
```

## User Interactions

| User type | System component | Business outcome |
| --- | --- | --- |
| Domain specialist | QFF Expert UI | **Define a search.** Specify criteria for compatible identities and desired information. |
| Domain specialist | QFF Expert UI | **Review findings.** Inspect the dataset assembled from matching explanations and twin responses. |
| Domain specialist | QFF Expert UI | **Narrow or enrich research.** Introduce criteria that require further information from current candidates' twins. |
| Domain specialist | QFF Expert UI | **Expand research.** Introduce criteria that lead to further matching requests and additional candidates. |

## System/Domain Interactions

| Source system | Target system | Information asset |
| --- | --- | --- |
| Domain specialist | QFF Expert UI | Search criterion and refinement |
| QFF Expert UI | QFF Expert Func | Search definition |
| QFF Expert UI | QFF Expert Func | Execution request |
| QFF Expert Func | Matcher service | Matching request |
| Identity Repository | Matcher service | Fixture identity and preference |
| QFF Repository | Matcher service | Derived matching information |
| Matcher service | QFF Expert Func | Matching identity ID and short summary |
| QFF Expert Func | IDT | Identity question and matching context |
| Identity Repository | IDT | Identity and external observation |
| IDT | QFF Expert Func | Finding and information gap |
| QFF Expert Func | QFF Expert UI | Findings dataset |
| QFF Expert UI | Domain specialist | Research dataset |
| QFF Expert Func | Expert definition JSON store | Agent definition |
| Expert definition JSON store | QFF Expert Func | Agent definition |
| QFF Expert Func | QFF Repository | Analytical result |
| QFF Repository | QFF Expert Func | Analytical result |
| QFF Expert Func | LLM provider | Analytical instruction |
| LLM provider | QFF Expert Func | Analytical response |

## Related Contexts

- [Matcher](../QFFMatcher/design-architecture.md) discovers candidates across all fixture identities; it is not a security-filtering step.
- [IDT](../IDT/func/design-architecture.md) represents each identity and supplies supported findings or gaps.
- [Identity Repository](../IdentityRepository/design-architecture.md) supplies authoritative sources to Matcher and IDT; Expert does not access it directly.
- [QFF Repository](../QFFRepository/design-architecture.md) supplies derived matching information and is the analytical-result storage boundary.
- [Expert UI](./ui/design-architecture.md) and [Expert Func](./func/design-architecture.md) define workspace responsibilities and remaining implementation decisions.
