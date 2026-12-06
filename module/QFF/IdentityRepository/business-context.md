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
    subgraph Records["Current user's saved records"]
      ProfileData["Profile records"]
      PreferenceData["Preference and context records"]
      ContactData["Contact records<br/>What this user knows about others"]
      MemoryData["Buddy memory and recommendation records"]
    end
    BuddyBackend["AI Buddy backend<br/>Prepares context and generates replies"]
    Missing["Identity-owned Missing Info record<br/>Original request and linked Buddy question"]
  end

  LLM["LLM Provider<br/>OpenAI-compatible"]

  User -->|"Manage profile"| QFFIdentity
  Analyst -->|"Analyze profiles"| QFFViz
  Operator -->|"Configure agents"| Dashboard

  QFFIdentity -->|"Identity"| API
  QFFIdentity -->|"Preference and context"| API
  QFFIdentity -->|"Contact knowledge and contact preference"| API
  QFFIdentity -->|"Buddy conversations"| API
  QFFIdentity -->|"Approvals"| API
  QFFIdentity -->|"Missing Info answers"| API
  API -->|"Identity"| QFFViz
  API -->|"Identity"| Dashboard
  Dashboard -->|"Original Missing Info request"| API
  API -->|"Missing Info record"| Missing
  API -->|"Missing Info question and preparation status"| QFFIdentity
  API -->|"Identity"| ProfileData
  API -->|"Preference and context"| PreferenceData
  API -->|"Contact knowledge"| ContactData
  API -->|"Conversation and recommendation record"| MemoryData
  API -->|"Current Buddy conversation"| BuddyBackend
  ProfileData -->|"Saved personal details"| BuddyBackend
  PreferenceData -->|"Saved preferences and contexts"| BuddyBackend
  ContactData -->|"Saved contact details and preferences"| BuddyBackend
  MemoryData -->|"Saved conversation and recommendation history"| BuddyBackend
  Missing -->|"Eligible question for dedicated Missing Info conversation"| BuddyBackend
  BuddyBackend -->|"Authorised conversation context"| LLM
  LLM -->|"Generated reply and recommendation"| BuddyBackend
  BuddyBackend -->|"Buddy reply and recommendation"| API
  API -->|"Buddy reply and recommendation"| QFFIdentity
  API -->|"Original Missing Info request"| LLM
  LLM -->|"Buddy question"| API
