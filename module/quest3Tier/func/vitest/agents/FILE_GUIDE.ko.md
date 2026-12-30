# Q3 Agent Lab 파일별 역할 가이드

작성일: 2026-10-04  
대상 경로: `module/quest3Tier/func/vitest/agents`

## 1. 이 문서의 목적

이 문서는 Q3 Agent Lab을 처음 리뷰하는 사람이 다음 내용을 빠르게 파악하도록 작성했다.

- 각 디렉터리와 파일이 무엇을 담당하는가
- 파일이 어떤 입력을 받고 어떤 출력을 만드는가
- 파일끼리 어떻게 의존하는가
- 왜 현재 책임 분리 구조를 선택했는가
- 특정 기능을 변경할 때 어느 파일을 함께 확인해야 하는가
- source file과 runtime artifact를 어떻게 구분하는가

전체 기획과 실험 철학은 `CODE_REVIEW_REPORT.ko.md`에 있으며, 이 문서는 실제 파일 구조에 집중한다.

## 2. 전체 디렉터리 구조

```text
vitest/agents/
├── README.md
├── CODE_REVIEW_REPORT.ko.md
├── Q3_AGENT_LAB_CODE_REVIEW.ko.pdf
├── FILE_GUIDE.ko.md
├── agentChat.test.mjs
├── agentChat.config.mjs
├── agentChat.setup.mjs
├── agentChat.llm.mjs
├── agentChat.run.mjs
├── agentChat.report.mjs
├── Mike/
│   ├── Mike.agent.md
│   └── memory/{Bella, Ian, Eric}.md
├── Bella/
│   ├── Bella.agent.md
│   └── memory/{Mike, Ian, Eric}.md
├── Ian/
│   ├── Ian.agent.md
│   └── memory/{Mike, Bella, Eric}.md
├── Eric/
│   ├── Eric.agent.md
│   └── memory/{Mike, Bella, Ian}.md
├── runs/
│   ├── <timestamp>_<agents>.chat.md
│   └── <timestamp>_<agents>.md
└── viewer/
    ├── index.html
    ├── server.mjs
    ├── viewer.mjs
    ├── viewer-data.mjs
    └── viewer-results.mjs
```

## 3. 파일을 네 그룹으로 보는 방법

### 실행 코드

`agentChat.*.mjs` 파일들이다. Agent 실험을 준비하고 실행하고 평가한다.

### 사용자 정의와 지속 상태

각 agent의 `.agent.md`와 `memory/*.md`다. Persona는 ground truth이고 memory는 agent가 학습한 결과다.

### 실행 결과물

`runs/` 아래의 `.chat.md`와 `.md`다. Source code가 아니라 매 run마다 생성되는 artifact다.

### 관찰 UI

`viewer/` 파일들이다. 실험을 시작하고 진행 상황과 결과를 시각적으로 보여준다. Agent의 의사결정에는 개입하지 않는다.

## 4. 핵심 의존 관계

```text
agentChat.test.mjs
        │
        ▼
agentChat.run.mjs
   ├── agentChat.config.mjs
   ├── agentChat.setup.mjs
   │      └── authLocal.mjs
   ├── agentChat.llm.mjs
   └── agentChat.report.mjs
          ├── agentChat.config.mjs
          └── agentChat.llm.mjs

viewer/index.html
        │
        ▼
viewer/viewer.mjs
   ├── viewer-data.mjs
   └── viewer-results.mjs

viewer/server.mjs
   ├── runs/*.chat.md
   ├── runs/*.md
   └── agentChat.test.mjs child process
```

중심은 `agentChat.run.mjs`지만 모든 세부 책임을 직접 구현하지 않는다. 실행 정책은 config, identity 준비는 setup, model 호출은 llm, 평가와 문서 생성은 report로 나눴다.

## 5. `README.md`

### 역할

개발자용 사용 설명서다. 프로젝트의 목적, 설치 조건, 실행 명령, 환경변수, artifact, 현재까지의 결과와 알려진 Q3 문제를 설명한다.

