# Dashboard viewer business context

```mermaid
flowchart LR
  Operator["Dashboard operator<br/>admin"]
  Human["Human participant"]

  subgraph Dashboard["Dashboard domain"]
    UI["Dashboard viewer<br/>Browser UI"]
    Server["Dashboard server<br/>viewer/server.mts"]
    Harness["Agent Chat harness<br/>agentChat.run.mts"]
    Files["Run files and memory<br/>runs/, participants/"]
    Activity["Activity LanceDB"]
  end

  subgraph Quest["Quest domain"]
    QuestUI["Quest UI<br/>module/questUi"]
    Q3["Q3 backend<br/>in-process handlers + Table repository"]
    Q3API["Q3 Functions host"]
    Storage["Table Storage<br/>Azure or Azurite"]
  end

  QFF["QFF domain<br/>Identity Repository API"]
  LLM["Configured LLM provider"]

  Operator -->|"Watch runs, start a run, chat"| UI
  Human -->|"Join a run, answer questions"| QuestUI
  UI -->|"Same-origin HTTP/JSON"| Server
  QuestUI -->|"/api/join"| Server
  QuestUI -->|"Authenticated HTTP"| Q3API
  Server -->|"Start run with per-agent credentials; live chat"| Harness
  Harness -->|"/api/agent operations"| Server
  Server -->|"Quest operations and reads"| Q3
  Q3 --> Storage
  Q3API --> Storage
  QFF -->|"Identity and Missing Info history"| Server
  Server -->|"Original Missing Info request"| QFF
  QFF -->|"Saved Missing Info request and preparation status"| Server
  UI -->|"Question for a person's digital twin"| Server
  Server -->|"Verified reply or knowledge-gap acknowledgement"| UI
  Server -->|"Identity-owned Missing Info history"| UI
  Harness -->|"Write log, report, memory"| Files
  Server -->|"Write identity snapshot; read files"| Files
  Harness -->|"Write events"| Activity
  Server -->|"Read events"| Activity
  Harness -->|"Agent steps, judge"| LLM
  Server -->|"Results, agent and Referee chat"| LLM
```

| User type | System component | Interaction Description |
| --- | --- | --- |
| Dashboard operator (admin) | Dashboard viewer | View configured agents, runs, Activity, questions, answers, friend network and judge results; start a new run. |
| Dashboard operator (admin) | Dashboard viewer | Chat with a live agent during a run, with the results assistant or an agent after a run, and with Referee Chat for administrative analysis. |
| Dashboard operator (admin) | Referee Chat | Choose a saved run or all-run evidence scope for investigation. The run selector is available only in Referee Chat. |
| Dashboard operator (admin) | Agent Chat | Converse with a person's digital twin using confirmed information. Receive an honest acknowledgement when personal knowledge is missing, with the question recorded for that person to clarify later. |
| Dashboard operator (admin) | Missing Info | See whose knowledge gaps have been saved, what information is missing and why it was needed in one statement from the digital twin's perspective. Filter by identity, inspect the original and rewritten question, and check answer and preparation status. |
| Human participant | Quest UI | Join the next or active run, then create, share and answer questions as a normal Quest user. |

| Source | Target | Interaction Description |
| --- | --- | --- |
| Dashboard viewer | Dashboard server | Poll run state, runs, Activity, log, report, network, agents and questions once a second; start a run; send chat messages. Mutations require the same origin. |
| Quest UI | Dashboard server | Register a human participant through `/api/join`. Only the Quest UI origins on port 5186 are accepted. |
| Quest UI | Q3 Functions host | Send authenticated question, share and answer requests. These do not pass through Dashboard. |
| Dashboard server | Agent Chat harness | Start the harness as a child process with temporary per-agent execution credentials; forward live chat to the selected agent. |
| Agent Chat harness | Dashboard server | Send each agent step as an `/api/agent` operation. Dashboard checks the credentials, allowed operations and write budgets. |
| Dashboard server | Q3 backend | Call Quest handlers and the Table repository in-process for agent operations and viewer reads of questions, answers and friends. |
| Q3 backend | Table Storage | Read and write profiles, questions, answers, shares and friends. |
| Q3 Functions host | Table Storage | Read and write the same configured database for human requests. |
| QFF Identity Repository API | Dashboard server | Identity (configured agent profile for cards and run snapshots) |
| QFF Identity Repository API | Dashboard server | Missing Info history (previously recorded knowledge gaps for that identity) |
| QFF Identity Repository API | Dashboard server | Preparation status (ready, pending or requiring a retry for a saved question) |
| Dashboard server | Dashboard viewer | Identity-owned Missing Info history (owner, missing information, reason, original question, Buddy wording, added time and answer status) |
| Dashboard server | QFF Identity Repository API | Original Missing Info request (the unanswered Quest question, description of the knowledge gap and reason for the agent's configured identity) |
| Dashboard viewer | Dashboard server | Digital twin question (the user's message addressed to the selected person's representative) |
| Dashboard server | QFF Identity Repository API | Chat knowledge gap (original unanswered message, missing information, reason and conversation provenance, owned by the represented person) |
| Dashboard server | Dashboard viewer | Verified reply (supported personal information or a non-personal response) |
| Dashboard server | Dashboard viewer | Knowledge-gap acknowledgement (what remains unknown and whether it was saved) |
| Agent Chat harness | Activity LanceDB | Write agent, question and run events. |
| Dashboard server | Activity LanceDB | Read Activity for the viewer, answers view and Referee Chat. |
| Agent Chat harness | Run files and memory | Write the run log, report and per-identity memory files. |
| Dashboard server | Run files and memory | Write the run identity snapshot; read logs, reports, snapshots and memory. |
| Agent Chat harness | Configured LLM provider | Generate agent steps and judge results. |
| Dashboard server | Configured LLM provider | Answer results chat, post-run agent chat and Referee Chat. |

When an agent records a knowledge gap, Dashboard supplies the original Quest question to the Identity Repository. The repository preserves it and invokes Buddy to prepare a natural question for the identity's user. The user reviews that wording in QFFIdentity's Missing Info view and can discuss it with Buddy. The request remains recorded if preparation fails, so it can be retried without losing the gap. User approval governs any proposed personal knowledge; this workflow does not automatically answer the earlier Quest question.

See the [Identity Repository context](../../QFF/IdentityRepository/business-context.md) and [QFFIdentity context](../../QFF/QFFIdentity/business-context.md) for question preparation, user review and ownership.

The Dashboard Missing Info view shows current saved history across runs for its configured identities or selected run's identities. It does not imply that every displayed question was added during that run. It is a read-only operator view; answering questions and approving personal knowledge remain responsibilities of QFFIdentity and Buddy.

Agents represent people as digital twins; they are not those people and must not invent lived experiences, preferences or opinions. Both automated answers and agent Chat use confirmed personal knowledge, evidence validation and a separate review of proposed supported answers. General Chat replies also receive review to prevent unsupported personal claims from being labelled general. Known private information is withheld. Model failures and unverified candidates are not treated as new personal facts or automatically recorded as gaps. Chat gaps follow the same owner-specific question-preparation workflow as automated gaps, without creating a Quest question. Save acknowledgements reflect the repository result.

Question options, examples and run-progress targets never supply evidence or require an answer when knowledge is missing. The shared agent rules describe the represented person's recorded profile, not the agent's own life. Unknown personal information follows Missing Info; a known answer may use a new short option only when confirmed facts support it. Fixture mode remains the development boundary; this workflow does not require implementing production login, IDT or Expert services.
