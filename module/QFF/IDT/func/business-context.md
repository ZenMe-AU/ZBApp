# IDT Function App - Business Context

## Bounded Context

The Identity Digital Twin (IDT) Function App represents the identity as a **queryable, responsive agent to the world**. It accepts interactions from authorized external parties (individuals, services, analysts) and surfaces insights. All external observations are recorded separately from identity data, preserving the owner's authority over their identity.

The IDT is the **identity's public face**—queryable, analytical, and transparent about its sources.

## User Interactions

| User Type | System Component | Business Outcome |
|-----------|-----------------|-----------------|
| External party (approved analyst, service, individual) | IDT Public API | **Interact with the twin.** Query state, receive analytical insights, and provide observations or information. |
| Identity owner | Identity Repository (via QFFIdentity) | **Control the twin's public face.** Manage what others can see and what input types they can provide. |

## System/Domain Interactions

```mermaid
graph LR
    Owner["Identity Owner"]
    External["External Party<br/>(approved access)"]
    QFFIdentity["QFFIdentity"]
    IDT["IDT<br/>Agent"]
    IdentityRepo["Identity Repository"]
    LLM["LLM Provider"]
    
    Owner -->|Approve access &amp; visibility| QFFIdentity
    QFFIdentity -->|Access control| IdentityRepo
    External -->|Query twin &amp; provide input| IDT
    IDT -->|Read identity &amp; twin state<br/>Write input data| IdentityRepo
    IDT -->|Generate insights &amp; patterns| LLM
    LLM -->|Analytical reasoning| IDT
```

| Source System | Target System | Information Asset |
|---------------|---------------|------------------|
| IDT Agent | Identity Repository | Twin state (identity-derived insights) |
| IDT Agent | Identity Repository | Input data (external observations) |
| Identity Repository | IDT Agent | Access control (who can see what) |
| External party | IDT Agent | Observation (external input) |
| IDT Agent | LLM provider | Twin state &amp; input data (for analysis) |
| LLM provider | IDT Agent | Analytical insight (patterns, findings) |

## Related Contexts

| Context | Relationship |
|---------|--------------|
| Identity Repository | Authoritative source of identity data and owner interactions; IDT reads identity and input via API, never modifies identity directly |
| QFFIdentity | Owner's control center for editing identity and managing who can access the twin |
| External systems (services, analysts, peers) | Consumers of the twin; provide input, query state, receive insights |
| LLM provider | Provides analytical reasoning and pattern generation for twin insights; IDT sends twin state for agentic analysis |