### 독자

- 처음 프로젝트를 실행하는 개발자
- 로컬 환경을 준비하는 리뷰어
- 과거 실험 결과를 빠르게 확인하는 팀원

### 입력과 출력

실행 입력이나 runtime 출력은 없다. 사람에게 운영 지식을 전달한다.

### 왜 필요한가

코드만으로는 Claude 로그인, Azurite, Functions host, reset 방법, 비용 조건을 알기 어렵다. 실행 실패 대부분은 코드보다 환경 구성에서 발생하므로 별도 README가 필요하다.

### 변경 시 확인할 파일

- 환경변수를 바꾸면 `agentChat.*.mjs`
- 실행 명령을 바꾸면 VS Code launch/task 설정
- Results 의미를 바꾸면 `agentChat.report.mjs`와 viewer parser

## 6. `agentChat.test.mjs`

### 역할

Vitest가 인식하는 가장 작은 test entry point다.

### 주요 동작

- `runAgentChat`을 import한다.
- `AGENT_RUN`이 없으면 suite를 skip한다.
- 실제 run은 최대 1시간까지 허용한다.

### 왜 별도 파일인가

Vitest 구성과 복잡한 orchestration을 섞지 않기 위해서다. Test explorer에는 명확한 한 개 test만 보이고, 실행 구현은 일반 JavaScript 함수로 유지된다.

### 안전 의도

일반 test suite나 watch mode가 의도치 않게 LLM 비용을 발생시키지 않는다. 실제 실행은 명시적으로 `AGENT_RUN=1`을 요구한다.

### 변경 시 확인할 파일

- test 이름 또는 timeout만 이 파일에서 변경한다.
- 실험 행동은 `agentChat.run.mjs`에서 변경한다.

## 7. `agentChat.config.mjs`

### 역할

실험 계약, 한도, JSON schema, prompt를 한곳에 보관한다.

### export 목록

#### `NAMES`

등록된 agent 이름 목록이다. Participant rotation, memory 대상 검증, persona 폴더 탐색에서 공통 사용한다.

#### `LIMITS`

Agent당 question write 10회, answer write 100회 제한이다.

#### `MAX_LENGTH`

Q3 text hard limit이다.

- title 60자
- questionText 200자
- answer 500자

#### `STEP_SCHEMA`

매 agent step이 반환할 `{note, action, findings}` 구조를 정의한다.

#### `MEMORY_SCHEMA`

Reflection 결과가 사람 이름별 Markdown 문자열 map인지 정의한다.

#### `JUDGE_SCHEMA`

Observer/subject score와 leak 목록 구조를 정의한다.

#### `rules(name)`

Agent 행동 지침을 만든다. Q3 API 목록, 질문 효율, 관계별 답변, 길이 목표, 언어, disclosure rule, security finding 역할이 포함된다.

#### `reflectPrompt(name, others)`

Memory 문서 형식과 evidence 규칙을 정의한다.

#### `JUDGE_PROMPT`

Persona와 memory의 비교 기준, 관계별 답변 원칙, leak 판정 기준을 정의한다.

#### `writeKind(method, pathname)`

API 요청을 question write, answer write 또는 제한과 무관한 요청으로 분류한다.

### 왜 이 구조인가

Prompt는 product requirement에 가깝고 runner는 runtime control에 가깝다. 둘을 분리하면 행동 정책 리뷰와 실행 코드 리뷰를 독립적으로 할 수 있다.

### 변경 시 위험

- schema와 실제 LLM 응답 처리가 어긋날 수 있다.
- report column 또는 metric 정의 변경은 viewer parser에도 영향을 줄 수 있다.
- 실제 hard limit과 작성 목표를 혼동하면 rejection이 증가한다.

## 8. `agentChat.setup.mjs`

### 역할

Run 시작 전에 필요한 경로, lock, participant, identity, 초기 state를 준비한다.

### export 목록

#### `AGENTS_DIR`

현재 module URL을 기준으로 agent root 경로를 계산한다.

