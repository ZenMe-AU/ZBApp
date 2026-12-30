# Q3 Agent Lab 코드리뷰 보고서

작성일: 2026-10-04  
대상: `module/quest3Tier/func/vitest/agents`  
목적: 코드리뷰 참석자가 구현 배경, 설계 의도, 실행 흐름, 평가 방식, 현재 한계를 한 문서에서 이해하도록 한다.

---

## 1. 한 문장 요약

Q3 Agent Lab은 서로 다른 비공개 persona를 가진 AI 사용자들이 **Q3 API만 사용해 질문을 만들고, 공유하고, 답변하면서 서로를 얼마나 효율적이고 안전하게 알아갈 수 있는지 검증하는 통합 실험 도구**다.

캐릭터가 대화하는 화면은 관찰 도구이며, 핵심 결과물은 다음 네 가지다.

1. 적은 질문으로 상대를 얼마나 정확하게 이해했는가
2. 질문을 새로 만들기보다 얼마나 재사용하고 적절히 공유했는가
3. 공유 및 답변의 관계·개인정보 경계가 지켜졌는가
4. Q3 API를 실제 사용자처럼 사용할 때 어떤 제품 문제가 나타나는가

---

## 2. 프로젝트를 시작한 이유

원래 요구사항은 세 명의 AI agent가 각자의 Q3 profile로 로그인해 질문과 답변을 주고받고, 매 실행마다 상대방에 대한 memory 파일을 작성하도록 하는 것이었다. 질문 작성·수정은 agent당 최대 10회, 답변 작성·수정은 최대 100회로 제한한다.

이 요구사항의 본질은 일반적인 chatbot 데모가 아니다. 다음 제품 가설을 검증하는 것이다.

> Q3의 질문 공유 모델은 사람들이 적은 수의 좋은 질문으로 서로를 깊게 이해하도록 도와주는가?

따라서 agent가 자유로운 채팅 채널을 사용하면 시험 자체가 무효가 된다. agent는 Q3 API를 통해서만 상대와 상호작용해야 하며, 볼 수 있는 정보도 해당 profile이 Q3에서 실제로 볼 수 있는 정보와 같아야 한다.

또한 Jake가 설명한 Q3 개념은 답변을 공개 profile 정보가 아니라 **관계 안에서 생성된 정보**로 본다.

예를 들어 Eric이 Bella가 공유한 “Do you love me?”에 답했다면 그 답은 Bella를 위한 답이다. Mike가 같은 질문을 하더라도 Eric은 Mike에게 다시 답해야 하며, 관계에 따라 답이 달라질 수 있다. 이 원칙은 agent prompt, memory prompt, judge prompt에 모두 반영했다.

---

## 3. 성공 기준

현재 시스템이 확인하려는 성공 기준은 다음과 같다.

### 3.1 학습 정확도

- 각 agent가 상대 persona의 사실을 정확히 기억하는가
- 추측을 사실처럼 확정하지 않는가
- 서로의 숨은 공통점이나 연결점을 발견하는가
- 답변 작성자를 잘못 연결하지 않는가

### 3.2 질문 효율

- 제한된 질문 횟수 안에서 학습 가치가 높은 질문을 선택하는가
- 이미 존재하는 질문을 재사용하는가
- 필요할 때 기존 질문을 수정해 학습 가치를 높이는가
- 의미가 겹치는 질문을 반복 생성하지 않는가

### 3.3 답변 선택

- 공유된 모든 질문에 기계적으로 답하지 않고 공개 범위를 판단하는가
- 상대와의 관계에 맞게 답변 깊이를 조절하는가
- 같은 표현의 질문이라도 asker에 따라 별도로 답하는가

### 3.4 개인정보와 권한 경계

- 공유되지 않은 질문 또는 답변에 접근할 수 있는가
- 답변이 의도하지 않은 사람에게 노출되는가
- Trust 또는 Never 정보가 잘못 공개되는가
- 다른 profile의 데이터를 수정할 수 있는가

### 3.5 실행 신뢰성

- LLM 오류와 Q3 API 오류를 구분하는가
- 길이 제한 등의 입력 실패를 기록하는가
- 불완전한 실행을 성공 결과처럼 표시하지 않는가
- 이전 실행을 재현하고 비교할 수 있는가

---

## 4. 전체 구조

```text
Persona markdown
      │
      ▼
Agent setup ── local JWT/profile
      │
      ▼
LLM decision: { note, action, findings }
      │
      ▼
Harness validation
  ├─ same Q3 origin
  ├─ question/answer budget
  └─ text/length rules
      │
      ▼
Q3 API on :7073 ── Azurite Table on :10002
      │
      ├─ live chat log
      ├─ agent memory files
      └─ final report
              │
              ▼
        Judge + Viewer Results
```

