# Q5 Profile / QuestionShare 처리 보고서

작성일: 2026-09-19

대상 작업: Quest 5 Tier UI standalone 전환 중 profile 처리와 Share Question 흐름 확인

## 1. 결론

이번 PR에서 `ShareQuestion.tsx`의 공유 로직 자체는 새로 만들거나 바꾸지 않았다.

수정한 핵심은 standalone Q5 UI가 로그인 후 기존 코드가 기대하던 값을 직접 만들도록 한 것이다.

```text
MSAL 로그인
-> AuthProvider.tsx
-> localStorage.appToken 저장
-> localStorage.profileId 저장
-> 기존 Q5 route/API 코드가 그대로 사용
```

즉 `QuestionShare` 관련 기존 UI/API 흐름은 유지했고, standalone 앱에서도 그 흐름이 동작할 수 있도록 auth/profile 저장 지점을 추가했다.

## 2. 수정한 파일

### 2.1 `module/quest5Tier/ui/auth/AuthProvider.tsx`

새로 추가한 Q5 standalone auth provider다.

역할:

- MSAL 로그인 상태 확인
- access token 획득
- API 호출에 필요한 token 저장
- Q5 route/API가 기대하는 profile id 저장

핵심 코드:

```ts
localStorage.setItem("appToken", authResult.accessToken);
localStorage.setItem("profileId", currentAccount.idTokenClaims?.oid ?? "");
```

왜 필요한가:

기존 Q5 UI 코드는 사용자 profile id를 여러 곳에서 `localStorage.profileId`로 읽는다.

예:

```text
getQuestionsByUser()
createQuestion()
submitAnswer()
getSharedQuestions()
sendFollowUp()
```

기존 portal/remote 구조에서는 host 쪽 auth 흐름에 기대는 부분이 있었지만, standalone Q5 UI는 독립 앱이므로 로그인 후 이 값을 직접 저장해야 한다.

## 3. Share Question 기존 흐름

### 3.1 관련 파일

```text
module/quest5Tier/ui/routes/ShareQuestion.tsx
module/quest5Tier/ui/api/question.ts
```

### 3.2 화면에서 하는 일

`ShareQuestion.tsx`는 화면 진입 시 두 가지 데이터를 가져온다.

```ts
const profiles = await getProfileList();
const question = await getQuestionById(id);
```

각각의 의미:

```text
getProfileList()
  공유 받을 receiver 후보 목록을 가져온다.

getQuestionById(id)
  현재 공유하려는 question detail을 가져온다.
```

그 다음 question owner를 state에 저장한다.

```ts
setProfileId(question.profileId);
```

여기서 중요한 점:

```text
ShareQuestion.tsx의 profileId state
  로그인한 사용자 id가 아니라 question.profileId다.
  즉 공유하려는 question의 owner/sender id로 쓰인다.
```

## 4. Share command payload

공유 버튼을 누르면 `shareQuestion()` API helper를 호출한다.

```ts
await shareQuestion(
  id,
  profileId,
  selectedReceivers.map(({ id }) => id)
);
```

`module/quest5Tier/ui/api/question.ts`에서는 이 값을 command endpoint로 보낸다.

```ts
body: JSON.stringify({
  newQuestionId: id,
  profileId: profileId,
  receiverIds: receiverIds,
})
```

payload 의미:

```text
newQuestionId
  공유할 question id

profileId
  sender/owner profile id
  ShareQuestion.tsx에서 question.profileId로 설정됨

receiverIds
  Autocomplete에서 선택한 공유 대상 profile id 목록
```

## 5. localStorage.profileId와 question.profileId 차이

이번 작업에서 헷갈리기 쉬운 부분은 profile id가 두 종류로 보인다는 점이다.

```text
localStorage.profileId
  로그인한 현재 사용자 id.
  AuthProvider.tsx에서 MSAL oid로 저장한다.
  Q5 route/API 전반에서 현재 사용자 기준 조회에 사용한다.

question.profileId
  question의 작성자/소유자 id.
  ShareQuestion.tsx에서 share command의 sender profileId로 사용한다.
```

따라서 이번 PR의 수정 범위는 다음과 같다.

```text
수정함:
  standalone 로그인 후 localStorage.profileId 저장

수정하지 않음:
  ShareQuestion.tsx의 receiver 선택 로직
  question.profileId를 sender로 쓰는 기존 로직
  shareQuestion command payload 구조
```

## 6. 왜 ShareQuestion.tsx를 직접 고치지 않았는가

기존 `ShareQuestion.tsx`는 이미 필요한 데이터를 가져오고 있었다.

```text
profile 목록
question detail
receiver 선택값
share command 호출
```

문제는 standalone 전환 후 auth/profile context가 host portal에서 자동으로 공급되지 않는다는 점이었다.

그래서 최소 수정은 `ShareQuestion.tsx`를 바꾸는 것이 아니라, standalone auth provider에서 기존 코드가 기대하는 값을 동일하게 넣어주는 것이다.

```text
기존 화면 로직 유지
인증/프로필 저장만 standalone 앱 안에서 처리
```

이 방식이 Q3 standalone 패턴과도 가장 가깝다.

## 7. 검증 시 확인할 것

브라우저에서 Q5 로그인 후 확인할 항목:

```text
localStorage.appToken 존재
localStorage.profileId 존재
/env.json이 JSON으로 로드됨
QUEST5TIER_DOMAIN이 http://localhost:7075
Profile API가 receiver list를 반환
Question detail API가 question.profileId를 반환
shareQuestion command 호출 payload에 receiverIds가 들어감
```

주의:

Q5의 share command는 backend에서 Service Bus command flow와 연결된다. UI에서 payload를 보내는 것과 command가 end-to-end로 처리되는 것은 별도 검증이다.

이번 PR은 UI standalone 전환이 범위이며, Service Bus local setup은 별도 확인 대상이다.