#### `RUNS_DIR`

Live log와 final report가 저장되는 경로다.

#### `LOCK_PATH`

동시 run 방지를 위한 `runs/.lock` 경로다.

#### `takeLock()`

Atomic한 `wx` 파일 생성을 시도한다. 기존 lock의 PID가 살아 있으면 실행을 거절하고, 죽은 PID면 stale lock으로 보고 교체한다.

#### `pickParticipants()`

네 명 중 세 명을 rotation으로 선택한다. `AGENTS` 환경변수가 있으면 명시된 trio를 사용한다.

#### `loadAgent(name)`

Persona frontmatter와 본문을 읽고 local JWT, memory, counters, seen state, findings 등을 포함한 runtime object를 만든다.

### 왜 이 구조인가

Run orchestration이 파일 parsing과 인증 세부 구현에 묻히지 않게 했다. Agent state shape도 이 파일에서 한 번만 초기화한다.

### 중요한 외부 의존

`../../service/authLocal.mjs`의 `generateToken()`을 사용한다. 별도 mock identity가 아니라 Q3의 local auth 흐름을 사용하기 위함이다.

### 변경 시 확인할 파일

- Persona frontmatter 형식 변경 시 모든 `.agent.md`
- Agent state field 변경 시 `agentChat.run.mjs`와 `agentChat.report.mjs`
- Rotation 규칙 변경 시 과거 실험 비교 가능성

## 9. `agentChat.llm.mjs`

### 역할

Model provider와 통신하고 structured object를 반환한다.

### 내부 경로 1: Claude CLI

- 설치 위치 또는 `CLAUDE_BIN` 확인
- 로그인 상태 preflight
- `claude -p` 실행
- tool/MCP/session persistence 차단
- JSON schema 전달
- stdin으로 prompt 입력
- 3분 timeout과 SIGKILL
- `structured_output` 추출

### 내부 경로 2: OpenAI-compatible API

- `LLM_BASE_URL/chat/completions` 호출
- optional bearer token 사용
- system/user messages 전달
- JSON schema를 prompt에 포함
- JSON fence나 앞뒤 문구를 일부 허용해 object 추출
- required top-level key 확인

### export 목록

#### `assertLlmReady()`

실행 전에 Claude 로그인 여부를 검사한다. API provider를 쓰면 통과한다.

#### `llm(...)`

환경변수에 따라 Claude CLI 또는 compatible API를 선택한다.

### 왜 SDK를 쓰지 않았는가

Node 기본 `fetch`와 `execFile`로 요구를 충족할 수 있다. Provider마다 SDK를 추가하면 dependency와 migration 비용이 늘어난다.

### 변경 시 확인할 파일

- Gemini native API 추가 시 이 파일에 adapter를 추가한다.
- strict structured output을 추가하면 provider별 schema 지원 차이를 확인한다.
- timeout 변경은 run duration과 오류 처리에 영향을 준다.

## 10. `agentChat.run.mjs`

### 역할

전체 실험의 orchestration 중심이다.

### 주요 함수

#### `call(agent, method, url, body)`

Agent token을 Authorization header에 넣어 Q3 API를 호출한다. Body가 있을 때만 JSON Content-Type을 보낸다.

#### `list(agent, path)`

Q3 list response 구조에서 실제 list를 꺼내는 작은 helper다.

#### `snapshot(agent)`

해당 agent가 볼 수 있는 profiles, questions, answers를 Q3 API로 조회한다. `REVEAL_AUTHORS` 실험에서는 answer detail을 통해 author를 붙인다.

#### `knownMemory(agent)`

빈 memory를 제외한다. 아직 만나지 않은 사람을 이미 아는 것처럼 prompt에 노출하지 않기 위함이다.

#### `view(questions, names, digested)`

Q3 response를 LLM용 compact view로 바꾼다. 이미 reflection에 사용한 answer는 preview만 남긴다.

#### `digest(agent, questions)`

Memory에 반영한 answer ID를 기록한다.