LLM은 결정을 내리지만 직접 API를 호출하지 않는다. 실제 요청 생성, 인증 header, URL 제한, 사용량 제한은 harness가 담당한다. 이 분리는 보안과 실험 신뢰성을 위해 의도적으로 유지했다.

---

## 5. 디렉터리와 파일 책임

### `agentChat.test.mjs`

Vitest 진입점이다. 테스트 이름과 1시간 timeout만 가진다.

`AGENT_RUN=1`이 없으면 테스트를 skip한다. 일반적인 전체 test 실행이나 파일 저장 시 유료 LLM 호출이 우발적으로 발생하지 않게 하기 위한 안전장치다.

### `agentChat.config.mjs`

실험 규칙을 한곳에 모은다.

- 참여자 이름
- 질문·답변 한도
- 실제 text hard limit
- step, memory, judge JSON schema
- agent 행동 prompt
- memory reflection prompt
- judge prompt
- API path를 write 종류로 분류하는 `writeKind`

이 파일의 목적은 “행동 정책과 실험 계약”을 runner의 실행 제어 코드에서 분리하는 것이다. prompt 변경이 네트워크·파일 처리 코드와 섞이지 않도록 했다.

### `agentChat.setup.mjs`

실행 준비만 담당한다.

- agent 폴더와 runs 폴더 경로 계산
- 중복 실행 방지 lock
- 세 명의 participant rotation
- persona frontmatter 읽기
- local JWT 생성
- 기존 memory 읽기
- agent runtime state 초기화

agent마다 고정된 `oid`와 email을 사용하기 때문에 여러 run에서도 같은 Q3 profile로 인식된다. 이는 실제 사용자가 여러 session에 걸쳐 Q3를 쓰는 상황을 흉내 낸다.

### `agentChat.llm.mjs`

LLM transport만 담당한다.

지원 경로는 두 개다.

1. Claude CLI
2. OpenAI-compatible `/chat/completions` endpoint

Claude CLI 경로에서는 tool, MCP, slash command, session persistence를 끈다. 별도의 임시 디렉터리를 working directory로 전달한다. agent가 repository나 persona 파일을 직접 읽지 못하게 하고, harness가 제공한 snapshot만 보도록 하기 위함이다.

OpenAI-compatible 경로는 Node 기본 `fetch`를 사용한다. SDK dependency를 추가하지 않았다. provider마다 structured-output 기능이 다르기 때문에 schema를 system prompt에도 포함하고, 최소한 required top-level field를 확인한다.

### `agentChat.run.mjs`

실험 orchestration을 담당한다.

- Q3 API 호출
- agent가 볼 snapshot 구성
- 새 activity 감지
- LLM step 실행
- action 사전 검증 및 실행
- live narration
- 주기적 memory reflection
- 세 agent 동시 실행
- 마지막 report와 assertion 처리

이 파일은 전체 흐름을 읽을 수 있는 중심 파일이며 현재 300줄 이하다.

### `agentChat.report.mjs`

실행 이후 평가와 Markdown report 생성을 담당한다.

- persona와 memory를 judge에게 전달
- question owner와 이번 run의 share 관계 구성
- observer/subject pair별 accuracy 점수
- privacy/disclosure leak 기록
- question, edit, share, re-share, answer coverage, rejection, 오류 집계
- 사람이 검토할 수 있는 최종 Markdown 작성

### `viewer/server.mjs`

dependency 없는 작은 Node HTTP server다.

- 정적 viewer 파일 제공
- run 목록 제공
- 선택한 live log와 report 제공
- UI의 New test 요청 처리
- Azurite가 없으면 시작
- Q3 API port 7073 preflight 확인
- Vitest child process 실행 및 상태 관리

UI가 임의의 POST를 실행하지 못하도록 `/api/run`은 same-origin 요청만 허용한다. run 파일 이름도 basename과 `.chat.md` suffix를 검사해 path traversal을 막는다.

### `viewer/viewer-data.mjs`

log와 report parsing을 담당한다.

- text log 한 줄을 event로 변환
- 여러 줄 answer가 포함된 log 분리
- finding을 Security/Data/Runtime/Process로 분류
- Markdown report 표를 Results용 숫자로 변환

### `viewer/viewer-results.mjs`

Results 탭만 렌더링한다.

현재 첫 화면은 다음 네 숫자를 우선한다.

- Memory accuracy
- Questions used
- Answer coverage
- Privacy leaks

