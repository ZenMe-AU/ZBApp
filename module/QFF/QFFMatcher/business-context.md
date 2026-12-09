# QFFMatcher — Business Context

## Bounded Context

The Matcher service compares a request with identity information and QFF-derived matching information to identify relevant identities. The customer matching UI is a starter. The first fixture research Matcher API exists; Expert integration and semantic source ranking are implemented; canonical matching remains planned.

For the [agreed Expert fixture workflow](./design-architecture.md), the service compares requests against all repository identities and returns matching ordinary identity IDs with a short summary. Security filtering and pairwise IDs are not required. The first prototype uses one batched AI assessment of live evidence, semantic source ranking and direct citation validation; see the [implemented API](./func/api-specification.md).

## System Diagram

```mermaid
flowchart LR
  Requester("👤<br/>Match requester")
  Specialist("👤<br/>Domain specialist")
  UI["QFFMatcher UI"]
  ExpertUI["QFF Expert UI"]
  Expert["QFF Expert"]
  Matcher["Matcher service"]
  Identity["Identity Repository"]
  QFF["QFF Repository"]
  Requester -->|"Match criteria"| UI
  UI -->|"Match request"| Matcher
  Matcher -->|"Customer match result"| UI
  UI -->|"Customer match result"| Requester
  Specialist -->|"Research criteria and refinement"| ExpertUI
  ExpertUI -->|"Definition and execution request"| Expert
  Expert -->|"Matching request"| Matcher
  Matcher -->|"Matching identity ID and short summary"| Expert
  Expert -->|"Findings dataset"| ExpertUI
  ExpertUI -->|"Research dataset"| Specialist
  Identity -->|"Fixture identity and preference"| Matcher
  QFF -->|"Derived matching information"| Matcher
  Matcher -->|"Match transaction"| QFF
```

## User Interactions

| User type | System component | Business outcome |
| --- | --- | --- |
| Match requester | QFFMatcher UI | **Discover connections.** Request a customer match and inspect the appropriate result. |
| Domain specialist | QFF Expert UI | **Discover research candidates.** Find relevant fixtures for further investigation through their twins. |
| Domain specialist | QFF Expert UI | **Expand research.** Supply revised criteria that lead to further matching requests. |

## System/Domain Interactions

| Source system | Target system | Information asset |
| --- | --- | --- |
| QFFMatcher UI | Matcher service | Match request |
| Matcher service | QFFMatcher UI | Customer match result |
| QFF Expert | Matcher service | Matching request |
| Matcher service | QFF Expert | Matching identity ID and short summary |
| Identity Repository | Matcher service | Fixture identity and preference |
| QFF Repository | Matcher service | Derived matching information |
| Matcher service | QFF Repository | Match transaction |

## Related Contexts

[Expert](../QFFExpert/design-architecture.md) owns research coordination and calls IDT for more information. Matcher returns candidate IDs and matching explanations; it does not run the specialist's results UI or replace the individual twins. See the [workspace design](./design-architecture.md) for status and unresolved matching/API contracts.