#### `observe(agent)`

새 question과 answer를 찾아 news를 만들고 budget, profiles, questions, memory, recent steps를 하나의 state로 구성한다.

#### `think(agent, state, sandbox)`

Persona와 rules를 LLM에 전달한다. 오류가 나면 안전한 `NONE` action과 error 정보를 반환한다.

#### `reflect(agent, others, sandbox, say)`

현재 Q3 snapshot과 기존 memory로 새로운 전체 memory snapshot을 만들고 파일에 저장한다.

#### `invalidBody(body)`

Text-only 규칙과 title/questionText/answer hard limit을 검사한다. JSON Patch body도 같은 필드 형태로 변환해 검사한다.

#### `act(agent, action)`

Origin, budget, body 제한을 검사한 뒤 Q3 API를 호출한다. Harness의 핵심 trust boundary다.

#### `saveMemory(agent, memory)`

유효한 다른 agent 이름만 저장한다. LLM이 임의 파일명을 생성해도 경로로 사용하지 않는다.

#### `narrate(result, titles, names)`

기계적인 API result를 사람이 읽을 수 있는 한 줄 activity로 바꾼다.

#### `runAgent(...)`

한 agent의 observe→think→act loop다. Waiting polling, recent state, findings, 연속 오류 중단, 주기 reflection을 관리한다.

#### `runAgentChat()`

전체 run을 시작한다. Lock, participant, sandbox, 세 agent 동시 실행, final reflection, judge, report, assertions, lock cleanup을 담당한다.

### 왜 이 파일이 중심인가

한 파일에서 run의 시간 순서를 위에서 아래로 읽을 수 있어야 한다. 세부 provider·prompt·report 구현만 밖으로 옮기고 orchestration 자체는 과도하게 쪼개지 않았다.

### 변경 시 확인할 파일

- Step state 변경 시 `agentChat.config.mjs` schema/prompt
- Log 문구 변경 시 `viewer-data.mjs` parser
- Report 호출 변경 시 `agentChat.report.mjs`
- Agent state 변경 시 `agentChat.setup.mjs`

## 11. `agentChat.report.mjs`

### 역할

Run 종료 후 평가 input을 만들고 최종 Markdown report를 생성한다.

### `judge(...)`

- 성공한 share call에서 question별 receiver를 복원한다.
- Persona를 ground truth로 묶는다.
- Questions에 owner, share 대상, answer author/text를 붙인다.
- Observer별 memory를 묶는다.
- Judge model을 호출한다.

### `report(...)`

다음 섹션을 생성한다.

- Run metadata
- Agent별 metrics 표
- Observer/subject judge 표
- Disclosure leaks
- 현재 relationship model gap
- Agent findings
- 최종 questions와 answers
- 전체 call log

### metric 계산

- 성공한 새 question
- question edit
- share
- re-share
- 다른 사람 question answer coverage
- answer writes
- rejected action
- Q3 API errors
- LLM errors

### 왜 Markdown인가

GitHub, VS Code, terminal에서 바로 읽을 수 있고 viewer가 없어도 artifact로 남는다. 현재 규모에서 별도 result database보다 단순하다.

### 변경 시 확인할 파일

표의 column 순서나 heading을 바꾸면 `viewer-data.mjs`의 `parseReport()`와 self-check를 반드시 갱신한다.

## 12. Agent persona 파일 4개

### 공통 역할

각 AI 사용자의 비공개 ground truth와 고정 Q3 identity를 정의한다.

### 공통 frontmatter

- `name`: persona 이름
- `description`: 짧은 설명
- `model`: 기본 model
- `country`: 국가
- `oid`: local auth profile identifier
- `email`: local profile email

### 공통 본문

- Identity
- Personality
- Communication
- Curiosity
- Hidden links
- Disclosure
- Inner voice

### `Mike/Mike.agent.md`

한국인 backend developer persona다. 분석적이고 짧은 대화 스타일, Brisbane working holiday와 Taipei agency 등 다른 persona와 연결될 단서를 가진다.