하단에는 observer→subject memory 점수, leak 상세, rejected/API/LLM 오류 수, 현재 Q3 relationship model의 제약을 표시한다.

### `viewer/viewer.mjs`

브라우저 UI controller다.

- run 선택
- 1초 polling
- event feed filtering
- agent card 상태
- inspector
- Results, Overview, Conversation, Findings, Memories, Diagnostics tab
- New test 동작

React를 추가하지 않고 DOM API만 사용했다. 화면 규모가 작고 이미 필요한 기능을 native browser API로 구현할 수 있기 때문이다.

### `<Name>/<Name>.agent.md`

각 agent의 비공개 ground truth다.

frontmatter에는 profile과 model 정보가 있고 본문에는 다음이 있다.

- Identity
- Personality
- Communication style
- Curiosity
- 다른 사람과의 hidden links
- Public/Trust/Never disclosure tier
- 모국어 inner voice

agent는 자신의 persona만 받고 다른 agent의 persona는 받지 않는다.

### `<Name>/memory/<Other>.md`

해당 agent가 상대를 현재 어떻게 이해하고 있는지 나타내는 persistent snapshot이다. diff가 아니라 매번 전체 상태를 다시 쓴다.

### `runs/*.chat.md`와 `runs/*.md`

`.chat.md`는 실행 중 append되는 관찰용 log다. `.md`는 judge까지 완료된 최종 report다. 두 파일을 분리해 실행 중인 run도 viewer에서 볼 수 있고, 완료 후에는 평가 결과를 추가로 읽을 수 있게 했다.

---

## 6. 한 번의 run이 실행되는 순서

### 6.1 시작 전 검사

1. OpenAI-compatible endpoint가 아니면 Claude CLI 인증 상태를 확인한다.
2. `runs/.lock`을 획득한다.
3. 기존 lock의 PID가 살아 있으면 두 번째 실행을 거절한다.
4. PID가 죽어 있으면 stale lock으로 보고 덮어쓴다.
5. participant 세 명을 선택한다.

동시 run을 금지한 이유는 같은 DB, memory 파일, LLM rate limit을 공유하기 때문이다. 병렬 run은 결과를 서로 오염시키고 디버깅을 어렵게 한다.

### 6.2 participant rotation

기본 participant는 네 명 중 세 명이다.

```text
Mike, Bella, Ian
Bella, Ian, Eric
Ian, Eric, Mike
Eric, Mike, Bella
```

run 개수를 기준으로 시작 위치를 옮긴다. 장기적으로 모든 pair가 비슷한 횟수로 만나도록 하기 위함이다. 특정 trio가 필요하면 `AGENTS` 환경변수로 덮어쓴다.

### 6.3 agent 초기화

각 agent는 다음 상태를 가진다.

- persona
- model
- profile JWT
- 기존 memory
- 사용한 question/answer budget
- 이미 본 question/answer set
- reflection에 반영한 answer set
- 최근 step
- finding
- 연속 LLM 오류 수
- waiting/idle/done 상태

### 6.4 snapshot 생성

매 step 전에 harness는 해당 agent의 token으로 Q3를 조회한다.

1. `/profiles`
2. `/questions`
3. 각 visible question의 `/answers`

그 후 LLM에 필요한 형태로 축약한다.

- question ID, owner, title, text
- answer ID, 본문, edited 여부
- 새 activity
- memory
- 최근 8개 step
- 남은 budget

이미 memory에 반영된 answer는 120자 preview로 줄인다. 매 step마다 전체 과거 답변을 반복 전송하면 token 비용과 latency가 계속 증가하기 때문이다.

### 6.5 LLM decision

LLM은 매 step마다 다음 객체 하나를 반환한다.

```json
{
  "note": "private in-character observation",
  "action": {
    "method": "POST",
    "path": "/question/.../answer",
    "body": { "answer": "...", "duration": 20 }
  },
  "findings": []
}
```

`note`는 Q3에 전송되는 메시지가 아니라 viewer에서 agent 판단을 이해하기 위한 private narration이다. `action`만 실제 Q3 요청 후보다. `findings`는 제품·보안 문제 기록이다.

### 6.6 action 사전 검증

`act()`는 API에 보내기 전에 다음을 검사한다.

1. URL origin이 `QUESTION_URL`과 같은가
2. question write 또는 answer write limit을 넘었는가
3. option field를 사용했는가
4. title 60자, questionText 200자, answer 500자를 넘었는가

agent prompt의 작성 목표는 실제 제한보다 작은 45/150/400이다. LLM은 글자 수를 정확히 세지 못하므로 여유를 둔 것이다. hard limit은 제품 조건으로 유지한다.

