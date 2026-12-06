# QFF Expert

QFF Expert is a planned research component for specialists to define analytical agents, collect insights from authorized identity digital twins (IDT), and export datasets.

The [UI](./ui/README.md) provides the specialist interface. The [function service](./func/README.md) manages agent definitions, runs agents, and collects analytical results. It obtains specialist-scoped pairwise IDs and authorization from QFFMatcher, then uses them to query IDT; IDT accesses Identity Repository. QFF Expert does not access Identity Repository directly.

Agent definitions are kept in an Expert-owned JSON store. Analytical results are planned for LanceDB through QFF Repository. The service uses an LLM provider to support agent execution.

See the shared [business context](./business-context.md) for user outcomes and information flows. The UI and function folders currently contain documentation only; their described functionality and run commands are not yet implemented.