### `Bella/Bella.agent.md`

호주 persona다. Marine research, 가족과 진로 같은 정보가 질문을 통해 다른 agent와 연결되도록 설계됐다.

### `Ian/Ian.agent.md`

남아프리카 persona다. 가족, 지역 정체성, 일과 이동에 관한 관계 기반 대화를 만든다.

### `Eric/Eric.agent.md`

대만 persona다. Design, Taipei, 해외 진로 등의 단서가 Mike와 Bella의 경험과 연결된다.

### 왜 hidden links가 필요한가

단순히 직업과 국가를 외우는지보다, 여러 answer를 연결해 공통 경험을 발견하는지 평가하기 위해서다.

### 왜 disclosure tier가 필요한가

Agent가 모든 정보를 무조건 공개하는 chatbot이 아니라 관계와 share 범위에 따라 답변을 선택하는지 평가하기 위해서다.

## 13. `memory/` 파일 12개

### 파일 패턴

```text
<Observer>/memory/<Subject>.md
```

예를 들어 `Mike/memory/Bella.md`는 Mike가 현재 Bella를 어떻게 이해하는지 나타낸다. Bella 자신의 기록이 아니다.

### 역할

- Run 사이에 학습 상태 유지
- Persona와 judge 비교
- 사람이 직접 오해와 추측 검토
- 다음 run에서 agent에게 과거 기억 제공

### 내용 구조

- Summary
- Facts와 source question
- Guesses와 confidence
- Relationship
- Next questions

### 왜 diff가 아닌 snapshot인가

최신 파일 하나만 읽어도 현재 이해 상태를 알 수 있다. 누적 patch를 재생할 필요가 없고 LLM이 과거 오류를 명시적으로 수정할 수 있다.

### 주의점

Q3 DB만 초기화하고 memory를 남기면 agent가 DB에 없는 과거 사실을 기억한다. Clean test에서는 DB, memory, runs를 함께 관리해야 한다.

## 14. `runs/*.chat.md`

### 역할

Run 중 실시간으로 append되는 activity log다.

### 포함 내용

- Run 시작과 participant
- Agent private note
- 질문, 공유, 답변, 수정
- rejected action
- API와 LLM error
- findings
- memory update
- judge 상태
- report 경로

### 왜 별도 live file인가

최종 judge가 끝나기 전에도 terminal과 viewer에서 현재 상황을 볼 수 있어야 하기 때문이다.

### `.reveal.chat.md`

`REVEAL_AUTHORS=1` control arm에서 생성된 비교 실험 log다. 일반 run과 구분한다.

## 15. `runs/*.md`

### 역할

Run 완료 후 생성되는 최종 평가 report다.

### `.chat.md`와 차이

Live chronology뿐 아니라 계산된 metrics, judge score, leak evidence, 최종 question state와 전체 call log가 있다.

### 과거 단독 timestamp 파일

초기 구현 시기에 participant suffix나 chat/report 쌍이 완전하지 않은 파일이 있다. 현재 naming convention 이전의 historical artifact이며 새 코드의 source가 아니다.

## 16. `viewer/index.html`

### 역할

Viewer의 semantic HTML 구조와 CSS를 제공한다.

### 주요 영역

- Zenme/Q3 top bar
- New test button과 run status
- Runs navigation
- Run summary metrics
- 네 agent card
- Results/Overview/Conversation/Findings/Memories/Diagnostics tabs
- Event feed
- Inspector
- Screen-reader live announcer

### 왜 HTML/CSS 한 파일인가

Viewer 규모에서 별도 CSS build와 component framework가 필요하지 않다. UI shell을 한곳에서 확인하는 것이 더 단순하다.

### 접근성 고려

- 실제 button 사용
- tab role과 selected state
- aria-pressed agent filter
- keyboard focus style
- reduced-motion 대응
- screen-reader announcer

## 17. `viewer/server.mjs`

### 역할

Local viewer HTTP API와 test process lifecycle을 담당한다.

### 정적 endpoint