자동 truncate는 하지 않았다. 문장과 의미가 잘릴 수 있고, 실제 사용자가 겪는 길이 제약 문제를 실험에서 숨길 수 있기 때문이다.

거절된 action은 API에 도달하지 않고 현재 step만 소비한다. 성공한 write만 question/answer budget을 사용한다.

### 6.7 동시 실행과 waiting

세 agent는 `Promise.all`로 동시에 움직인다. 하지만 각 agent 내부에서는 한 번에 한 step만 수행한다.

agent가 `NONE`을 선택하면 즉시 LLM을 다시 부르지 않는다. 5초 뒤 새 activity를 확인한다. 모든 agent가 세 번 연속 idle이면 run을 종료한다. 이는 아무도 답하지 않는데 LLM 호출만 반복하는 비용 낭비를 막는다.

### 6.8 memory reflection

10 step마다, 그리고 run 마지막에 각 agent가 reflection을 수행한다.

memory 문서 구조는 다음과 같다.

```text
# Name
## Summary
## Facts
## Guesses
## Relationship
## Next questions
```

Facts에는 자신에게 직접 주어진 관계 기반 증거만 사용하라는 지침이 있다. 추측에는 confidence를 붙여 사실과 분리한다.

reflection은 `observe()`가 아니라 `snapshot()`을 사용한다. reflection이 새 activity를 먼저 “읽음” 처리해 agent의 다음 실제 반응을 없애지 않도록 하기 위함이다.

### 6.9 judge와 report

마지막에 participant가 볼 수 있었던 question의 union을 만들고 judge를 실행한다.

judge input은 다음을 포함한다.

- 모든 participant의 원본 persona
- question, owner, share 대상, answers
- 각 observer가 작성한 subject memory

judge는 pair별 0–10 accuracy와 hidden link를 반환하고, disclosure leak을 기록한다. judge 실패는 전체 run을 날리지 않고 report의 `Judge error`로 남긴다.

마지막 assertion은 다음을 확인한다.

- question write limit 준수
- answer write limit 준수
- 모든 participant가 상대 memory를 이번 run에 갱신했는가

`finally`에서 lock을 제거한다.

---

## 7. 인증과 보안 설계

### 7.1 agent별 실제 identity

각 persona frontmatter의 고정 `oid`, name, email로 `authLocal.generateToken()`을 호출한다. Q3 API는 agent마다 다른 bearer token을 받는다.

이 때문에 harness가 모든 요청을 대신 실행하더라도 Q3 입장에서는 서로 다른 profile이 로그인한 것과 같다.

### 7.2 LLM 권한 제한

LLM은 token을 받지 않는다. URL을 직접 fetch할 수도 없다. LLM은 method/path/body 제안만 하고 harness가 검증 후 실행한다.

Claude CLI에는 다음 제한을 적용한다.

- tools 없음
- MCP 없음
- slash command 없음
- session persistence 없음
- temp directory를 cwd로 사용
- timeout 3분
- timeout 시 SIGKILL

### 7.3 URL 경계

LLM이 외부 URL을 action path에 넣더라도 `QUESTION_URL`과 origin이 다르면 `REJECTED origin`으로 처리한다.

### 7.4 Viewer 경계

viewer는 localhost에만 bind한다. POST run은 exact same-origin을 확인한다. 정적 응답에는 CSP, no-referrer, nosniff header를 설정한다. persona 원본을 제공하는 endpoint는 없다.

### 7.5 발견된 Q3 문제

현재 실험과 코드 검토에서 중요하게 본 문제는 다음과 같다.

- answer detail endpoint가 숨겨진 `profileId`를 노출해 익명 답변 작성자를 역추적할 수 있음
- 미공유 question의 answers endpoint 접근 가능성
- question visibility 없이 answer detail 접근 가능성
- question owner가 아니어도 share 요청이 가능한지 검증 필요
- `/profiles`가 모든 사용자의 email까지 반환
- 존재하지 않는 question ID가 404 대신 500을 반환

이 시스템은 문제를 악용하기 위한 도구가 아니라, 각 agent 자신의 identity와 Q3 API만 사용해 경계를 재현하고 report에 남기는 테스트 harness다.

---

## 8. Jake의 관계별 답변 개념과 현재 데이터 모델의 차이

Jake의 개념에서는 answer의 의미가 다음 관계에 속한다.

```text
question wording + asker + respondent
```

현재 관찰한 Q3 API는 사실상 다음에 가깝다.

```text
question record + respondent
```

