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
    API["Identity Repository API<br/>Azure Functions, local fixture mode"]
    Files["Identity fixture files<br/>Identities/{id}/"]
  end

  LLM["Configured LLM provider<br/>OpenAI-compatible"]

  User -->|"Select or manage profile"| QFFIdentity
  User -->|"Edit own details"| QFFIdentity
  User -->|"Manage preferences"| QFFIdentity
  User -->|"Manage contacts"| QFFIdentity
  User -->|"Chat or write diary with Buddy"| QFFIdentity
  User -->|"Decide on recommendations"| QFFIdentity
  User -->|"Answer Missing Info"| QFFIdentity
  Analyst -->|"View profiles"| QFFViz
  Operator -->|"Start a run"| Dashboard

  QFFIdentity -->|"Read profile"| API
  QFFIdentity -->|"Update identity fields"| API
  QFFIdentity -->|"Add preference"| API
  QFFIdentity -->|"Create contact"| API
  QFFIdentity -->|"Send Buddy message"| API
  QFFIdentity -->|"Approve recommendation"| API
  QFFIdentity -->|"List Missing Info questions"| API
  QFFIdentity -.->|"..."| API
  QFFViz -->|"List profiles"| API
  QFFViz -->|"Read profile"| API
  Dashboard -->|"Read identity"| API
  Dashboard -->|"Read Missing Info history"| API
  Dashboard -->|"Record Missing Info"| API
  API -->|"Read and write identity files"| Files
  API -->|"Generate Buddy reply and proposals"| LLM
  API -->|"Regroup Missing Info"| LLM