```

| User type | System component | Business Outcome |
| --- | --- | --- |
| Identity user | QFFIdentity | **Manage profile.** View, create, or delete a profile to act as a person. |
| Identity user | QFFIdentity | **Edit personal details.** Change or add name, age, gender, location, occupation, summary, and custom fields. |
| Identity user | QFFIdentity | **Manage preferences.** Add, search, edit and delete preferences and the contexts they apply in. |
| Identity user | QFFIdentity | **Manage contacts.** Create, view, and edit personal notes about other people. |
| Identity user | QFFIdentity | **Interact with Buddy.** Chat, write diary entries, ask for reply suggestions, review and approve proposals, or delete conversations. |
| Identity user | QFFIdentity | **Answer gaps in knowledge.** Review Buddy-worded questions in priority order, inspect details and filter outstanding or answered questions. Discuss a question with Buddy and approve any proposed personal knowledge. Retry preparation when a question is not ready. |
| Analyst using synthetic data | QFFViz | **Analyze identities.** View fixture profiles and their properties for analysis purposes. Read-only access. |
| Dashboard operator | Dashboard | **Configure agent scenarios.** Select identities for agents to use, then start a run. Agents read their identity and record knowledge gaps. |

| Source | Target | Information Asset |
| --- | --- | --- |
| QFFIdentity | Identity Repository | Identity (user profile: name, age, gender, location, occupation, summary, custom fields) |
| QFFIdentity | Identity Repository | Preference (setting, applicable context, revision state) |
| QFFIdentity | Identity Repository | Contact knowledge (the current user's notes and preferences recorded about another person) |
| QFFIdentity | Identity Repository | Buddy conversation (chat, diary entries, approval decisions) |
| QFFIdentity | Identity Repository | Approval decision (accepted proposal for preference, profile field, contact, or contact field; unwanted proposals can be archived separately) |
| QFFIdentity | Identity Repository | Missing Info answer (user-provided response to a knowledge gap) |
| Identity Repository | QFFViz | Identity (read-only; for analytics) |
| Identity Repository | Dashboard | Identity (agent's configured profile) |
| Dashboard | Identity Repository | Original Missing Info request (unanswered question belonging to the agent's configured identity) |
| Dashboard | Identity Repository | Chat knowledge gap (unanswered personal question addressed to a digital twin, with original message and run provenance) |
| Identity Repository | Identity-owned Missing Info record | Missing Info record (original request, linked Buddy question and answer status) |
| Identity Repository | QFFIdentity | Missing Info question (Buddy wording, priority, request count, status and dates) |
| Identity Repository | QFFIdentity | Preparation status (outstanding or failed question preparation) |
| Identity Repository API | Identity-owned records | Identity record (profile, preference, contact, conversation and recommendation history) |
| Identity Repository API | AI Buddy backend | Buddy conversation (the current dialogue and its purpose) |
| Profile records | AI Buddy backend | Identity (the current user's saved personal details) |
| Preference and context records | AI Buddy backend | Preference (active preference and context, with superseded history distinguished) |
| Contact records | AI Buddy backend | Contact knowledge (the user's own notes and preferences recorded about another person) |
| Buddy memory and recommendation records | AI Buddy backend | Conversation memory (saved chat and diary history) |
| Buddy memory and recommendation records | AI Buddy backend | Recommendation history (approval, archive and outstanding proposal decisions) |
| Identity-owned Missing Info record | AI Buddy backend | Missing Info question (eligible questions for a dedicated Missing Info conversation) |
| AI Buddy backend | LLM Provider | Authorised conversation context (current conversation together with the user's saved knowledge) |
| LLM Provider | Identity Repository | Buddy reply (response informed by the supplied context) |
| LLM Provider | Identity Repository | Recommendation (proposed personal knowledge for user review) |
| Identity Repository | QFFIdentity | Buddy reply and recommendation (conversation response and proposed changes for review) |
| Identity Repository | LLM Provider | Original Missing Info request (source for rewriting as a question Buddy can ask the user) |
| LLM Provider | Identity Repository | Buddy question (natural wording that preserves the original knowledge gap without inventing an answer) |

The **AI Buddy backend** receives data from **Profile records**, **Preference and context records**, **Contact records**, and **Buddy memory and recommendation records**. It rebuilds the model context from these sources for every new reply generation. Preferences and Contacts screens exchange data with the repository; their saved data then becomes part of Buddy's context. Context preparation reads the profile, preferences and contexts, contact knowledge, conversation memory and recommendation history. Active preferences, superseded history and unapproved recommendations remain distinguishable.

Contact knowledge belongs to the user who recorded it. For example, DM's record about ET represents what DM knows about ET; it is not ET's authoritative profile. Buddy reads DM's contact record during DM's conversation. Approved updates to that contact stay in DM's records and do not change ET's authoritative identity or private memory.

The repository retains the original Missing Info request before asking Buddy to rewrite it. This question-preparation operation supplies the original request rather than the full conversation context. The original and generated wording remain linked within the same identity's records. A preparation failure preserves the request for retry; an unchanged request with prepared wording reuses that wording. A subsequent dedicated Missing Info conversation uses the full Buddy context with its eligible questions.

Question preparation does not change the user's profile, preferences or contacts, and does not resolve the gap. A dedicated Buddy conversation can produce recommendations for explicit user approval; reconciliation uses confirmed personal knowledge to assess whether a gap is answered. This does not automatically answer the original Quest question or change another person's authoritative identity.

See [ingestion and preparation details](./readme.md#missing-info-ingestion-and-question-preparation), the [QFFIdentity context](../QFFIdentity/business-context.md) and the [Dashboard context](../../dashboard/viewer/business-context.md).