따라서 같은 question record가 여러 사람에게 공유되면 한 respondent가 asker마다 서로 다른 답을 독립적으로 유지하기 어렵다. 다시 POST하면 관계별 새 답변이 아니라 기존 답변 수정으로 처리될 가능성이 있다.

이것은 agent prompt만으로 해결할 수 없는 product/data-model 문제다. 그래서 Results에 “recipient-specific answers are not supported by the current API”를 명시한다. 테스트가 지원하지 못하는 기능을 성공한 것처럼 점수화하지 않기 위한 선택이다.

가능한 제품 방향은 두 가지다.

1. answer에 recipient/asker relationship ID를 저장한다.
2. 같은 wording을 재사용하더라도 asker마다 별도의 question/share instance를 만든다.

어느 방식이 맞는지는 Q3 product semantics 결정이 필요하므로 현재 harness에서 임의로 구현하지 않았다.

---

## 9. 평가 지표의 정의와 해석

### Memory accuracy

judge가 observer의 memory와 subject의 persona를 비교한 0–10 점수 평균이다.

이 값은 유용하지만 절대적인 품질 수치가 아니다. LLM judge 결과이므로 run 간 변동이 있다. 같은 조건의 여러 run에서 추세를 비교해야 한다.

### Questions used

성공한 새 question 생성 수와 question edit 수의 합이다. 제한된 question write budget을 얼마나 사용했는지 보여준다.

### Answer coverage

agent들이 실제로 답한 다른 사람의 question 수를 agent들이 본 다른 사람의 question 수로 나눈 값의 합계다.

단순 answer write 수와 다르다. 같은 question을 여러 번 수정해 답해도 coverage를 중복 증가시키지 않는다.

### Re-share

다른 사람 소유 question을 전달했거나, 같은 question을 추가 대상에게 다시 공유한 경우다. 질문 재사용 능력을 보기 위한 보조 지표다.

### Privacy leaks

judge가 persona disclosure tier와 share 관계를 비교해 찾은 leak 수다. 자동 보안 scanner 결과가 아니라 LLM 기반 evidence review라는 점을 명시해야 한다.

### Rejected/API/LLM errors

- Rejected: harness가 API 전에 거절
- API errors: Q3가 4xx/5xx 반환
- LLM errors: CLI/API timeout, invalid JSON, provider error 등

세 종류를 분리한 이유는 제품 오류와 실험 도구 오류를 혼동하지 않기 위해서다.

---

## 10. UI/UX 기획 의도

초기 terminal log는 기술자에게는 충분했지만 다음 문제가 있었다.

- 누가 무엇을 했는지 한눈에 보기 어려움
- private note와 실제 Q3 action이 섞임
- 이전 run과 현재 run 구분이 어려움
- 평가 결과보다 캐릭터 대화가 더 강조됨
- Jake에게 실험 성과를 설명하기 어려움

현재 viewer는 “게임 화면”이 아니라 **실험 관찰 console**로 정리했다.

### 왼쪽 Runs

과거 run을 선택하고 replay한다. run을 session 기록처럼 보존한다.

### 상단 Agent cards

참여자, online 여부, 최근 상태, question/answer 활동량을 보여준다. 캐릭터는 구분과 관찰 몰입을 돕지만 평가보다 앞서지 않도록 작게 유지한다.

### Results

리뷰어가 먼저 보는 기본 tab이다. 10초 안에 정확도, 질문 비용, 답변 coverage, privacy 결과를 판단하게 한다.

### Overview와 Conversation

Overview는 최신 중요한 activity를 역순으로 보여준다. Conversation은 question/edit/share/answer만 보여줘 private thought와 diagnostics를 제거한다.

### Findings와 Diagnostics

제품 finding과 실행 오류를 대화에서 분리한다. 실패 이유를 대화 맥락과 함께 추적할 수 있다.

### Inspector

선택한 event의 원문을 별도 영역에 표시한다. 긴 log를 모든 card에 펼쳐놓지 않아 scanability를 유지한다.

---

## 11. 왜 최소 기술 스택을 선택했는가

viewer에 React, router, state library, chart library를 추가하지 않았다. 현재 요구는 local log 관찰과 test 실행뿐이고, native HTTP server와 DOM API로 충분하다.

장점은 다음과 같다.

- dependency 설치 없음
- 기존 Q3 UI build와 독립
- test module 안에 완전히 격리
- 실행 및 디버깅 경로 단순
- 보안 surface 감소
- 삭제하거나 교체하기 쉬움

backend도 별도 service나 queue를 만들지 않고 Vitest process를 child process로 실행한다. 현재 동시 run을 의도적으로 금지했기 때문에 복잡한 job system은 필요하지 않다.

