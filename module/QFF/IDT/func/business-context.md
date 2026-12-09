# IDT Function App — Business Context

## Bounded Context

IDT represents one identity using current identity information and separately attributed external observations. It provides supported findings and explains information gaps. Buddy remains the personal assistant in Identity Repository; Expert coordinates research across identities.

The fixture owner-preview API exists. The [Expert integration design](./design-architecture.md) is planned: Expert uses ordinary identity IDs from Matcher and supplies questions and matching context. No security filtering or pairwise IDs are required for fixture research. Broader external-input submission and production access controls remain separate future capabilities.

## System Diagram

```mermaid
flowchart LR
  Owner("👤<br/>Identity owner")
  Specialist("👤<br/>Domain specialist")
  External("👤<br/>External party")
  IdentityUI["QFFIdentity"]
  ExpertUI["QFF Expert UI"]
  Expert["QFF Expert"]
  IDT["IDT"]
  Repo["Identity Repository"]
  LLM["LLM provider"]
  Owner -->|"Own twin question"| IdentityUI
  IdentityUI -->|"Own twin question"| IDT
  IDT -->|"Twin view and response"| IdentityUI
  IdentityUI -->|"Twin view and response"| Owner
  Specialist -->|"Research criteria and refinement"| ExpertUI
  ExpertUI -->|"Definition and execution request"| Expert
  Expert -->|"Identity question and matching context"| IDT
  IDT -->|"Finding and information gap"| Expert
  Expert -->|"Findings dataset"| ExpertUI
  ExpertUI -->|"Research dataset"| Specialist
  Repo -->|"Identity and external observation"| IDT
  External -.->|"External observation — planned submission"| IDT
  IDT -.->|"External observation — planned submission"| Repo
  IDT -->|"Analytical context"| LLM
  LLM -->|"Analytical response"| IDT
```

## User Interactions

| User type | System component | Business outcome |
| --- | --- | --- |
| Identity owner | QFFIdentity | **Explore their twin.** Ask how their representative would respond using known information. |
| Domain specialist | QFF Expert UI | **Investigate candidates.** Obtain further information from matched twins to refine a research dataset. |
| External party | IDT | **Contribute an observation.** Broader planned input workflow; observations remain separate from owner-authored identity facts. |

## System/Domain Interactions

| Source system | Target system | Information asset |
| --- | --- | --- |
| QFFIdentity | IDT | Own twin question |
| IDT | QFFIdentity | Twin view and response |
| QFF Expert | IDT | Identity question and matching context |
| IDT | QFF Expert | Finding and information gap |
| Identity Repository | IDT | Identity |
| Identity Repository | IDT | External observation |
| External party | IDT | External observation (planned submission) |
| IDT | Identity Repository | External observation (planned submission) |
| IDT | LLM provider | Analytical context |
| LLM provider | IDT | Analytical response |

## Related Contexts

- [Expert](../../QFFExpert/design-architecture.md) uses Matcher to discover candidates, questions their twins and updates an AG Grid dataset. IDT does not own that candidate list.
- [Identity Repository](../../IdentityRepository/design-architecture.md) owns source data and Buddy. Expert research does not modify those records.
- [QFFIdentity](../../QFFIdentity/business-context.md) provides the owner's twin preview.
- IDT has no QFF Repository or LanceDB dependency. Matching summaries guide questions but do not automatically become identity facts.
