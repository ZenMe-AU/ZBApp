# QFF Expert Func - Business Context

## Bounded Context

QFF Expert Func is a **privacy-preserving analytical data collection engine** that enables domain specialists to define custom analytical agents and collect insights from IDT digital twins. Each specialist/identity relationship uses a unique pairwise ID, cryptographically preventing dataset merging across identities and ensuring analytics remain isolated per specialist role.

The service is the **analytical backend for domain experts**—storing agent definitions, collecting insights from IDT twins, and enabling specialists to download anonymized datasets for external analysis.

## User Interactions

| User Type | System Component | Business Outcome |
|-----------|-----------------|-----------------|
| Domain specialist (market analyst, researcher, insurance analyst) | QFF Expert Public API | **Collect analytical data.** Execute custom analytical agents against accessible IDT twins, retrieve insights, and download datasets for external analysis. |
| Specialist | QFF Expert Public API | **Define analytical agents.** Create, version, and deploy custom agents that extract domain-specific insights from IDT twins. |
| Identity owner | Identity Repository (via authorization) | **Control specialist access.** Approve which specialists can analyze their twin and what insights they can access. |

## System/Domain Interactions

```mermaid
graph LR
    Owner["Identity Owner"]
    Specialist["Domain Specialist"]
    QFFExpert["QFF Expert<br/>Agent Service"]
    Matcher["QFFMatcher service"]
    IDT["IDT<br/>Agent"]
    IdentityRepo["Identity Repository"]
    LLM["LLM Provider"]
    JSONStore["Agent JSON Store<br/>Agent definitions"]
    QFFRepo["QFF Repository"]
    LanceDB["LanceDB<br/>Analytical results"]
    
    Owner -->|Authorize analyst access| IdentityRepo
    Specialist -->|Define and deploy agents<br/>Download datasets| QFFExpert
    QFFExpert -->|Specialist scope| Matcher
    Matcher -->|Pairwise IDs and authorization| QFFExpert
    QFFExpert -->|Pairwise ID and authorization| IDT
    IDT -->|Return analytical insights<br/>anonymized| QFFExpert
    IDT -->|Identity and access records| IdentityRepo
    QFFExpert -->|Agent definition| JSONStore
    JSONStore -->|Agent definition| QFFExpert
    QFFExpert -->|Analytical instructions and context| LLM
    LLM -->|Analytical response| QFFExpert
    QFFExpert -->|Analytical results| QFFRepo
    QFFRepo -->|Analytical results| QFFExpert
    QFFRepo -->|Analytical results| LanceDB
    LanceDB -->|Analytical results| QFFRepo
```

| Source System | Target System | Information Asset |
|---------------|---------------|------------------|
| Domain specialist | QFF Expert | Agent definition (custom analytical queries and prompts) |
| QFF Expert | QFFMatcher service | Specialist scope |
| QFFMatcher service | QFF Expert | Authorized pairwise identity list (pairwise IDs and authorization) |
| QFF Expert | IDT Agent | Pairwise identity and authorization |
| IDT Agent | QFF Expert | Analytical insight (patterns, metrics, findings) |
| QFF Expert | Domain specialist | Dataset (aggregated analytical results for download) |
| Identity Repository | IDT Agent | Identity and access records |
| QFF Expert | Agent JSON Store | Agent definition |
| Agent JSON Store | QFF Expert | Agent definition |
| QFF Expert | LLM Provider | Analytical instructions and context |
| LLM Provider | QFF Expert | Analytical response |
| QFF Expert | QFF Repository | Analytical result |
| QFF Repository | QFF Expert | Analytical result |
| QFF Repository | LanceDB | Analytical result |
| LanceDB | QFF Repository | Analytical result |

## Related Contexts

| Context | Relationship |
|---------|--------------|
| QFFMatcher service | Provides QFF Expert with the specialist's authorized pairwise IDs and authorization |
| IDT Agent | Uses the pairwise ID and authorization for each request, accesses identity data through Identity Repository, and returns analytical insights |
| Identity Repository | Holds identity and owner-controlled access records; accessed by IDT, not directly by QFF Expert |
| QFF Expert UI | Owns specialist interface; calls QFF Expert Func to execute agents and retrieve results |
| Agent JSON Store | Holds specialist-defined agent definitions |
| LLM Provider | Supports execution of analytical agents using their instructions and authorized context |
| QFF Repository | Planned access point for analytical results in LanceDB; may also provide canonical concepts for structured analytical queries |
| LanceDB | Stores analytical results; accessed at runtime through QFF Repository |
