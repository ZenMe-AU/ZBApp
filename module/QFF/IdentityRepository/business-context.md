# Identity Repository business context

```mermaid
flowchart LR
  User["Identity user"]
  Analyst["Analyst<br/>synthetic data"]
  Operator["Dashboard operator"]

  QFFIdentity["QFFIdentity<br/>Browser UI"]
  QFFViz["QFFViz<br/>Analyst UI"]
  Dashboard["Dashboard domain<br/>Dashboard server"]

  subgraph Repo["Identity Repository"]
    API["Identity Repository API<br/>Azure Functions"]
    Files["Identity fixture files<br/>Identities/{id}/"]
  end

  LLM["Configured LLM provider<br/>OpenAI-compatible"]

  User -->|"Edit own information; chat with Buddy; review Missing Info"| QFFIdentity
  Analyst -->|"View profiles"| QFFViz
  Operator -->|"Start a run with configured identities"| Dashboard
  QFFIdentity -->|"Revision-checked reads and writes"| API
  QFFViz -->|"List and read profiles"| API
  Dashboard -->|"Read identities; read/record Missing Info"| API
  API -->|"Locked, atomic file writes"| Files
  API -->|"Buddy replies, proposals, Missing Info grouping"| LLM
```

| User type | System component | Interaction Description |
| --- | --- | --- |
| Identity user | QFFIdentity | Select a profile (fixture mode); edit profile, preferences and contacts; chat or write diary entries with AI Buddy and approve its proposals; review Missing Info. |
| Analyst using synthetic data | QFFViz | View fixture profiles for analysis. Read only. |
| Dashboard operator | Dashboard | Start a run with the configured identities. Agents read their own identity and record Missing Info. |

| Source | Target | Interaction Description |
| --- | --- | --- |
| QFFIdentity | Identity Repository API | List, create, read and delete profiles; update identity fields; add, edit and delete preferences. Writes send the revision in `If-Match`; a stale revision returns 412. |
| QFFIdentity | Identity Repository API | List, create, read and update contacts. Contacts cannot be deleted individually. |
| QFFIdentity | Identity Repository API | Read Buddy memory and availability; send chat and diary messages; review, archive, restore and approve proposals; delete conversations. |
| QFFIdentity | Identity Repository API | Page through Missing Info questions; check API health. |
| QFFViz | Identity Repository API | List and read profiles. Legacy saves are disabled. |
| Dashboard server | Identity Repository API | Read the configured identities; read and record each agent's Missing Info. |
| Identity Repository API | Identity fixture files | Read and write per-identity JSON files (identity, properties, relations, test-context, buddy, buddy-archive, missing-info) and `contacts/`, under file locks and atomic writes. |
| Identity Repository API | Configured LLM provider | Generate Buddy replies and proposals, and group Missing Info, when `QFF_AI_MODE=live`. Otherwise Buddy returns 503. |