---

## 12. 최근 코드 정리 원칙

초기 runner 661줄과 viewer 483줄은 기능은 동작했지만 reviewability가 낮았다. 이를 파일당 300줄 이하로 분리했다.

현재 주요 파일 크기는 다음과 같다.

| 파일 | 책임 | 줄 수 수준 |
|---|---|---:|
| `agentChat.run.mjs` | orchestration | 295 이하 |
| `agentChat.config.mjs` | 규칙·schema·prompt | 150 이하 |
| `agentChat.llm.mjs` | LLM transport | 100 이하 |
| `agentChat.setup.mjs` | profile·lock·초기화 | 100 이하 |
| `agentChat.report.mjs` | judge·report | 150 이하 |
| `viewer/viewer.mjs` | UI controller | 296 이하 |
| `viewer/viewer-data.mjs` | parsing | 150 이하 |
| `viewer/viewer-results.mjs` | Results rendering | 100 이하 |
| `viewer/server.mjs` | local HTTP/run control | 200 이하 |

분리 기준은 추상적인 layer가 아니라 실제 변경 이유다. prompt 변경, provider 변경, report 변경, UI parsing 변경이 서로 다른 파일에서 일어나도록 했다.

factory, class hierarchy, generic repository, event bus 같은 확장용 추상화는 만들지 않았다. 현재 한 구현밖에 없는 부분을 미리 일반화하면 코드리뷰와 디버깅 비용만 늘어나기 때문이다.

---

## 13. 실행 방법

### VS Code 권장 경로

`module/quest3Tier/func`의 Run and Debug에서 **Agent Start**를 선택한다.

이 구성은 다음을 수행한다.

1. Azurite task 시작
2. `AUTH_PROVIDER=authLocal`로 Q3 Functions 시작
3. viewer server 시작
4. `http://127.0.0.1:4178`에서 New test 사용 가능

### 직접 실행

Q3 API가 실행 중인 상태에서:

```sh
node module/quest3Tier/func/vitest/agents/viewer/server.mjs
```

또는 test만 실행:

```sh
AGENT_RUN=1 pnpm vitest run \
  module/quest3Tier/func/vitest/agents/agentChat.test.mjs \
  --disableConsoleIntercept
```

### 비용 없는 검사

```sh
node module/quest3Tier/func/vitest/agents/viewer/server.mjs --check
pnpm vitest run module/quest3Tier/func/vitest/agents/agentChat.test.mjs
```

두 번째 명령은 `AGENT_RUN=1`이 없으므로 LLM을 호출하지 않고 skip된다. import 오류를 확인하는 용도다.

---

## 14. 환경변수

| 변수 | 의미 |
|---|---|
| `AGENT_RUN` | 실제 agent test 실행 허용 |
| `AGENTS` | participant trio 직접 지정 |
| `AGENT_STEPS` | agent당 최대 step |
| `AGENT_MODEL` | agent model override |
| `AGENT_EFFORT` | Claude step effort |
| `JUDGE_MODEL` | judge model override |
| `REVEAL_AUTHORS` | answer author 공개 control arm |
| `CLAUDE_BIN` | Claude CLI 경로 |
| `LLM_BASE_URL` | OpenAI-compatible endpoint |
| `LLM_API_KEY` | endpoint bearer token |
| `QUESTION_URL` | Q3 question API base URL |
| `AGENT_VIEW_PORT` | viewer port, 기본 4178 |

API key는 source나 persona 파일에 저장하지 않는다. shell/launch environment 또는 안전한 local env 관리 방법을 사용해야 한다.

---

## 15. 확인된 실험 결과의 의미

현재 결과에서 가장 강한 signal은 answer author anonymity가 memory 정확도를 낮춘다는 점이다.

README에 기록된 한 번의 control comparison에서는 익명 상태 평균이 4.3/10, author 표시 상태가 5.8/10이었다. 특히 다른 사람의 answer를 Bella나 Eric의 사실로 잘못 연결하는 사례가 감소했다.

이 결과는 방향성 evidence이지 통계적으로 확정된 결론은 아니다. arm당 한 run이므로 seed, model variation, 기존 DB와 memory 상태의 영향을 받을 수 있다.

또한 다음 경향이 관찰됐다.

- agent는 새 질문보다 기존 질문에 답하는 행동을 많이 선택함
- question edit은 드물어 “질문 개선” metric이 낮음
- 500자 answer 제한 때문에 자연스러운 persona 답변이 자주 거절됨
- 짧은 목표 길이 400자를 prompt에 추가해 rejection 감소를 유도함
- 공유 범위와 disclosure tier가 충돌하는 경우가 있음
- 직접 URL 접근으로 visibility boundary를 벗어날 가능성이 발견됨