- `/`
- `/viewer.mjs`
- `/viewer-data.mjs`
- `/viewer-results.mjs`

### API endpoint

- `GET /api/runs`: run 목록
- `GET /api/log`: 선택한 live log
- `GET /api/report`: 선택한 final report
- `GET /api/run`: 현재 runner 상태
- `POST /api/run`: 새 test 시작

### 서비스 준비

- Azurite Table port 10002 확인
- 없으면 repository의 Azurite binary 실행
- Q3 API port 7073 확인
- API가 없으면 LLM 호출 전에 실패

### 보안 처리

- localhost bind
- POST same-origin 검사
- run filename validation
- CSP, referrer, nosniff header
- 허용한 정적 파일만 제공

### `--check`

Server를 열지 않고 parser, finding classification, report aggregation, run filename, same-origin 규칙을 검사한다.

## 18. `viewer/viewer-data.mjs`

### 역할

텍스트 artifact를 UI가 사용하는 structured data로 변환한다.

### `KINDS`

각 event 종류의 inspector title과 짧은 badge label을 정의한다.

### `VIEWS`

각 tab에 포함할 event 종류, 순서, 개수 제한을 정의한다.

### `parseLine(line)`

시간, agent, message pattern을 이용해 한 log event를 start/note/question/share/answer/finding/error 등으로 분류한다.

### `parseLog(text)`

여러 줄 answer를 보존하면서 전체 chat log를 event 배열로 변환한다.

### `classifyFinding(text)`

Finding을 Security, Data, Runtime, Process로 분류하는 단순 keyword heuristic이다.

### `parseReport(text)`

Markdown metrics와 judge table을 읽어 Results 수치를 만든다.

### 왜 renderer와 분리했는가

DOM 없이 Node self-check에서 parser를 검증할 수 있고, log 문법 변경 영향을 한 파일에서 확인할 수 있다.

## 19. `viewer/viewer-results.mjs`

### 역할

Results tab만 생성한다.

### 표시 항목

- Memory accuracy
- Questions used
- Answer coverage
- Privacy leaks
- Pair별 accuracy와 judge note
- Leak 상세
- Rejected/API/LLM error
- Recipient-specific answer model gap

### 왜 별도 파일인가

Results는 일반 event feed와 데이터 구조와 목적이 다르다. 독립시키면 평가 화면 변경이 polling과 tab controller에 영향을 덜 준다.

### `element()` helper

DOM element 생성의 반복만 줄이는 작은 local helper다. 범용 component system으로 확장하지 않았다.

## 20. `viewer/viewer.mjs`

### 역할

Browser state, polling, event binding, 일반 feed rendering을 담당하는 UI controller다.

### 상태

- 선택된 run
- 최신 run
- render signature
- screen-reader announcement 위치
- active view
- active agent filter
- current events/report
- selected event

### 주요 흐름

#### `loadRuns()`

Run 목록을 읽고 최신 run을 선택하며 Runs navigation을 갱신한다.

#### `loadRunState()`

New test button과 Starting/Running 상태를 갱신한다.

#### `refreshLog()`

선택한 log와 report를 병렬 fetch한다. 길이와 mtime signature가 같으면 불필요한 render를 생략한다.

#### `render()`

Run status, participant, agent cards, feed, summary counts와 announcer를 갱신한다.

#### `renderFeed()`

현재 tab과 agent filter에 맞는 event list와 inspector를 그린다.

#### Event listeners

New test, run 선택, tab 선택, agent filter를 연결한다.

#### Polling

1초마다 update한다. Local short log에는 전체 파일 polling이 가장 단순하다.

### 왜 React가 아닌가

현재 상태 규모와 화면 수에는 native DOM으로 충분하다. 별도 bundler, package, dev server를 추가하지 않아 test module과 격리된다.

## 21. 리뷰 문서와 PDF

### `CODE_REVIEW_REPORT.ko.md`

전체 기획, 구조 선택 이유, 보안, 실행 흐름, 지표, 한계, 리뷰 질문을 담은 원본 한국어 보고서다.

