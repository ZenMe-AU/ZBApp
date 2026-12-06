# QFF Expert - Business Context

## Bounded Context

QFF Expert is a **privacy-preserving analytical research platform** that enables domain specialists to define custom agents and analyze IDT digital twins. The module enforces cryptographic isolation between specialists and identities using pairwise IDs, preventing dataset merging while enabling rich analytical queries.

Specialists access only computed insights from IDT twins (never raw identity data), and each specialist/identity pair operates independently. A single human can operate multiple specialist roles (e.g., luxury market researcher, insurance researcher) with separate datasets and no cross-role visibility.

QFF Expert is the **analytical arm of IDT**—where domain experts turn raw IDT insights into curated research datasets.

## User Interactions

| User Type | System Component | Business Outcome |
|-----------|-----------------|-----------------|
| Domain specialist | QFF Expert UI and Func | **Conduct domain research.** Define custom analytical agents, deploy across authorized identities, collect insights, and download datasets for external analysis. |
| Specialist (multiple roles) | QFF Expert (UI + Func) | **Maintain role separation.** Operate independent specialist personas with separate datasets and no cross-role data access. |
| Identity owner | Identity Repository | **Control specialist access.** Approve which specialists can analyze their twin and what insights they can access. |

## System/Domain Interactions

```mermaid
graph LR
    Owner["Identity Owner"]
    Specialist["Domain Specialist"]
    QFFExpertUI["QFF Expert UI"]
    QFFExpertFunc["QFF Expert Func"]
    Matcher["QFFMatcher service"]
    IDT["IDT Agent"]
    IdentityRepo["Identity Repository"]
    
    Owner -->|Authorize analyst access| IdentityRepo
    Specialist -->|Define and deploy agents<br/>Browse results| QFFExpertUI
    QFFExpertUI -->|Store definitions<br/>Execute agents| QFFExpertFunc
    QFFExpertFunc -->|Specialist scope| Matcher
    Matcher -->|Pairwise IDs and authorization| QFFExpertFunc
    QFFExpertFunc -->|Pairwise ID and authorization| IDT
    IDT -->|Analytical insights| QFFExpertFunc
    IDT -->|Identity and access records| IdentityRepo
    QFFExpertFunc -->|Provide dataset for download| QFFExpertUI
```

| Source System | Target System | Information Asset |
|---------------|---------------|------------------|
| Domain specialist | QFF Expert UI | Agent definition (analytical queries and prompts) |
| QFF Expert UI | QFF Expert Func | Agent definition and execution request |
| QFF Expert Func | QFFMatcher service | Specialist scope |
| QFFMatcher service | QFF Expert Func | Authorized pairwise identity list (pairwise IDs and authorization) |
| QFF Expert Func | IDT Agent | Pairwise identity and authorization |
| IDT Agent | QFF Expert Func | Analytical insight (patterns, metrics, findings) |
| Identity Repository | IDT Agent | Identity and access records |
| QFF Expert Func | QFF Expert UI | Dataset (aggregated anonymized results) |
| QFF Expert UI | Domain specialist | Downloaded dataset (for external analysis tools) |

## Related Contexts

| Context | Relationship |
|---------|--------------|
| QFFMatcher service | Provides the specialist's authorized pairwise IDs and authorization to QFF Expert Func |
| IDT Agent | Uses pairwise IDs and authorization to provide analytical insights; accesses identity data through Identity Repository |
| Identity Repository | Holds identity and owner-controlled access records; accessed by IDT, not directly by QFF Expert |
| QFF Repository | May provide canonical concepts or ontology references for structured analytical queries |
