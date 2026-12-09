# Identity Repository Business Context

The [Expert fixture research design](./design-architecture.md) adds Matcher as a read-only consumer of all fixture identities. Expert calls Matcher and IDT, not this repository directly. Pairwise IDs and security filtering are not required in this workflow. Access-control and external-input submission descriptions below are broader planned capabilities, not implemented fixture prerequisites.

```mermaid
flowchart LR
  User("👤<br/>Identity user")
  External("👤<br/>External party")
  Operator("👤<br/>Dashboard operator")

  QFFIdentity["QFFIdentity<br/>User UI"]
  QFFViz["QFFViz<br/>Analytics UI"]
  IDT["IDT Public API<br/>Identity's Digital Face"]
  Dashboard["Dashboard<br/>Agent orchestrator"]
  Matcher["Matcher service"]
  MissingInfo["Missing Info<br/>Knowledge gaps"]

  subgraph Repo["Identity Repository<br/>Bounded Context"]
    API["Identity Repository API"]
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

  User -->|"Manage profile<br/>Chat with Buddy<br/>Approve proposals"| QFFIdentity
  User -->|"Answer knowledge gaps"| MissingInfo
  External -->|"Query/interact with<br/>identity's public face"| IDT
  User -->|"Analyze with<br/>synthetic data"| QFFViz
  Operator -->|"Configure agents"| Dashboard

  QFFIdentity -->|"Identity + Preferences"| API
  QFFIdentity -->|"Contacts + Relations"| API
  QFFIdentity -->|"Buddy conversations"| API
  QFFIdentity -->|"Approvals"| API
  QFFIdentity -->|"Access Control"| API
  MissingInfo -->|"Knowledge gaps"| API
  MissingInfo -->|"Answers"| API
  IDT -->|"Read: Identity + Input Data<br/>Write: Input Records"| API
  IDT -->|"Read: Access Records"| API
  API -->|"Fixture identity and preference"| Matcher
  QFFViz -->|"Identity<br/>(read-only)"| API
  Dashboard -->|"Identity"| API
  Dashboard -->|"Knowledge gaps"| API
  API -->|"Buddy message"| LLM
  API -->|"Preference proposals"| LLM
```

| User type | System component | Business Outcome |
| --- | --- | --- |
| Identity user | QFFIdentity | **Manage profile.** View, create, or delete a profile to act as a person. |
| Identity user | QFFIdentity | **Edit personal details.** Change or add name, age, gender, location, occupation, summary, and custom fields. |
| Identity user | QFFIdentity | **Manage preferences.** Add, search, edit and delete preferences and the contexts they apply in. |
| Identity user | QFFIdentity | **Manage contacts.** Create, view, and edit personal notes about other people. |
| Identity user | QFFIdentity | **Interact with Buddy.** Chat, write diary entries, ask for reply suggestions, review and approve proposals, or delete conversations. |
| Identity user | QFFIdentity | **Control external access.** Grant or revoke which external parties can access their digital twin and what fields are visible. |
| Identity user | Missing Info | **Answer knowledge gaps.** Review questions that agents could not answer from this identity's information; provide answers with optional Buddy assistance. |
| Analyst (using synthetic data) | QFFViz | **Analyze identities.** View fixture profiles and their properties for analysis purposes. Read-only access. |
| External party (analyst, service, individual) | IDT Public API | **Interact with identity's public face.** Query digital twin, view analytical insights, provide observations or input (per access record). |
| Dashboard operator | Dashboard | **Configure agent scenarios.** Select identities for agents to use, then start a run. Agents read their identity and record inputs. |

| Source | Target | Information Asset |
| --- | --- | --- |
| QFFIdentity | Identity Repository | Identity (user profile: name, age, gender, location, occupation, summary, custom fields) |
| QFFIdentity | Identity Repository | Preference (setting, applicable context, revision state) |
| QFFIdentity | Identity Repository | Contact knowledge (the current user's notes and preferences recorded about another person) |
| QFFIdentity | Identity Repository | Buddy conversation (chat, diary entries, approval decisions) |
| QFFIdentity | Identity Repository | Approval decision (accepted or rejected proposal for preference, profile field, contact) |
| QFFIdentity | Identity Repository | Analyst Access Record (who can access this identity's public face and what fields) |
| QFFViz | Identity Repository | Identity (read-only; for analytics) |
| Identity Repository | Matcher service | Fixture identity and preference |
| Missing Info | Identity Repository | Missing Info question (unanswered gap from agent execution) |
| Missing Info | Identity Repository | Missing Info answer (user-provided response to a knowledge gap) |
| IDT Public API | Identity Repository | Identity (read-only) |
| IDT Public API | Identity Repository | Input data record (read-only) |
| IDT Public API | Identity Repository | Analyst Access Record (for authorization checks) |
| IDT Public API | Identity Repository | Input data record (observations, measurements, events from external parties) |
| Dashboard | Identity Repository | Identity (agent's configured profile) |
| Dashboard | Identity Repository | Input record (agent-observed or recorded input about the identity) |
| Dashboard | Identity Repository | Missing Info question (gap to record from agent execution) |
| Identity Repository | LLM Provider | Buddy message (conversation request for reply or guidance) |
| Identity Repository | LLM Provider | Preference proposal (AI-generated suggestions for preferences or profile updates) |


Practical recommendations remain part of Buddy conversation, distinct from profile-change proposals. Buddy considers the current request and constraints before saved interests or goals. Recommendation replies can receive **Another suggestion** or **Not for now** feedback, saved within the current conversation. These actions never approve or create profile changes; ordinary later proposals still require owner review. This local workflow does not depend on IDT, Offers, Expert services or production authentication.
