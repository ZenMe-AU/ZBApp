# QFF Expert Func

## Overview

QFF Expert Func is the backend service for specialist-driven analytical data collection from IDT identities. It enables domain specialists (e.g., market analysts, researchers, insurance analysts) to define custom agents that interact with IDT digital twins to gather analytical insights while maintaining privacy-preserving constraints.

The service stores large agent definition files in JSON and analytical results in LanceDB, enforcing pairwise identity isolation to prevent dataset merging across specialists. QFF Expert obtains a list of pairwise IDs and their authorization from the QFFMatcher service, then uses them to access IDT. IDT accesses identity and access records through Identity Repository; QFF Expert does not access Identity Repository directly.

## Privacy-Preserving Design

**Pairwise Identity Resolution:** Each specialist/identity pair receives a unique, non-mergeable identifier. This cryptographic isolation ensures that:
- Specialist A's view of Identity X uses ID `pairwise_X_A`
- Specialist A's view of Identity Y uses ID `pairwise_X_B` (unrelated to `pairwise_X_A`)
- Specialist B's view of Identity X uses ID `pairwise_X_C` (unrelated to `pairwise_X_A`)
- Cross-specialist dataset merging is mathematically impossible

**Multiple Specialist Roles:** A single human can operate multiple specialist agents (e.g., "luxury home market researcher" and "new home buyer market researcher"), each with its own pairwise IDs, definitions, and datasets. The UI does not enable breaking privacy guarantees; human agents maintain role separation by design.

**Analytical Data Only:** Specialists access only computed insights and analytical metrics from IDT, never raw identity data or personal information. All data is filtered through IDT's access control and analytical guardrails.

## Data Storage

- **Agent Definitions:** JSON files stored in blob storage (definition_id -> definition.json)
  - Custom prompts, field selectors, analytical queries
  - Versionable; supports rollback and audit
  
- **Analytical Results:** Planned LanceDB storage accessed through QFF Repository for analytical queries
  - Anonymized results keyed by pairwise_identity_id
  - Supports filtering, aggregation, and time-series analysis
  - Enables the specialist to download datasets for external analysis

## Specialist Workflow

1. **Define Agent:** Specialist creates a custom agent definition in QFF Expert UI
   - Specify fields to extract (e.g., "purchasing affinity", "risk profile")
   - Define analytical queries to run against IDT twins
   - Configure output format and aggregations

2. **Deploy Agent:** Agent runs against all accessible IDT identities
   - Obtain the specialist's pairwise IDs and authorization from the QFFMatcher service
   - Query IDT using each pairwise ID and its authorization; IDT accesses Identity Repository
   - Insights collected and stored in LanceDB
   - No raw identity data stored; only analytical results

3. **Analyze & Download:** Specialist reviews results in QFF Expert UI
   - View aggregated metrics and trends
   - Download datasets for external tools (R, Python, Tableau, etc.)
   - Cannot merge datasets across identities (pairwise IDs are single-use)

## Owned Resources

QFF Expert Func exclusively owns:
1. **Agent Definitions** - specialist-defined analytical queries and prompts
2. **Analytical Results** - anonymized LanceDB records keyed by pairwise ID

QFF Expert Func does NOT own and must not cache/copy:
- Identity data (owned by Identity Repository)
- Raw IDT twin state (owned by IDT)
- Owner-controlled specialist authorization records (managed by Identity Repository)
- Canonical concepts or vectors (owned by QFF Repository)

## Related Contexts

| Context | Relationship |
|---------|--------------|
| QFFMatcher service | Provides the specialist's list of pairwise IDs and authorization to QFF Expert |
| IDT Agent | QFF Expert uses pairwise IDs and authorization to collect analytical insights; IDT accesses Identity Repository |
| Identity Repository | Holds identity and owner-controlled access records; QFF Expert does not access it directly |
| QFF Expert UI | Owns specialist agent definitions and UI; calls Func to execute and retrieve results |
| QFF Repository | Planned access point for LanceDB analytical results; may provide canonical concepts for structured analytical queries |

## Run and Verify

From the repository root, after installing workspace dependencies:

```sh
pnpm --dir module/QFF/IdentityRepository start
pnpm --dir module/QFF/IDT/func start
pnpm --dir module/QFF/QFFExpert/func start
pnpm --dir module/QFF/QFFExpert/ui dev
```

Open `http://127.0.0.1:5191` (QFF Expert UI). Vite proxies `/api` to the QFF Expert Func host at `http://127.0.0.1:7191`.

**Local Testing:**
```sh
pnpm --dir module/QFF/QFFExpert/func test
pnpm --dir module/QFF/QFFExpert/ui build
pnpm --dir module/QFF/QFFExpert/ui test:browser
```

## Business Context

See [business-context.md](../business-context.md) for users, systems, and domain boundaries.

**Summary:** Specialists define custom agents to analyze IDT identities. Each specialist/identity pair uses a privacy-preserving pairwise ID, preventing dataset merging. Analytical results are stored in LanceDB and downloadable for external analysis.