# QFFIdentity business context

```mermaid
flowchart LR
  User["Identity user"]
  IDT["IDT Public API"]

  subgraph UI["QFFIdentity browser UI"]
    Profile["My profile"]
    Preferences["Preferences and Contexts"]
    Contacts["Contacts"]
    Buddy["AI Buddy<br/>chat and diary"]
    Recommendations["Recommendations and Archive"]
    Twin["My Digital Twin<br/>view and control"]
  end

  subgraph Repo["Identity Repository"]
    API["Identity Repository API"]
    subgraph Records["Current user's saved records"]
      ProfileData["Profile records"]
      PreferenceData["Preference and context records"]
      ContactData["Contact records<br/>What this user knows about others"]
      MemoryData["Buddy memory and recommendation records"]
      MissingData["Missing Info records"]
    end
    BuddyBackend["AI Buddy backend<br/>Prepares context and generates replies"]
  end

  Dashboard["Dashboard<br/>Identity agents"]
  LLM["Configured LLM provider<br/>OpenAI-compatible"]

  User -->|"Select profile; edit own details"| Profile
  User -->|"Add, edit, delete; browse by context"| Preferences
  User -->|"Notes about other people"| Contacts
  User -->|"Chat and diary entries"| Buddy
  User -->|"Review, approve, archive, restore"| Recommendations
  User -->|"View twin; approve analyst access"| Twin
  
  UI -->|"Revision-checked reads and writes; health check"| API
  API -->|"Locked, atomic file writes"| Files
  API -->|"Buddy replies and proposals"| LLM
  Twin -->|"Query twin; view insights"| IDT
  Twin -->|"Control who can interact<br/>with identity's public face"| API
```

| User type | System component | Business Outcome |
| --- | --- | --- |
| Identity user | My profile | **Manage profile.** Select a profile (fixture mode); create or delete a profile; edit name, age, gender, location, occupation, summary and custom details. |
| Identity user | Preferences and Contexts | **Manage preferences.** Add, search, edit and delete preferences and the contexts they apply to; browse preferences by context. |
| Identity user | Contacts | **Manage contacts.** Create, view and edit their own notes about other people. |
| Identity user | AI Buddy | **Interact with Buddy.** Chat with Buddy or write dated diary entries; delete conversations. |
| Identity user | Recommendations and Archive | **Approve Buddy proposals.** Review, edit, approve, archive or restore Buddy proposals. Nothing is saved to the profile without explicit approval. |
| Identity user | My Digital Twin | **Review and control public face.** View your computed digital twin; see analytical insights; control which external parties can access your public face; manage what fields are visible. |

| Source | Target | Information Asset |
| --- | --- | --- |
| QFFIdentity | Identity Repository API | Profile (identity created, deleted, or selected via fixture mode) |
| QFFIdentity | Identity Repository API | Identity data (biographical details: name, age, gender, location, occupation, summary, custom fields) |
| QFFIdentity | Identity Repository API | Preference (settings and their applicable contexts) |
| QFFIdentity | Identity Repository API | Contact (notes and relations about other people) |
| QFFIdentity | Identity Repository API | Buddy conversation (chat messages and diary entries) |
| QFFIdentity | Identity Repository API | Approval decision (acceptance or rejection of Buddy proposals) |
| QFFIdentity | Identity Repository API | Analyst Access Record (grant/revoke external party access; control visible fields) |
| QFFIdentity | IDT Public API | Twin query (user's computed digital twin snapshot) |
| QFFIdentity | IDT Public API | Analytical insights (patterns computed from identity and external input) |
| Identity Repository API | Identity fixture files | Profile data and contacts (atomic, locked file writes) |
| Identity Repository API | Configured LLM provider | Buddy message (conversation request for reply or guidance) |
| Identity Repository API | Configured LLM provider | Preference proposal (AI-generated suggestions for preferences or profile updates) |
