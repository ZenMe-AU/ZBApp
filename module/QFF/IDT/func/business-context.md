# IDT Function App — Business Context

## Bounded Context

IDT represents one identity using current identity information and separately attributed external observations. It provides supported findings and explains information gaps. Buddy remains the personal assistant in Identity Repository; Expert coordinates research across identities.

The [Expert integration](./design-architecture.md) uses ordinary fixture IDs. Expert sends criteria and a question to the research route. Only the owner preview can request profile details and attributed observations. Production authentication and pairwise IDs remain future work.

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
  Repo -->|"Owner preview · profile, preferences and observations"| IDT
  Repo -->|"Expert research · likes, dislikes and goals"| IDT
  External -.->|"External observation — planned submission"| IDT
  IDT -.->|"External observation — planned submission"| Repo
  IDT -->|"Analytical context"| LLM
  LLM -->|"Analytical response"| IDT
  IDT -->|"Append history, questions and pending suggestions"| Repo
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
| Identity Repository | IDT | Profile and preferences for owner preview |
| Identity Repository | IDT | Active interests and goals for research |
| Identity Repository | IDT | External observation for owner preview |
| External party | IDT | External observation (planned submission) |
| IDT | Identity Repository | External observation (planned submission) |
| IDT | LLM provider | Analytical context |
| LLM provider | IDT | Analytical response |

## Related Contexts

- [Expert](../../QFFExpert/design-architecture.md) uses Matcher to discover candidates, questions their twins and updates an AG Grid dataset. IDT does not own that candidate list.
- [Identity Repository](../../IdentityRepository/design-architecture.md) owns source data and Buddy. Research may add questions or pending proposals. It cannot approve or edit confirmed data.
- [QFFIdentity](../../QFFIdentity/business-context.md) provides the owner's twin preview.
- IDT has no QFF Repository or LanceDB dependency. Matching summaries guide questions but do not automatically become identity facts.
