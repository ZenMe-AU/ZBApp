# QFFIdentity business context

```mermaid
flowchart LR
  User("👤<br/>Identity user")
  IDT["IDT Public API"]

  subgraph UI["QFFIdentity browser UI"]
    Profile["My profile"]
    Preferences["Preferences, Goals and Contexts"]
    Attributes["Attributes grid"]
    Settings["Settings gear · Prompt"]
    Gaps["Missing Info"]
    Contacts["Contacts"]
    Buddy["AI Buddy<br/>chat and diary"]
    Recommendations["Recommendations and Archive"]
    Twin["My Digital Twin<br/>owner preview"]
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
  User -->|"Preview responses"| Twin
  User -->|"Filter, add and edit facts inline"| Attributes
  User -->|"Review unanswered questions"| Gaps
  Gaps <--> MissingData
  Attributes <--> API
  API <--> Records
  Buddy <-->|"Chat and manual Profile Organizer"| BuddyBackend
  Records --> BuddyBackend
  Settings -->|"Explorer and Outline"| Files["Shared Markdown prompts"]
  Buddy -->|"Prompt · buddy.md only"| Files
  Twin -->|"View Prompt"| Files
  Files --> BuddyBackend
  Files --> IDT
  
  UI -->|"Identity, preferences and contacts"| API
  BuddyBackend <-->|"Replies and proposals"| LLM
  Twin -->|"Query twin; view insights"| IDT
  API -->|"Owner preview sources"| IDT
  IDT -->|"Append history, questions and pending proposals"| API
  Dashboard -->|"Unanswered questions"| API
```

| User type | System component | Business Outcome |
| --- | --- | --- |
| Identity user | My profile | **Manage profile.** Select a profile (fixture mode); create or delete a profile; edit name, age, gender, location, occupation, summary and custom details. |
| Identity user | Preferences and Contexts | **Manage preferences.** Add, search, edit and delete preferences and the contexts they apply to; browse preferences by context. |
| Identity user | Contacts | **Manage contacts.** Create, view and edit their own notes about other people. |
| Identity user | AI Buddy | **Interact with Buddy.** Chat with Buddy or write dated diary entries; delete conversations. |
| Identity user | Recommendations and Archive | **Approve Buddy proposals.** Review, edit, approve, archive or restore Buddy proposals. Explicit statements can update preferences directly. Inferences require review. |
| Identity user | My Digital Twin | Explore a scenario using the selected fixture’s current sources. |

| Source | Target | Information Asset |
| --- | --- | --- |
| QFFIdentity | Identity Repository API | Profile (identity created, deleted, or selected) |
| QFFIdentity | Identity Repository API | Identity (biographical details: name, age, gender, location, occupation, summary, custom fields) |
| QFFIdentity | Identity Repository API | Preference (settings and their applicable contexts) |
| QFFIdentity | Identity Repository API | Contact (notes and relations about other people) |
| QFFIdentity | Identity Repository API | Buddy conversation (chat messages and diary entries) |
| QFFIdentity | Identity Repository API | Approval decision (acceptance or archive of Buddy proposals) |
| QFFIdentity | Identity Repository API | Attributes (label and value in existing profile details) |
| QFFIdentity | IDT Public API | Twin query (user's computed digital twin snapshot) |
| QFFIdentity | IDT Public API | Analytical insight (patterns computed from identity and external input) |
| Identity Repository API | Configured LLM provider | Buddy message (conversation request for reply or guidance) |
| Identity Repository API | Configured LLM provider | Preference proposal (AI-generated suggestions for preferences or profile updates) |
