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
  User -->|"Review and discuss knowledge gaps"| Missing
  Profile -->|"Identity"| API
  Preferences -->|"Preference and context"| API
  Contacts -->|"Contact knowledge and contact preference"| API
  Recommendations -->|"Approval or archive decision"| API
  Dashboard -->|"Original Missing Info request"| API
  API -->|"Original Missing Info request"| LLM
  LLM -->|"Rewritten Missing Info question"| API
  API -->|"Missing Info question and preparation status"| Missing
  Missing -->|"Selected Missing Info question"| Buddy
  Buddy -->|"Buddy conversation and Missing Info answer"| API
  API -->|"Current Buddy conversation"| BuddyBackend
  API -->|"Identity"| ProfileData
  API -->|"Preference and context"| PreferenceData
  API -->|"Contact knowledge"| ContactData
  API -->|"Conversation and recommendation record"| MemoryData
  API -->|"Original request and rewritten question"| MissingData
  ProfileData -->|"Saved personal details"| BuddyBackend
  PreferenceData -->|"Saved preferences and contexts"| BuddyBackend
  ContactData -->|"Saved contact details and preferences"| BuddyBackend
  MemoryData -->|"Saved conversation and recommendation history"| BuddyBackend
  MissingData -->|"Eligible question for dedicated Missing Info conversation"| BuddyBackend
  BuddyBackend -->|"Authorised conversation context"| LLM
  LLM -->|"Generated reply and recommendation"| BuddyBackend
  BuddyBackend -->|"Buddy reply and recommendation"| API
  API -->|"Buddy reply"| Buddy
  API -->|"Recommendation"| Recommendations
```

Preferences and Contacts are data-management screens. Their saved information reaches Buddy through the Identity Repository, so there is no direct screen-to-screen data connection. The **AI Buddy backend** is inside the repository boundary. It receives profile, preference, contact and memory data directly from the four saved-record sources shown in the diagram, prepares the model context, and returns the generated reply through the API to the **AI Buddy** browser screen.

For each new Buddy reply generation, the repository loads the current user's saved profile, preferences and contexts, contact knowledge, conversation memory and recommendation history. This context accompanies the current conversation to the AI provider. Active preferences, superseded preference history and unapproved recommendations retain their distinct roles; a question or an unapproved suggestion is not a confirmed personal fact.

Contact information means **what the current user has recorded about someone else**, including that contact's recorded preferences. It does not grant access to the other person's authoritative identity or private memory. Approved contact recommendations update the current user's contact records, not the other person's profile.

The separate Missing Info **question-rewriting** flow supplies the original request to the model. It does not load the full Buddy conversation context. **Discuss with Buddy** uses the conversation context described above, with the eligible Missing Info questions for that dedicated conversation.

| User type | System component | Business outcome |
| --- | --- | --- |
| Identity user | My profile | Select a profile (fixture mode); create or delete a profile; edit name, age, gender, location, occupation, summary and custom details. |
| Identity user | Preferences and Contexts | Add, search, edit and delete preferences and the contexts they apply to; browse preferences by context. |
| Identity user | Contacts | Create, view and edit their own notes about other people. |
| Identity user | AI Buddy | Chat with Buddy or write dated diary entries; delete conversations. |
| Identity user | Recommendations and Archive | Review, edit, approve, archive or restore Buddy proposals. Nothing is saved to the profile without explicit approval. |
| Identity user | Missing Info | Review Buddy-worded questions in priority order; refresh the list, inspect details and filter outstanding or answered questions. Discuss a selected question with Buddy, or retry preparation of an outstanding question before discussion. |

| Source | Target | Information asset |
| --- | --- | --- |
| QFFIdentity | Identity Repository API | Identity (the user's profile and personal details) |
| QFFIdentity | Identity Repository API | Preference (personal preference and applicable context) |
| QFFIdentity | Identity Repository API | Contact (the user's own knowledge about another person, including recorded contact preferences) |
| QFFIdentity | Identity Repository API | Buddy conversation (chat, diary entry and Missing Info answer) |
| Identity Repository API | QFFIdentity | Recommendation (proposed personal knowledge, including archived recommendations) |
| QFFIdentity | Identity Repository API | Approval decision (the user's decision to save a recommendation) |
| Dashboard | Identity Repository API | Original Missing Info request (an automated or Chat knowledge gap belonging to the represented person's identity) |
| Identity Repository API | Configured LLM provider | Original Missing Info request (source for a natural question Buddy can ask the user) |
| Configured LLM provider | Identity Repository API | Buddy question (rewritten wording linked to the original request) |
| Identity Repository API | Missing Info | Missing Info question (priority, request count, status and dates) |
| Identity Repository API | Missing Info | Preparation status (outstanding or failed question preparation) |
| Missing Info | AI Buddy | Selected Missing Info question (focus for a dedicated conversation) |
| Identity Repository API | Identity-owned records | Missing Info record (original request, linked Buddy question and answer status) |
| Identity Repository API | Identity-owned records | Identity record (profile, preference, contact, conversation and recommendation history) |
| Identity Repository API | AI Buddy backend | Buddy conversation (the current dialogue and its purpose) |
| Profile records | AI Buddy backend | Identity (the current user's saved personal details) |
| Preference and context records | AI Buddy backend | Preference (active preference and context, with superseded history distinguished) |
| Contact records | AI Buddy backend | Contact knowledge (the current user's notes and preferences recorded about another person) |
| Buddy memory and recommendation records | AI Buddy backend | Conversation memory (saved chat and diary history) |
| Buddy memory and recommendation records | AI Buddy backend | Recommendation history (approval, archive and outstanding proposal decisions) |
| AI Buddy backend | Configured LLM provider | Authorised conversation context (current conversation together with the user's saved knowledge) |
| Configured LLM provider | Identity Repository API | Buddy reply (conversational response) |
| Configured LLM provider | Identity Repository API | Recommendation (proposed personal knowledge for user review) |

Missing Info belongs to the identity whose agent encountered the gap. Its original request is retained even if Buddy cannot prepare the question. Refreshing the list does not generate new wording. Rewriting a question does not establish a fact or resolve the gap; knowledge proposed during discussion follows the existing explicit approval workflow. Answered questions remain available for review and correction.

See the [UI implementation notes](./readme.md#missing-info--josh-todo-implementation) and [Identity Repository context](../IdentityRepository/business-context.md) for the corresponding workflow and domain responsibilities.