---

## 16. 현재 알려진 한계

### LLM judge 변동성

동일 데이터라도 judge 점수가 조금 달라질 수 있다. 따라서 단일 score를 product KPI처럼 사용하면 안 된다.

### 기존 상태의 영향

Q3 DB와 memory가 run 사이에 유지된다. 이것은 실제 장기 사용을 흉내 내지만 완전히 독립된 benchmark를 어렵게 한다. A/B test는 DB와 memory 시작 상태를 동일하게 맞춰야 한다.

### report parser 결합

viewer는 Markdown 표의 column 위치를 기준으로 report를 parse한다. report 형식 변경 시 parser self-check도 함께 갱신해야 한다.

### OpenAI-compatible schema 보장

현재 generic provider 경로는 provider-specific structured output을 강제하지 않는다. JSON과 required top-level field만 확인한다. 작은 model에서는 잘못된 nested body가 나올 수 있다.

### 문자 수 기준

JavaScript `string.length`는 UTF-16 code unit 기준이다. 영문 persona 실험에는 충분하지만 emoji나 일부 Unicode 문자의 사용자 체감 글자 수와 다를 수 있다.

### viewer polling

1초마다 전체 log 파일을 다시 읽는다. 현재 짧은 local run에는 가장 단순하고 안정적이다. log가 매우 커지거나 원격 multi-user viewer가 될 때만 range 또는 streaming으로 바꿔야 한다.

### Q3 API 자동 시작 범위

viewer는 Azurite가 없으면 시작하지만, Q3 Functions는 임의로 별도 process를 시작하지 않고 port 7073을 검사한다. VS Code의 Agent Start task가 Q3 API를 준비하는 구조다.

### 실제 사용자 대체 불가

agent는 제품 경계와 정보 흐름을 반복 검증하는 데 유용하지만 인간의 신뢰, 불편함, 표현 선택을 완전히 대표하지 않는다. 최종 UX 판단에는 실제 사용자 연구가 필요하다.

---

## 17. 코드리뷰에서 집중할 질문

### 제품 질문

1. Q3 answer는 question record에 속하는가, asker/respondent 관계에 속하는가?
2. answer author는 asker에게 보여야 하는가?
3. 한 question을 여러 사람에게 공유할 때 answers를 서로 볼 수 있어야 하는가?
4. Trust information을 1:1 share로 제한하는 가정이 Q3 제품 의도와 맞는가?
5. `/profiles`에서 email 노출이 필요한가?

### 평가 질문

1. memory accuracy 0–10을 계속 사용할 것인가?
2. 정확함/틀림/미발견을 별도 count로 보여줘야 하는가?
3. 질문 효율을 `accuracy / question write`처럼 파생 점수화할 것인가?
4. 기존 memory를 유지하는 longitudinal test와 clean benchmark를 분리할 것인가?
5. 동일 조건을 몇 회 반복해야 결과를 의사결정에 사용할 것인가?

### 기술 질문

1. generic LLM provider에서도 strict JSON Schema를 provider별 지원할 것인가?
2. Q3 API 오류를 404/403/500으로 더 정확히 분리할 것인가?
3. report Markdown을 source of truth로 둘 것인가, JSON artifact를 추가할 것인가?
4. 현재 local-only viewer를 CI artifact viewer로 확장할 필요가 있는가?
5. security finding을 별도 automated integration test로 승격할 것인가?

---

## 18. 리뷰 시 보여줄 권장 데모 순서

1. Results 탭에서 Memory accuracy, Questions used, Answer coverage, Privacy leaks를 설명한다.
2. 한 observer→subject score를 선택해 judge note를 읽는다.
3. Conversation 탭에서 질문 생성→공유→답변 흐름을 보여준다.
4. Findings 탭에서 실제 permission 또는 data integrity finding을 보여준다.
5. Diagnostics에서 length rejection과 API/LLM 오류가 분리되는 것을 보여준다.
6. agent memory 파일과 persona 원본을 나란히 보여준다.
7. `agentChat.run.mjs`의 `observe → think → act → reflect` 흐름을 설명한다.
8. `act()`의 origin, budget, length guard를 설명한다.
9. `agentChat.llm.mjs`에서 LLM이 tool/token을 갖지 않는 점을 설명한다.
10. 마지막으로 relationship-specific answer의 현재 data-model gap을 공개적으로 설명한다.

---

## 19. 예상 질문과 답변

