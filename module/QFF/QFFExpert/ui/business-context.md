# QFF Expert UI - Business Context

## Bounded Context

QFF Expert UI is the **specialist interface for defining and executing analytical agents** against IDT digital twins. It enables domain experts to create reusable agent definitions, deploy them across accessible identities, and explore analytical results while maintaining privacy-preserving isolation.

The UI is the **specialist's control center**—where agents are designed, executed, and results are analyzed and downloaded for external research tools.

## User Interactions

| User Type | System Component | Business Outcome |
|-----------|-----------------|-----------------|
| Domain specialist (market analyst, researcher) | QFF Expert UI | **Define analytical agents.** Create, test, and version custom agent definitions with domain-specific queries and prompts. |
| Domain specialist | QFF Expert UI | **Execute agents and collect data.** Deploy agents across authorized IDT identities and monitor execution progress. |
| Domain specialist | QFF Expert UI | **Analyze and export data.** Browse results, filter and aggregate insights, and download datasets for external analysis. |
| Specialist (multiple roles) | QFF Expert UI | **Manage role separation.** Operate multiple specialist personas (e.g., market researcher, insurance analyst) with independent datasets. |

## System/Domain Interactions

```mermaid
graph LR
    Specialist["Domain Specialist"]
    QFFExpertUI["QFF Expert<br/>UI"]
    QFFExpertFunc["QFF Expert<br/>Func"]
    
    Specialist -->|Define and deploy agents<br/>Browse results<br/>Download data| QFFExpertUI
    QFFExpertUI -->|Store definitions<br/>Execute agents<br/>Retrieve results| QFFExpertFunc
```

| Source System | Target System | Information Asset |
|---------------|---------------|------------------|
| Domain specialist | QFF Expert UI | Agent definition (analytical queries and prompts) |
| QFF Expert UI | QFF Expert Func | Agent definition (for storage and execution) |
| QFF Expert Func | QFF Expert UI | Dataset (analytical results for browsing and export) |
| QFF Expert UI | Domain specialist | Downloaded dataset (CSV, JSON, Parquet for external tools) |

## Related Contexts

| Context | Relationship |
|---------|--------------|
| QFF Expert Func | Backend service; stores definitions, executes agents, provides results for browsing and download |
| IDT Agent | Source of analytical insights; specialists query twins indirectly through QFF Expert Func |
| QFFMatcher service | Supplies pairwise IDs and authorization to QFF Expert Func |
| Identity Repository | Holds identity and owner-controlled access records; accessed by IDT, not directly by QFF Expert |
