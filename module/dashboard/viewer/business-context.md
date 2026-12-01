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
  Server -->|"Read identities; read/record Missing Info"| QFF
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
| Dashboard server | QFF Identity Repository API | Read the configured `AGENTS` identities for agent cards and run snapshots; read and record each agent's Missing Info. |
| Agent Chat harness | Activity LanceDB | Write agent, question and run events. |
| Dashboard server | Activity LanceDB | Read Activity for the viewer, answers view and Referee Chat. |
| Agent Chat harness | Run files and memory | Write the run log, report and per-identity memory files. |
| Dashboard server | Run files and memory | Write the run identity snapshot; read logs, reports, snapshots and memory. |
| Agent Chat harness | Configured LLM provider | Generate agent steps and judge results. |
| Dashboard server | Configured LLM provider | Answer results chat, post-run agent chat and Referee Chat. |
