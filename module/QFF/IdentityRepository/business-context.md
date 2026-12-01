# Identity Repository Business Context

```mermaid
flowchart LR
  User["Identity User<br/>owns their profile"]
  Analyst["Analyst<br/>views synthetic data"]
  Operator["Dashboard Operator<br/>runs agent scenarios"]

  QFFIdentity["QFFIdentity<br/>User UI"]
  QFFViz["QFFViz<br/>Analytics UI"]
  Dashboard["Dashboard<br/>Agent orchestrator"]

  subgraph Repo["Identity Repository<br/>Bounded Context"]
    API["Identity Repository API<br/>Azure Functions + file storage"]
  end

  LLM["LLM Provider<br/>OpenAI-compatible"]

  User -->|"Manage profile"| QFFIdentity
  Analyst -->|"Analyze profiles"| QFFViz
  Operator -->|"Configure agents"| Dashboard

  QFFIdentity -->|"Identity"| API
  QFFIdentity -->|"Preferences"| API
  QFFIdentity -->|"Contacts"| API
  QFFIdentity -->|"Buddy conversations"| API
  QFFIdentity -->|"Approvals"| API
  QFFIdentity -->|"Missing Info answers"| API
  QFFViz -->|"Identity"| API
  Dashboard -->|"Identity"| API
  Dashboard -->|"Missing Info questions"| API
  API -->|"Buddy message"| LLM
  API -->|"Preference proposals"| LLM
  API -->|"Missing Info guidance"| LLM
```

| User type | System component | Business Outcome |
| --- | --- | --- |
| Identity user | QFFIdentity | **Manage profile.** View, create, or delete a profile to act as a person. |
| Identity user | QFFIdentity | **Edit personal details.** Change or add name, age, gender, location, occupation, summary, and custom fields. |
| Identity user | QFFIdentity | **Manage preferences.** Add, search, edit and delete preferences and the contexts they apply in. |
| Identity user | QFFIdentity | **Manage contacts.** Create, view, and edit personal notes about other people. |
| Identity user | QFFIdentity | **Interact with Buddy.** Chat, write diary entries, ask for reply suggestions, review and approve proposals, or delete conversations. |
| Identity user | QFFIdentity | **Answer gaps in knowledge.** Search and filter unanswered questions, then provide answers with Buddy assistance. |
| Analyst using synthetic data | QFFViz | **Analyze identities.** View fixture profiles and their properties for analysis purposes. Read-only access. |
| Dashboard operator | Dashboard | **Configure agent scenarios.** Select identities for agents to use, then start a run. Agents read their identity and record knowledge gaps. |

| Source | Target | Information Asset |
| --- | --- | --- |
| QFFIdentity | Identity Repository | Identity (user profile: name, age, gender, location, occupation, summary, custom fields) |
| QFFIdentity | Identity Repository | Preference (setting, applicable context, revision state) |
| QFFIdentity | Identity Repository | Contact (relation: name, age, gender, location, occupation, summary) |
| QFFIdentity | Identity Repository | Buddy conversation (chat, diary entries, approval decisions) |
| QFFIdentity | Identity Repository | Approval decision (accepted or rejected proposal for preference, profile field, contact, or contact field) |
| QFFIdentity | Identity Repository | Missing Info answer (user-provided response to a knowledge gap) |
| QFFViz | Identity Repository | Identity (read-only; for analytics) |
| Dashboard | Identity Repository | Identity (agent's configured profile) |
| Dashboard | Identity Repository | Missing Info question (gap to record from agent execution) |
| Identity Repository | LLM Provider | Buddy message (conversation request for reply or guidance) |
| Identity Repository | LLM Provider | Preference proposals (AI-generated suggestions for preferences or profile updates) |
| Identity Repository | LLM Provider | Missing Info guidance (AI assistance in answering knowledge gaps) |