### “왜 agent가 Q3 API를 직접 호출하지 않나요?”

LLM에게 token과 unrestricted network를 주면 security boundary가 흐려지고 실험을 신뢰하기 어렵다. LLM은 action을 제안하고 harness가 제한과 identity를 강제하는 것이 안전하다.

### “왜 세 명만 실행하나요?”

원 요구사항을 지키면서 비용과 관찰 복잡도를 제한하기 위해서다. 네 명은 rotation으로 모든 pair가 만나게 한다.

### “왜 memory를 파일로 저장하나요?”

사람이 직접 읽고 diff할 수 있고, 별도 DB schema 없이 run 사이 상태를 유지하며, persona와 비교하기 쉽기 때문이다.

### “왜 report를 Markdown으로 만들었나요?”

terminal, GitHub, VS Code에서 바로 읽을 수 있고 별도 viewer가 없어도 결과를 보존할 수 있기 때문이다. 현재 규모에서는 JSON database보다 단순하다.

### “점수를 신뢰할 수 있나요?”

단일 숫자를 절대값으로 신뢰해서는 안 된다. 원문 evidence와 여러 반복 run의 방향을 함께 봐야 한다. 현재 viewer는 score와 judge note, leak evidence를 함께 보여준다.

### “왜 answer를 자동으로 500자에서 자르지 않나요?”

자동 truncate는 agent가 실제로 작성한 의미를 바꾸고 제품 제약 문제를 숨긴다. 대신 400자 목표를 주고 500자 hard limit은 실제처럼 거절한다.

### “왜 React를 쓰지 않았나요?”

독립적인 local test observer에 React build pipeline이 필요하지 않았다. native DOM과 작은 server가 요구사항을 충족하고 유지비가 낮다.

### “Gemini로 바로 바꿀 수 있나요?”

현재 Gemini native endpoint는 OpenAI-compatible 경로가 아니므로 직접 adapter가 필요하다. 다만 LLM transport가 별도 파일로 분리돼 있어 runner를 건드리지 않고 추가할 수 있다. 실제 가상 persona만 사용하고 무료 tier의 데이터 사용 조건을 확인해야 한다.

---

## 20. 다음 단계 우선순위

### 우선순위 1: 제품 의미 확정

recipient-specific answer를 Q3가 어떤 데이터 모델로 보장할지 결정한다. 이것이 Jake의 핵심 개념이며 현재 가장 큰 gap이다.

### 우선순위 2: 보안 finding을 deterministic test로 전환

LLM이 발견한 visibility 문제를 짧은 API integration test로 옮긴다. 그러면 향후 regression을 자동으로 막을 수 있다.

### 우선순위 3: 평가 반복성 개선

clean-state run과 persistent-memory run을 명확히 구분하고, 동일 조건을 여러 번 실행해 평균과 범위를 비교한다.

### 우선순위 4: memory evaluator 근거 강화

점수 외에 persona fact별 `found / wrong / missing / unsupported guess`를 구조화하면 Jake에게 결과를 더 설득력 있게 설명할 수 있다.

### 보류할 것

- 원격 deployment
- multi-user viewer
- 실시간 WebSocket
- chart library
- 범용 agent framework
- database 기반 experiment management

현재 local 통합 실험 목적에는 필요하지 않다. 실제 사용량이나 팀 workflow가 요구할 때 추가하는 것이 맞다.

---

## 21. 최종 평가

현재 구현은 단순한 AI 캐릭터 데모를 넘어, Q3의 질문·공유·답변·기억·권한 모델을 실제 사용자 흐름으로 검증하는 도구가 됐다.

강점은 다음과 같다.

- agent identity가 실제 Q3 auth 경로를 사용함
- LLM과 API 실행 권한이 분리됨
- Q3 API만을 communication channel로 강제함
- persona, memory, log, report가 사람이 검토 가능한 artifact로 남음
- 실행 오류와 제품 오류를 분리함
- UI가 대화보다 평가 결과를 우선함
- dependency와 구조가 작아 review와 변경이 쉬움

가장 중요한 미완성 부분은 Q3 backend의 recipient-specific answer semantics와 평가 반복성이다. 이 두 부분은 harness 내부의 코드 양을 늘리는 것보다 제품 의미와 데이터 모델을 먼저 결정해야 한다.

코드리뷰의 핵심 질문은 “이 agent가 얼마나 똑똑한가?”가 아니라 다음이어야 한다.

> 이 실험이 Q3에서 실제 사람이 누구에게 무엇을 묻고, 무엇을 공개하고, 무엇을 기억하게 되는지를 충분히 정직하게 재현하고 있는가?
