# QFFIdentity business context

```mermaid
flowchart LR
  User["Identity user"]

  subgraph UI["QFFIdentity browser UI"]
    Profile["My profile"]
    Preferences["Preferences and Contexts"]
    Contacts["Contacts"]
    Buddy["AI Buddy<br/>chat and diary"]
    Recommendations["Recommendations and Archive"]
    Missing["Missing Info"]
  end

  subgraph Repo["Identity Repository"]
    API["Identity Repository API"]
    Files["Identity fixture files<br/>Identities/{id}/"]
  end

  LLM["Configured LLM provider<br/>OpenAI-compatible"]

  User -->|"Select profile; edit own details"| Profile
  User -->|"Add, edit, delete; browse by context"| Preferences
  User -->|"Notes about other people"| Contacts
  User -->|"Chat and diary entries"| Buddy
  User -->|"Review, approve, archive, restore"| Recommendations
  User -->|"Review unanswered questions"| Missing
  UI -->|"Revision-checked reads and writes; health check"| API
  API -->|"Locked, atomic file writes"| Files
  API -->|"Buddy replies and proposals"| LLM
```

| User type | System component | Interaction Description |
| --- | --- | --- |
| Identity user | My profile | Select a profile (fixture mode); create or delete a profile; edit name, age, gender, location, occupation, summary and custom details. |
| Identity user | Preferences and Contexts | Add, search, edit and delete preferences and the contexts they apply to; browse preferences by context. |
| Identity user | Contacts | Create, view and edit their own notes about other people. |
| Identity user | AI Buddy | Chat with Buddy or write dated diary entries; delete conversations. |
| Identity user | Recommendations and Archive | Review, edit, approve, archive or restore Buddy proposals. Nothing is saved to the profile without explicit approval. |
| Identity user | Missing Info | Review questions that agents could not answer from this identity's information. |

| Source | Target | Interaction Description |
| --- | --- | --- |
| QFFIdentity | Identity Repository API | List, create, read and delete profiles; update identity fields; add, edit and delete preferences. Writes send the revision in `If-Match`; a stale revision returns 412. |
| QFFIdentity | Identity Repository API | List, create, read and update contacts. |
| QFFIdentity | Identity Repository API | Read Buddy memory and availability; send chat and diary messages; review, archive, restore and approve proposals; delete conversations. |
| QFFIdentity | Identity Repository API | Page through Missing Info questions; check API health for the status bar. |
| Identity Repository API | Identity fixture files | Read and write the identity's JSON files and contacts under file locks and atomic writes. |
| Identity Repository API | Configured LLM provider | Generate Buddy replies and proposals when `QFF_AI_MODE=live`. Otherwise Buddy returns 503. |
