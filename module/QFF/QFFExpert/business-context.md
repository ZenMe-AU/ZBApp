# QFF Expert - Business Context

## Bounded Context

QFF Expert is a **privacy-preserving analytical research platform** that enables domain specialists to define custom agents and analyze IDT digital twins. Its UI provides the specialist interface, and its function service stores agent definitions, executes agents, and collects insights.

Specialists access computed insights from IDT twins rather than raw identity data. Each specialist/identity relationship uses a pairwise ID. A single human can operate multiple specialist roles (e.g., luxury market researcher, insurance researcher) with separate datasets and no cross-role visibility.

QFF Expert is the **analytical arm of IDT**—where domain experts turn raw IDT insights into curated research datasets.

This context describes fixture mode, using simulated identities and pairwise IDs.

## System Diagram

```mermaid
graph LR
    Specialist("👤<br/>Domain specialist")
    QFFExpertUI["QFF Expert UI"]
    QFFExpertFunc["QFF Expert Func"]
    Matcher["QFFMatcher service"]
    IDT["IDT Agent"]
    IdentityRepo["Identity Repository"]
    LLM["LLM Provider"]
    JSONStore["Agent JSON Store<br/>Agent definitions"]
    QFFRepo["QFF Repository"]
    LanceDB["LanceDB<br/>Analytical results"]
    
    Specialist -->|Define and deploy agents| QFFExpertUI
    QFFExpertUI -->|Agent definitions and execution requests| QFFExpertFunc
    QFFExpertFunc -->|Analytical datasets| QFFExpertUI
    QFFExpertUI -->|Datasets| Specialist
    QFFExpertFunc -->|Specialist scope| Matcher
    Matcher -->|Pairwise IDs| QFFExpertFunc
    Matcher -->|Identity records| IdentityRepo
    Matcher -->|Matching information| QFFRepo
    QFFExpertFunc -->|Pairwise ID| IDT
    IDT -->|Analytical insights| QFFExpertFunc
    IDT -->|Identity records| IdentityRepo
    QFFExpertFunc -->|Agent definition| JSONStore
    JSONStore -->|Agent definition| QFFExpertFunc
    QFFExpertFunc -->|Analytical instructions and context| LLM
    LLM -->|Analytical response| QFFExpertFunc
    QFFExpertFunc -->|Analytical results| QFFRepo
    QFFRepo -->|Analytical results| QFFExpertFunc
    QFFRepo -->|Analytical results| LanceDB
    LanceDB -->|Analytical results| QFFRepo
```

## User Interactions

| User Type | System Component | Business Outcome |
|-----------|-----------------|-----------------|
| Domain specialist | QFF Expert UI | **Define analytical agents.** Create, test, and version custom agent definitions with domain-specific queries and prompts. |
| Domain specialist | QFF Expert UI | **Execute agents and collect data.** Deploy agents across fixture IDT identities and monitor execution progress. |
| Domain specialist | QFF Expert UI | **Analyze and export data.** Browse, filter, and aggregate insights, and download datasets for external analysis. |
| Domain specialist | QFF Expert Public API | **Define analytical agents.** Create, version, and deploy agents that extract domain-specific insights. |
| Domain specialist | QFF Expert Public API | **Collect analytical data.** Execute custom analytical agents against fixture IDT twins and retrieve insights. |
| Specialist (multiple roles) | QFF Expert UI and Func | **Maintain role separation.** Operate independent specialist personas with separate datasets and no cross-role data access. |

## System/Domain Interactions

| Source System | Target System | Information Asset |
|---------------|---------------|------------------|
| Domain specialist | QFF Expert UI | Agent definition (analytical queries and prompts) |
| QFF Expert UI | QFF Expert Func | Agent definition |
| QFF Expert UI | QFF Expert Func | Agent execution request |
| QFF Expert Func | QFFMatcher service | Specialist scope |
| QFFMatcher service | QFF Expert Func | Pairwise identity |
| QFFMatcher service | Identity Repository | Identity record |
| QFFMatcher service | QFF Repository | Matching information |
| QFF Expert Func | IDT Agent | Pairwise identity |
| IDT Agent | QFF Expert Func | Analytical insight (patterns, metrics, findings) |
| IDT Agent | Identity Repository | Identity record |
| QFF Expert Func | QFF Expert UI | Dataset (aggregated anonymized results) |
| QFF Expert UI | Domain specialist | Downloaded dataset (for external analysis tools) |
| QFF Expert Func | Agent JSON Store | Agent definition |
| Agent JSON Store | QFF Expert Func | Agent definition |
| QFF Expert Func | LLM Provider | Analytical instructions and context |
| LLM Provider | QFF Expert Func | Analytical response |
| QFF Expert Func | QFF Repository | Analytical result |
| QFF Repository | QFF Expert Func | Analytical result |
| QFF Repository | LanceDB | Analytical result |
| LanceDB | QFF Repository | Analytical result |

## Related Contexts

| Context | Relationship |
|---------|--------------|
| QFFMatcher service | Provides the specialist's pairwise IDs to QFF Expert Func and accesses Identity Repository and QFF Repository |
| IDT Agent | Uses pairwise IDs to provide analytical insights; accesses identity data through Identity Repository |
| Identity Repository | Holds identity records; accessed by IDT, not directly by QFF Expert |
| Agent JSON Store | Holds specialist-defined agent definitions |
| LLM Provider | Supports execution of analytical agents using their instructions and context |
| QFF Repository | Planned access point for analytical results in LanceDB; may provide canonical concepts for structured analytical queries |
| LanceDB | Stores analytical results; accessed at runtime through QFF Repository |
