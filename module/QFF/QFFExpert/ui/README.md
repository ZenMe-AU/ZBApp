# QFF Expert UI

## Overview

QFF Expert UI is the interface for domain specialists to define custom analytical agents and analyze IDT digital twins. Specialists (e.g., luxury market analysts, insurance researchers, political researchers) use QFF Expert to create reusable agent definitions, deploy them against their authorized IDT identities, and download analytical datasets.

The UI enforces privacy-preserving constraints: each specialist/identity pair operates independently with a unique pairwise ID, preventing cross-identity dataset merging. A single human can operate multiple specialist roles (e.g., "luxury home market researcher" and "new home buyer market researcher"); the UI maintains role separation by design and does not enable breaking privacy guarantees.

## Specialist Workflow

### 1. Agent Definition

Specialists create custom analytical agent definitions specifying:
- **Analytical Focus** - what insights to extract (e.g., purchasing affinity, risk profile, decision patterns)
- **Query Specification** - which IDT fields to analyze and what analytical operations to run
- **Output Configuration** - format, aggregations, filters
- **Custom Prompts** - domain-specific instructions for LLM-assisted analysis

Definitions are versioned and stored server-side; specialists can rollback to previous versions.

### 2. Agent Deployment

Specialists deploy an agent to run against all IDT identities they have access to:
- Each identity is queried using a unique pairwise ID (non-mergeable with other identities)
- Insights are collected from IDT twins and stored in LanceDB
- Results are keyed by pairwise ID, maintaining identity isolation
- No raw identity data is stored; only computed analytical results

### 3. Analysis & Export

Specialists review collected data in the UI:
- **Browse Results** - view aggregated metrics, trends, and filtered subsets
- **Explore Patterns** - cross-tabulate, filter by date ranges, identify outliers
- **Download Dataset** - export results as CSV, JSON, or Parquet for external analysis tools

**Privacy guarantee:** Pairwise IDs are single-use per specialist/identity pair. Downloaded datasets cannot be merged across identities; each identity's results are mathematically isolated.

### Multiple Specialist Roles

A human specialist can create multiple agent definitions under different roles:
- Role 1: "Luxury home market researcher" with pairwise IDs `{luxury_X_1, luxury_Y_1, ...}`
- Role 2: "New home buyer market researcher" with pairwise IDs `{newbuyer_X_2, newbuyer_Y_2, ...}`

Each role has independent definitions, authorizations, and datasets. The UI does not enable cross-role analysis or dataset merging.

## UI Features

- **Agent Editor** - visual definition builder with field selectors, query templates, and prompt customization
- **Deployment Dashboard** - monitor agent execution status across identities
- **Results Browser** - view, filter, and explore collected analytical data
- **Dataset Export** - download results in standard formats for external tools
- **Version Control** - manage agent definition versions with rollback and audit

## Privacy & Security

- **No Identity Leakage** - specialists see only analytical insights, never raw identity data
- **Pairwise Isolation** - each specialist/identity pair has a unique, non-mergeable identifier
- **Role Separation** - multiple specialist roles operate independently with no cross-role visibility
- **Authorization Enforcement** - all access requires explicit IDT identity owner approval
- **Immutable Audit Trail** - all agent executions and exports are logged

## Owned Resources

QFF Expert UI exclusively owns:
1. **Specialist Interface** - agent definition editor, deployment dashboard, results browser
2. **User Preferences** - specialist's saved views, query templates, export settings

QFF Expert UI does NOT own:
- Agent definitions (stored in QFF Expert Func)
- Analytical results (stored in LanceDB via QFF Expert Func)
- Identity data or authorization (managed by Identity Repository)
- IDT twin state (managed by IDT Agent)

## Related Contexts

| Context | Relationship |
|---------|--------------|
| QFF Expert Func | Backend service; stores definitions and results, executes agents |
| IDT Agent | Source of analytical insights; specialists query twins for domain-specific data |
| QFFMatcher service | Supplies pairwise IDs and authorization to QFF Expert Func |
| Identity Repository | Holds identity and owner-controlled access records; accessed by IDT, not directly by QFF Expert |

## Run and Verify

From the repository root, after installing workspace dependencies:

```sh
pnpm --dir module/QFF/IdentityRepository start
pnpm --dir module/QFF/IDT/func start
pnpm --dir module/QFF/QFFExpert/func start
pnpm --dir module/QFF/QFFExpert/ui dev
```

Open `http://127.0.0.1:5191`. Vite proxies `/api` to QFF Expert Func at `http://127.0.0.1:7191`.

**Local Testing:**
```sh
pnpm --dir module/QFF/QFFExpert/ui build
pnpm --dir module/QFF/QFFExpert/ui test:browser
```

## Business Context

See [business-context.md](../func/business-context.md) for users, systems, and domain boundaries.

**Summary:** Specialists define custom agents to analyze IDT identities. Privacy-preserving pairwise IDs prevent dataset merging. Analytical results are downloadable for external analysis.