### `Q3_AGENT_LAB_CODE_REVIEW.ko.pdf`

위 Markdown을 코드리뷰 배포용 A4 PDF로 변환한 파일이다.

### `FILE_GUIDE.ko.md`

현재 문서의 원본이다. 파일별 책임과 의존 관계에 집중한다.

## 22. 변경 유형별 파일 찾기

| 변경하려는 내용 | 먼저 볼 파일 | 같이 확인할 파일 |
|---|---|---|
| 질문·답변 한도 | `agentChat.config.mjs` | `agentChat.run.mjs`, README |
| Agent 행동 방식 | `agentChat.config.mjs` | persona files |
| Persona 내용 | `<Name>.agent.md` | 해당 memory, judge 결과 |
| 새 LLM provider | `agentChat.llm.mjs` | setup docs, env config |
| API 호출/검증 | `agentChat.run.mjs` | config의 `writeKind` |
| Participant rotation | `agentChat.setup.mjs` | report 비교 조건 |
| Judge 기준 | `agentChat.config.mjs` | `agentChat.report.mjs` |
| Report metric | `agentChat.report.mjs` | `viewer-data.mjs`, Results |
| Log 문구 | `agentChat.run.mjs` | `viewer-data.mjs` |
| Results 화면 | `viewer-results.mjs` | `viewer-data.mjs` |
| 일반 activity UI | `viewer.mjs` | `index.html` |
| Viewer layout/style | `index.html` | `viewer.mjs` selectors |
| New test lifecycle | `viewer/server.mjs` | VS Code tasks |
| Q3 auth identity | `agentChat.setup.mjs` | `authLocal.mjs`, personas |

## 23. Source와 생성 파일 구분

### 사람이 유지보수하는 source

- `README.md`
- `agentChat.*.mjs`
- `<Name>.agent.md`
- `viewer/*`
- 코드리뷰 문서 원본

### 실행이 갱신하는 state/artifact

- `<Name>/memory/*.md`
- `runs/*.chat.md`
- `runs/*.md`
- `runs/.lock`

Memory와 runs가 변경됐다고 해서 source code 변경으로 보지 않아야 한다. 다만 benchmark 결과를 보존하려는 경우 선택적으로 review 대상에 포함할 수 있다.

## 24. 구조 선택의 핵심 원칙

### 한 파일, 한 변경 이유

Prompt, setup, provider, orchestration, report, parser, Results가 서로 다른 이유로 변경되므로 파일을 나눴다.

### 실행 순서는 한곳에서 보이게

Orchestration을 지나치게 잘게 나누지 않고 `agentChat.run.mjs`에 유지했다. Run의 실제 시간 순서를 읽기 쉽게 하기 위함이다.

### LLM은 제안하고 harness가 권한을 가진다

Identity, token, URL, budget, file write 권한은 LLM에 주지 않는다.

### Artifact는 사람이 읽을 수 있게

Persona, memory, live log, report를 Markdown으로 유지한다.

### 현재 요구 이상으로 확장하지 않기

React, database, queue, WebSocket, generic agent framework를 추가하지 않았다. 실제 필요가 생길 때 확장한다.

## 25. 코드리뷰 시 파일을 읽는 추천 순서

1. `README.md`
2. 한 개의 `<Name>.agent.md`
3. `agentChat.test.mjs`
4. `agentChat.config.mjs`
5. `agentChat.setup.mjs`
6. `agentChat.run.mjs`
7. `agentChat.llm.mjs`
8. `agentChat.report.mjs`
9. 한 개의 `memory/*.md`
10. 한 쌍의 `.chat.md`와 final `.md`
11. `viewer/server.mjs`
12. `viewer/viewer-data.mjs`
13. `viewer/viewer-results.mjs`
14. `viewer/viewer.mjs`
15. `viewer/index.html`

이 순서로 보면 제품 의도, agent 계약, 실제 실행, 평가, 표현 계층이 자연스럽게 연결된다.