```

| User type | System component | Interaction Description |
| --- | --- | --- |
| Identity user | QFFIdentity | **Select or manage profile.** Choose which fixture profile to act as, create a new profile, or delete one. |
| Identity user | QFFIdentity | **Edit own details.** Change name, age, gender, location, occupation, summary and custom details. |
| Identity user | QFFIdentity | **Manage preferences.** Add, search, edit and delete preferences and the contexts they apply to. |
| Identity user | QFFIdentity | **Manage contacts.** Create, view and edit their own notes about other people. |
| Identity user | QFFIdentity | **Chat or write diary with Buddy.** Chat, write dated diary entries, ask for a better reply, and delete conversations. |
| Identity user | QFFIdentity | **Decide on recommendations.** Review, edit, approve, archive or restore Buddy proposals for preferences, profile details, new contacts and contact details. Nothing is saved without approval. |
| Identity user | QFFIdentity | **Answer Missing Info.** Search and filter questions that agents could not answer, then answer one with Buddy. |
| Analyst using synthetic data | QFFViz | **View profiles.** View fixture profiles for analysis. Read only. |
| Dashboard operator | Dashboard | **Start a run.** Start a run with the configured identities. Agents read their own identity and record Missing Info. |

| Source | Target | Interaction Description |
| --- | --- | --- |
| QFFIdentity | Identity Repository API | **List profiles.** Get the profile IDs for the profile selector (`GET /v1/profiles`). |
| QFFIdentity | Identity Repository API | **Read profile.** Get the identity, preferences, relations and contexts with their revisions (`GET /v1/profiles/{id}`). |
| QFFIdentity | Identity Repository API | **Create profile.** Create a profile with an ID and name, and no preferences or relations (`POST /v1/profiles`). |
| QFFIdentity | Identity Repository API | **Delete profile.** Remove the whole identity folder, including contacts, Buddy history and Missing Info. Requires the whole-profile revision (`DELETE /v1/profiles/{id}`). |
| QFFIdentity | Identity Repository API | **Update identity fields.** Save name, age, gender, location, occupation, summary and custom details (`PATCH /v1/profiles/{id}/identity`). |
| QFFIdentity | Identity Repository API | **Add preference.** Save a new preference. A similar existing preference returns 409 until the user confirms it is separate (`POST /v1/profiles/{id}/preferences`). |
| QFFIdentity | Identity Repository API | **Edit preference.** Save changes to one preference (`PUT /v1/profiles/{id}/preferences/{preferenceId}`). |
| QFFIdentity | Identity Repository API | **Delete preference.** Remove one preference (`DELETE /v1/profiles/{id}/preferences/{preferenceId}`). |
| QFFIdentity | Identity Repository API | **List contacts.** Get the user's contacts (`GET /v1/profiles/{id}/contacts`). |
| QFFIdentity | Identity Repository API | **Create contact.** Create a contact from a name. The contact ID is derived from the name (`POST /v1/profiles/{id}/contacts`). |
| QFFIdentity | Identity Repository API | **Read contact.** Get one contact (`GET /v1/profiles/{id}/contacts/{contactId}`). |
| QFFIdentity | Identity Repository API | **Update contact.** Save a contact's name, age, gender, location, occupation or summary. Contacts cannot be deleted individually (`PATCH /v1/profiles/{id}/contacts/{contactId}`). |
| QFFIdentity | Identity Repository API | **Check Buddy availability.** Find out whether the AI connection is configured (`GET /v1/ai-assistance`). |
| QFFIdentity | Identity Repository API | **Read Buddy memory.** Get saved conversations, recommendations and archive (`GET /v1/profiles/{id}/buddy/memory`). |
| QFFIdentity | Identity Repository API | **Send Buddy message.** Send a chat message, diary entry, reply feedback or rewrite request. The message is saved before the AI call; a retry with the same request ID returns the same result; one reply runs at a time per profile (`POST /v1/profiles/{id}/buddy/messages`). |
| QFFIdentity | Identity Repository API | **Answer Missing Info with Buddy.** Start a Missing Info conversation for a selected question. Questions Buddy asks are marked as asked (`POST /v1/profiles/{id}/buddy/messages` with `purpose: missing_info`). |
| QFFIdentity | Identity Repository API | **Review recommendation.** Refresh a pending proposal against the current saved values before approval (`POST .../buddy/proposals/{proposalId}/review`). |
| QFFIdentity | Identity Repository API | **Approve recommendation.** Save the approved preference (for the user or a contact), profile field, new contact or contact field. Missing Info is then regrouped; the approval stays saved if that step fails (`POST /v1/profiles/{id}/buddy/approvals`). |
| QFFIdentity | Identity Repository API | **Archive recommendation.** Move a pending proposal to the archive (`POST .../buddy/proposals/{proposalId}/archive`). |
| QFFIdentity | Identity Repository API | **Restore recommendation.** Move an archived proposal back to pending (`POST .../buddy/proposals/{proposalId}/restore`). |
| QFFIdentity | Identity Repository API | **Delete conversation.** Remove one conversation's messages. Approved changes stay in the profile (`DELETE /v1/profiles/{id}/buddy/conversations/{conversationId}`). |
| QFFIdentity | Identity Repository API | **List Missing Info questions.** Search, filter by answered or unanswered, sort and page through questions (`GET /v1/profiles/{id}/missing-info/questions`). |
| QFFIdentity | Identity Repository API | **Check health.** Show API status in the status bar. Works outside fixture mode (`GET /v1/health`). |
| QFFViz | Identity Repository API | **List profiles.** Get all fixture profile IDs (`GET /v1/profiles`). |
| QFFViz | Identity Repository API | **Read profile.** Get each profile for the analysis views. Legacy saves are disabled (`GET /v1/profiles/{id}`). |
| Dashboard server | Identity Repository API | **Read identity.** Get each configured `AGENTS` identity for agent cards and the run snapshot (`GET /v1/profiles/{id}`). |
| Dashboard server | Identity Repository API | **Read Missing Info history.** Get questions already recorded for an agent, so they are not answered automatically (`GET /v1/profiles/{id}/missing-info`). |
| Dashboard server | Identity Repository API | **Record Missing Info.** Save a received Quest question that the agent could not answer from its identity (`POST /v1/profiles/{id}/missing-info`). |
| Identity Repository API | Identity fixture files | **Read and write identity files.** Per-identity JSON files (identity, properties, relations, test-context, buddy, buddy-archive, missing-info) and `contacts/`. Writes use file locks, atomic replacement and revision checks: missing revision 428, stale revision 412, concurrent write 409. |
| Identity Repository API | Configured LLM provider | **Generate Buddy reply and proposals.** Produce the reply plus proposed preferences, profile updates, contact updates and new contacts. Only when `QFF_AI_MODE=live`; otherwise 503. |
| Identity Repository API | Configured LLM provider | **Regroup Missing Info.** Group and prioritise Missing Info questions after each approval. |
