# Quest 3 Tier CQRS UI 독립 실행 전환 상세 보고서

- 최초 작업일: 2026-09-16
- 최종 검증 및 PR 생성일: 2026-09-19
- 작업 브랜치: `Q3cqrsStandalone_Work`
- 시작 기준 커밋: `cda227c0`
- 최종 커밋: `3df9eda5` (`Remove CQRS card from portal home`)
- Pull Request: [#63 Make Quest 3 Tier CQRS UI standalone](https://github.com/ZenMe-AU/ZBReactArchitecture/pull/63)
- 보고서 상태: 로컬 전용이며 PR과 커밋에서 제외

## 1. 작업 목적

`module/quest3TierCqrs/ui`를 기존 Module Federation remote 모듈에서 Quest 3 UI와 같은 독립 실행형 Vite 애플리케이션으로 전환했다.

변경 전 CQRS UI는 자체 React 진입점과 로그인 흐름이 없고, 포털 또는 다른 host가 `remoteEntry.js`를 통해 `AppRoutes.tsx`를 불러오는 구조였다. 독립 실행 전환 후에는 CQRS UI가 다음 전체 흐름을 자체적으로 담당한다.

1. 브라우저가 `http://localhost:5184/quest3TierCqrs`를 연다.
2. CQRS UI의 `main.tsx`가 React 애플리케이션을 직접 시작한다.
3. 인증되지 않은 사용자는 `/login`으로 이동한다.
4. Microsoft Entra 로그인 후 MSAL이 CQRS API access token을 발급받는다.
5. UI는 token을 `localStorage.appToken`, Entra object ID를 `localStorage.profileId`에 저장한다.
6. UI가 `http://localhost:7074`의 CQRS Functions API를 호출한다.
7. Functions API가 Entra token을 검증하고 `quest3TierCqrs` PostgreSQL DB를 조회하거나 변경한다.
8. CQRS route component가 API 응답을 화면에 표시한다.

### 1.1 Module Federation remote에서 standalone Vite application으로 변경한 이유

이 구조 변경은 임의로 결정한 것이 아니라 다음 작업 요구사항을 CQRS UI에 적용한 것이다.

> Update all other UI modules to be stand alone like q3

변경 전 CQRS UI는 독립 애플리케이션이 아니라 포털 같은 host가 `remoteEntry.js`를 불러야 실행되는 Module Federation remote였다. CQRS UI만 직접 실행할 경우 자체 React 시작점, 자체 로그인 흐름과 완전한 최상위 router가 없었기 때문에 host 없이 화면을 정상적으로 시작할 수 없었다.

```text
변경 전:
Portal 또는 다른 Host
  → remoteEntry.js 로드
  → CQRS AppRoutes 사용

변경 후:
CQRS main.tsx 직접 실행
  → CQRS 자체 Microsoft Entra 인증
  → CQRS AppRoutes 사용
  → CQRS API 7074 호출
```

standalone 전환 후에는 `http://localhost:5184/quest3TierCqrs`에서 CQRS UI가 다음 책임을 직접 담당한다.

- React 애플리케이션 시작
- Microsoft Entra 로그인
- API access token 발급 및 저장
- `/login`과 `/quest3TierCqrs/*` route 처리
- CQRS Functions API `http://localhost:7074` 호출

Module Federation 설정과 dependency를 제거한 이유는 `main.tsx`가 애플리케이션을 직접 시작한 이후에는 host에 제공할 `remoteEntry.js`와 `AppRoutes` expose 설정이 더 이상 사용되지 않기 때문이다. 사용되지 않는 Federation 설정을 유지하면 실제 실행 구조와 build/dependency 구성이 서로 달라진다.

이 변경으로 얻는 결과는 다음과 같다.

- Quest 3와 CQRS UI의 실행 구조가 일관된다.
- Portal 실행 여부와 관계없이 CQRS UI를 독립적으로 개발하고 검증할 수 있다.
- UI별 독립 배포가 가능해진다.
- CQRS UI가 자신의 인증과 routing 책임을 직접 가진다.
- Portal은 CQRS 코드를 host하는 역할 대신 standalone UI로 이동하는 진입점 역할을 유지한다.

따라서 이번 전환의 핵심은 단순히 Federation plugin을 삭제하는 것이 아니라, Q3에서 확립한 독립 실행 구조를 CQRS UI에도 적용하는 것이다.

## 2. 작업 원칙과 범위

- 이미 동작하는 Quest 3 standalone 구현을 기준으로 재사용했다.
- CQRS 고유 API, payload, command/event 처리, 모델 및 화면 기능은 변경하지 않았다.
- 실제 로컬 인증값, DB 비밀번호, 생성된 `env.json`, 빌드 결과물 및 테스트 데이터는 Git에서 제외했다.
- standalone 전환에 필요한 최소 파일만 변경했다.
- 새 인증 추상화나 공용 factory를 만들지 않고 Quest 3의 검증된 구조를 적용했다.
- CQRS 전용 `.vscode` 설정은 실행에 필수적이지 않고 Jake의 확인이 필요해 추가하지 않았다.

## 3. 기준 구현과 저장소 이력 조사

### 3.1 기준 커밋

브랜치는 `origin/main`의 `cda227c0`에서 생성했다. 이 기준점에는 다음 작업이 이미 포함되어 있었다.

- `e67678fa`: Quest 3 standalone 및 인증 구현
- `33b9264d`: Jake의 포털 `HomePage` 카드와 runtime config 연결 복구

작업 완료 직전 `origin/main`에 `279184b5` (`Add AI-assisted contribution policy`)가 추가되어 브랜치가 한 커밋 뒤에 있었다. 코드 커밋 후 `origin/main` 위로 rebase했으며 충돌은 없었다.

### 3.2 작업 위치

```text
/Users/healer/Documents/GitHub/ZBReactArchitecture/Joshua_MAINCODE-worktrees/Q3cqrsStandalone_Work
```

원래 `main-clean-pristine` worktree는 수정하지 않았다.

## 4. 조사한 파일과 조사 이유

### 4.1 Quest 3 standalone 기준 파일

| 파일 | 확인한 내용 | 확인 이유 |
|---|---|---|
| `module/quest3Tier/ui/main.tsx` | `createRoot`, `AuthProvider`, `BrowserRouter`, `AppRoutes` 구성 | CQRS의 독립 React 진입점 기준 확인 |
| `module/quest3Tier/ui/AppRoutes.tsx` | `/login`, `RequireAuth`, root/wildcard redirect | CQRS route 보호 구조 기준 확인 |
| `module/quest3Tier/ui/auth/AuthProvider.tsx` | account 선택, silent token 발급, localStorage 저장 | standalone 인증 상태 관리 방식 확인 |
| `module/quest3Tier/ui/auth/msalInstance.ts` | client ID, tenant ID, scope, redirect URI | CQRS backend validator와 일치하는 Entra 설정 확인 |
| `module/quest3Tier/ui/routes/Login.tsx` | 로그인 UI, 오류 상태, 로그인 후 복귀 경로 | CQRS 로그인 구현 기준 확인 |
| `module/quest3Tier/ui/index.html` | `#root`와 `main.tsx` script | Vite가 React를 직접 mount하는 방식 확인 |
| `module/quest3Tier/ui/vite.config.ts` | Federation이 제거된 Vite 설정 | CQRS에서 제거할 remote 설정 범위 확인 |
| `module/quest3Tier/ui/package.json` | MSAL dependency 및 Vite scripts | CQRS dependency 차이 확인 |
| `module/quest3Tier/ui/.vscode/*` | `pnpm run dev` wrapper 역할 | CQRS에 반드시 필요한지 판단 |

### 4.2 CQRS UI와 Functions 파일

| 파일 | 확인한 내용 | 확인 결과 |
|---|---|---|
| `module/quest3TierCqrs/ui/AppRoutes.tsx` | route 구성 | 상대 route만 있고 인증 경계와 login route가 없었음 |
| `module/quest3TierCqrs/ui/index.html` | HTML entry | `#root`가 없고 `AppRoutes.tsx`를 직접 script로 참조했음 |
| `module/quest3TierCqrs/ui/vite.config.ts` | Vite/Federation 설정 | port는 `5184`, remote expose 설정은 남아 있었음 |
| `module/quest3TierCqrs/ui/package.json` | dependency | Federation dependency가 있고 MSAL은 없었음 |
| `module/quest3TierCqrs/ui/api/question.ts` | 질문 API URL과 payload | 올바른 CQRS endpoint를 사용하므로 변경 불필요 |
| `module/quest3TierCqrs/ui/routes/*` | 내부 링크 및 loader | 내부 경로가 이미 `/quest3TierCqrs`를 사용함 |
| `module/quest3TierCqrs/func/local.settings.json.example` | API port/auth/CORS | port `7074`, auth는 `authLocal`, CORS는 `5173`만 허용 |
| `func/service/authLocal.mjs` | HS256 token 생성·검증 | 통합 테스트용 local token 방식 확인 |
| `func/service/authEntraID.mjs` | Entra JWKS token 검증 | standalone MSAL token과 연결되는 방식 확인 |
| `func/handler/handlerWrapper.mjs` | bearer token 및 `oid` 처리 | UI가 token과 profile ID를 저장해야 하는 이유 확인 |
| `func/di/diInit.mjs` | auth provider와 DB 초기화 | 잘못된 설정이 host startup 실패로 이어지는 이유 확인 |
| `func/host.json` | HTTP route prefix | API URL에 `/api` prefix가 없음을 확인 |
| `func/route.mjs` | Functions route | 총 17개 route와 method 확인 |
| `func/deploy/db/updateDbSchemaLocal.mjs` | migration 방법 | 로컬 CQRS DB schema 생성 절차 확인 |
| `func/vitest/`, root `vitest.config.ts` | 테스트 경로와 환경 주입 | 올바른 139개 테스트 실행법 확인 |

### 4.3 Portal과 공용 설정 파일

| 파일 | 확인한 내용 | 확인 결과 |
|---|---|---|
| `ui/app/routes/HomePage.tsx` | 포털 카드 목록 | Quest 3, Quest 5, Quest 5 EG, Access Manager만 있었음 |
| `ui/app/components/QuestTierCard.tsx` | 카드 destination 처리 | `href`를 `getConfig()`로 runtime URL로 변환함 |
| `ui/config/loadConfig.ts` | runtime config loading | `/env.json` 응답이 JSON이어야 함 |
| `ui/env.json.local.example` | portal URL 예제 | `QUEST3TIERCQRS_UI`가 API port `7074`를 가리킴 |
| `pnpm-lock.yaml` | CQRS importer | Federation은 남아 있고 MSAL은 없었음 |

## 5. Quest 3와 Quest 3 CQRS의 차이

| 구분 | Quest 3 | Quest 3 CQRS | 판단 및 이유 |
|---|---|---|---|
| UI port | `5183` | `5184` | 두 UI를 동시에 실행하도록 기존 할당 유지 |
| API port | `7073` | `7074` | 기존 CQRS Functions 할당 유지 |
| 기본 route | `/quest3Tier` | `/quest3TierCqrs` | 기존 CQRS 내부 링크와 일치 |
| 화면 명칭 | Quest 3 Tier | Quest 3 Tier CQRS | 서로 다른 모듈을 구분 |
| UI entry | 기존 `main.tsx` | 새로 추가 | CQRS가 host 없이 직접 시작되도록 함 |
| 인증 | MSAL/Entra | 동일 방식 추가 | CQRS도 자체 로그인과 token 발급 필요 |
| 로그인 후 기본 경로 | `/quest3Tier` | `/quest3TierCqrs` | module base path 차이 |
| Module Federation | 제거됨 | 이번 작업에서 제거 | 모두 standalone Vite app으로 실행 |
| 질문 API | Quest 3 API | CQRS command/event API | CQRS 고유 기능이라 그대로 유지 |
| portal card | 기존 존재 | 새로 추가 | portal에서 CQRS UI로 이동할 진입점 필요 |
| CORS origin | `5183` | `5184` 추가 | 브라우저가 API `7074`를 호출하려면 필요 |
| VS Code task | 존재 | 추가하지 않음 | 실행 필수 요소가 아니며 확인 대기 |

## 6. 파일별 실제 코드 변경과 이유

PR #63에는 정확히 14개 파일이 포함되었다.

### 6.1 `module/quest3TierCqrs/ui/main.tsx` — 새 파일

```tsx
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider msalInstance={msalInstance}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
);
```

변경 이유:

- 기존 CQRS UI에는 브라우저에서 React app을 직접 mount하는 진입점이 없었다.
- Module Federation host 대신 Vite가 이 파일을 실행해야 standalone으로 동작한다.
- `AuthProvider`를 router 바깥에 두어 login과 보호 route가 같은 인증 상태를 사용한다.
- `BrowserRouter`가 `/login`과 `/quest3TierCqrs/*`를 직접 처리한다.

### 6.2 `module/quest3TierCqrs/ui/auth/msalInstance.ts` — 새 파일

변경 내용:

- Quest 3와 같은 Entra client ID와 tenant ID 사용
- API scope `api://<clientId>/access_as_user` 정의
- redirect URI에 `window.location.origin` 사용
- MSAL cache를 `localStorage`로 설정

변경 이유:

- 독립 UI는 portal에서 token을 전달받지 않으므로 자체 MSAL client가 필요하다.
- CQRS Functions의 Entra validator가 같은 audience/client와 tenant의 token을 검증한다.
- origin 기반 redirect는 로컬 `5184`와 배포 환경을 같은 코드로 지원한다.

### 6.3 `module/quest3TierCqrs/ui/auth/AuthProvider.tsx` — 새 파일

변경 내용:

- `MsalProvider`와 CQRS용 auth context 추가
- account가 없으면 `appToken`, `profileId` 제거
- account가 있으면 `acquireTokenSilent()`로 API token 획득
- access token을 `localStorage.appToken`에 저장
- Entra `oid`를 `localStorage.profileId`에 저장
- `loginRedirect()`와 `select_account` prompt 사용
- token 준비 여부를 `isAuthReady`로 제공

변경 이유:

- 기존 `jwtFetch.ts`가 `appToken`으로 Authorization header를 만든다.
- question loader가 `profileId`로 `/profile/{profileId}/question`을 호출한다.
- token 발급 전 loader가 실행되면 인증 없이 API를 호출하므로 준비 상태가 필요하다.

### 6.4 `module/quest3TierCqrs/ui/routes/Login.tsx` — 새 파일

변경 내용:

- Microsoft 로그인 버튼, 진행 spinner, 실패 alert 추가
- 인증 후 원래 요청한 CQRS route로 복귀
- `safeReturnPath()`로 외부 URL과 `/login` 복귀 차단
- 안전한 기본 복귀 경로를 `/quest3TierCqrs`로 지정

변경 이유:

- standalone UI는 portal과 별개로 접근 가능한 자체 로그인 화면이 필요하다.
- 사용자가 로그인 전 열었던 상세 화면으로 안전하게 돌아가야 한다.
- 외부 주소 redirect를 제한해 open redirect 가능성을 막는다.

### 6.5 `module/quest3TierCqrs/ui/AppRoutes.tsx` — 수정

변경 전에는 상대 CQRS route만 있고 인증 확인과 login route가 없었다.

변경 후:

- 공개 `/login` route 추가
- `RequireAuth`에서 `isAuthReady`, `isAuthenticated` 확인
- 인증 준비 중 accessible loading 상태 표시
- 미인증 사용자를 원래 URL state와 함께 `/login`으로 이동
- `/`를 `/quest3TierCqrs`로 redirect
- 기존 화면을 `/quest3TierCqrs` 아래 보호 route로 유지
- 알 수 없는 URL을 module base route로 redirect

변경 이유:

- 직접 URL로 접근할 때 base route와 인증 흐름을 CQRS UI 자체가 처리해야 한다.
- 기존 화면 코드는 바꾸지 않고 상위 route 계층만 standalone 구조로 감쌌다.

### 6.6 `module/quest3TierCqrs/ui/index.html` — 수정

변경 전:

```html
<title>quest3TierCqrs remote</title>
<script type="module" src="./AppRoutes.tsx"></script>
```

변경 후:

```html
<title>Quest 3 Tier CQRS</title>
<div id="root"></div>
<script type="module" src="./main.tsx"></script>
```

변경 이유:

- `AppRoutes.tsx`는 React DOM entry point가 아니다.
- `createRoot()`가 mount할 DOM element가 필요하다.
- 더 이상 remote 모듈이 아니므로 browser title도 변경했다.

### 6.7 `module/quest3TierCqrs/ui/vite.config.ts` — 수정

삭제:

- `@originjs/vite-plugin-federation` import
- `quest3TierCqrsRemote`, `remoteEntry.js`
- `./AppRoutes` expose 및 shared dependency 설정

유지:

- UI port `5184`
- 기존 alias, build target, JSX workaround

변경 이유:

- `main.tsx`가 직접 실행되므로 host에 제공할 `remoteEntry.js`가 필요 없다.
- 사용하지 않는 plugin을 남기면 dependency와 실제 실행 구조가 불일치한다.

### 6.8 `module/quest3TierCqrs/ui/package.json` — 수정

추가:

```json
"@azure/msal-browser": "^4.28.1",
"@azure/msal-react": "^3.0.25"
```

삭제:

```json
"@originjs/vite-plugin-federation": "^1.4.1"
```

변경 이유:

- `msal-browser`가 Entra redirect와 access token 발급을 담당한다.
- `msal-react`가 MSAL instance를 React 인증 상태와 연결한다.
- Federation plugin은 standalone 전환 후 사용되지 않는다.

### 6.9 `pnpm-lock.yaml` — 수정

변경 내용:

- CQRS UI importer에 MSAL package와 실제 설치 버전 추가
- 같은 importer에서 Federation plugin 제거

변경 이유:

- `package.json`과 lockfile이 다르면 CI의 `pnpm install --frozen-lockfile`이 실패할 수 있다.
- 다른 개발자와 CI가 동일 dependency graph를 설치하도록 한다.
- root 전체가 아니라 CQRS importer 부분만 필요한 만큼 변경했다.

### 6.10 `module/quest3TierCqrs/ui/env.json.local.example` — 새 파일

```json
"QUEST3TIERCQRS_DOMAIN": "http://localhost:7074",
"QUEST3TIERCQRS_UI": "http://localhost:5184/quest3TierCqrs"
```

변경 이유:

- CQRS UI에서 복사할 runtime config 예제가 필요하다.
- API `7074`와 UI `5184`의 역할을 분리했다.
- 실제 `public/env.json`은 로컬 파일이므로 추가하지 않았다.

### 6.11 `module/quest3TierCqrs/func/local.settings.json.example` — 수정

```json
"AUTH_PROVIDER": "authEntraID"
```

```json
"CORS": "http://localhost:5173,http://localhost:5184"
```

변경 이유:

- standalone MSAL token은 Entra/JWKS 방식이며 local HS256 provider로 검증할 수 없다.
- origin `5184`에서 API `7074`를 호출하므로 CORS allowlist에 추가해야 한다.
- 실제 `local.settings.json`이 아니라 팀 공유용 example만 변경했다.

### 6.12 `ui/app/routes/HomePage.tsx` — 최종 PR에서 제외

처음에는 `Quest 3 Tier CQRS` 카드를 추가했지만 기존 Portal 홈페이지에는 CQRS 항목이 없었고, 이번 작업 요구사항은 CQRS UI의 standalone 전환이지 Portal에 새 제품 카드를 노출하는 것이 아니었다.

사용자 확인 후 카드 추가를 `3df9eda5`에서 되돌렸다. 최종 파일 내용은 `origin/main`과 동일하므로 이 파일은 PR 변경 파일 목록에서 제외됐다. CQRS UI는 직접 URL `http://localhost:5184/quest3TierCqrs`로 실행하고 검증한다.

### 6.13 `ui/env.json.local.example` — 수정

```text
변경 전: http://localhost:7074
변경 후: http://localhost:5184/quest3TierCqrs
```

변경 이유:

- `7074`는 API port이며 브라우저 UI가 아니다.
- portal card는 Vite UI와 CQRS base route를 열어야 한다.

### 6.14 `module/quest3Tier/ui/env.json.local.example` — 수정

변경 내용:

- `QUEST3TIERCQRS_UI`를 `http://localhost:5184/quest3TierCqrs`로 수정했다.

변경 이유:

- Quest 3 example도 전체 module URL 목록을 포함한다.
- 같은 config key가 파일마다 다른 주소를 가리키는 문제를 막았다.

## 7. 의도적으로 변경하지 않은 코드

- `module/quest3TierCqrs/ui/api/question.ts`: CQRS endpoint와 payload가 이미 올바르다.
- 기존 question/answer/follow-up route: standalone 전환과 무관한 기능은 유지했다.
- Functions handler/service/repository/model/migration: backend 변경은 작업 범위가 아니다.
- Quest 3 auth/route source: 기준으로 읽기만 했다.
- CQRS `.vscode` 파일: 필수가 아니며 Jake 확인 대기 중이다.
- loader error boundary: API 장애 UX 개선은 별도 작업이다.

## 8. 실행 중 발견한 문제와 원인

### 8.1 PostgreSQL `vscode` 인증 실패

초기 Functions startup은 `password authentication failed for user "vscode"`로 실패했다. `localhost:5432`에 다른 프로젝트 DB가 실행 중인지 조사했고, 최종 검증 환경에서는 `vscode` credential을 정상 사용하도록 구성했다.

### 8.2 Portal CQRS URL 오류

기존 `QUEST3TIERCQRS_UI=http://localhost:7074`는 API 주소였다. UI 주소 `http://localhost:5184/quest3TierCqrs`로 세 example 파일을 수정했다.

### 8.3 `Unexpected token '<'`

runtime `env.json`이 없으면 Vite가 `/env.json` 요청에 HTML fallback을 반환한다. `loadConfig.ts`가 이를 JSON으로 parse하면서 다음 오류가 발생했다.

```text
SyntaxError: Unexpected token '<', "<!doctype ..." is not valid JSON
```

검증용 ignored `ui/public/env.json`을 생성했으며 PR에는 포함하지 않았다.

### 8.4 API port 불일치

초기 실제 `local.settings.json`에 `Host.LocalHttpPort`가 없어 Functions는 기본 `7071`을 사용했다. UI는 `7074`를 호출해 `ERR_CONNECTION_REFUSED`가 발생했다. local settings를 example 기준으로 준비하고 다음처럼 실행했다.

```bash
func host start --port 7074
```

### 8.5 CQRS DB 부재와 migration

port 수정 후 `database "quest3TierCqrs" does not exist`가 발생했다. local superuser로 DB를 만들고 owner를 `vscode`로 지정한 뒤 다음 명령으로 migration 10개를 적용했다.

```bash
node deploy/db/updateDbSchemaLocal.mjs
```

재실행 시 pending migration이 없음을 확인했다.

### 8.6 Functions Core Tools 차이

- workspace Core Tools `4.4.0`은 host 실행 전 정지했다.
- global Core Tools `4.14.0`은 DB/auth를 초기화하고 17개 function을 등록했다.
- repository tooling은 변경하지 않았다.

### 8.7 로그인 후 빈 화면

질문 API 요청이 `ERR_CONNECTION_REFUSED`로 실패했지만 loader error UI가 없어 화면이 비어 보였다. API `7074`와 DB를 실행한 후 정상화됐다.

## 9. 검증 과정과 결과

### 9.1 Production build

```bash
pnpm --filter quest3TierCqrs-ui build
pnpm --filter ui build
```

- CQRS UI production build 성공
- Portal production build 성공
- 기존 React Router/MUI `"use client"` warning은 비차단
- 기존 large chunk warning은 작업 범위 밖이라 유지

### 9.2 Functions/API

- 최종 auth: `authEntraID`
- PostgreSQL 초기화 성공
- Functions 17개 등록
- `/swagger` HTTP `200`
- token 없는 보호 API HTTP `401`
- origin `http://localhost:5184` CORS preflight HTTP `204`
- 검증 후 API를 Entra mode `7074`로 복구

### 9.3 Browser

- `http://localhost:5184/quest3TierCqrs` HTTP `200`
- 미인증 상태에서 `/login` redirect
- title `Quest 3 Tier CQRS`
- Microsoft 로그인 버튼 표시
- React root 정상 렌더링
- Vite error overlay 없음
- 사용자가 실제 Entra 로그인 후 화면 진입 확인

### 9.4 Functions 통합 테스트

이 검증은 UI component test가 아니라 실제 로컬 Functions API와 PostgreSQL을 사용하는 CQRS backend 통합 테스트다.

테스트를 실행한 worktree와 현재 디렉터리:

```text
/Users/healer/Documents/GitHub/ZBReactArchitecture/Joshua_MAINCODE-worktrees/Q3cqrsStandalone_Work
```

대상 test file:

```text
module/quest3TierCqrs/func/vitest/testQuestion.test.mjs
```

사용한 Vitest project 설정:

```text
vitest.config.ts → quest3TierCqrs/func project
```

테스트 실행 구조:

```text
Vitest의 139개 CQRS test
  → HTTP request
  → CQRS Functions API http://localhost:7074
  → local PostgreSQL database quest3TierCqrs
```

139개 테스트에는 다음 흐름이 포함된다.

- 사용자별 local 인증 token 생성
- 질문 생성과 생성 결과 확인
- 사용자별 질문 조회
- 답변 생성과 답변 목록 확인
- follow-up 질문 생성
- 공유 질문 처리
- correlation ID를 이용한 CQRS event 확인

package의 `pnpm run test:vitest`는 root Vitest include와 상대 경로가 맞지 않아 `No test files found`가 발생한다. 올바른 명령은 다음과 같다.

```bash
pnpm exec vitest run module/quest3TierCqrs/func/vitest/testQuestion.test.mjs --project quest3TierCqrs/func
```

테스트는 local HS256 token을 사용한다. 첫 PR 전 재검증에서는 shell 환경만 `authLocal`로 설정했지만 `vitest.setup.mjs`가 실제 `local.settings.json`의 `authEntraID` 값으로 다시 덮어써 139개가 인증 실패했다.

원인 확인 후 ignored local settings의 provider 한 줄을 테스트 중에만 `authLocal`로 변경했다.

```text
Test Files  1 passed (1)
Tests       139 passed (139)
Duration    1.33s
```

테스트 직후 `authEntraID`로 복구하고 Functions host도 Entra mode로 다시 시작했다.

따라서 PR의 `CQRS Functions tests passed: 139 tests`는 mock만 사용하는 단위 테스트 결과가 아니라 local API `7074`와 local CQRS DB까지 연결한 통합 테스트 결과를 의미한다.

## 10. 경고와 후속 검토 항목

- `react-helmet`의 기존 Strict Mode lifecycle warning
- local Application Insights HTTP `400` 가능성
- Azurite 미실행 시 storage health check unhealthy
- API 중단 시 loader error UI가 없어 빈 화면처럼 보이는 문제
- package-level `test:vitest` 상대 경로 문제
- Entra app registration의 `http://localhost:5184` SPA redirect URI 등록 필요
- CQRS module 전용 VS Code task 추가 여부 확인 필요

## 11. VS Code 설정을 추가하지 않은 이유

Quest 3의 `.vscode/launch.json`과 `tasks.json`은 `pnpm run dev`를 VS Code에서 시작하는 편의 wrapper다. backend, PostgreSQL, migration 또는 Chrome debugger를 시작하지 않으며 standalone 실행 필수 요소가 아니다. Jake가 동일한 개발 편의 설정을 요구할 때만 port `5184` 기준으로 추가하는 것이 적절하다.

## 12. Git과 PR에서 제외한 로컬 항목

- 이 Markdown 보고서와 PDF
- `module/quest3TierCqrs/ui/public/env.json`
- CQRS UI와 portal의 `dist/`
- `module/quest3TierCqrs/func/local.settings.json`
- `node_modules/`
- local PostgreSQL DB `quest3TierCqrs`
- 통합 테스트가 삽입한 DB 데이터

GitHub PR 파일 목록을 직접 확인했으며 최종 13개만 포함되었다. 실제 비밀번호, local settings, 보고서 및 생성물이 업로드되지 않았다. `ui/app/routes/HomePage.tsx`의 CQRS 카드 추가도 제거되어 PR에 포함되지 않는다.

## 13. 최종 Git/PR 결과

- branch: `Q3cqrsStandalone_Work`
- commits: `6b00e221`, `3df9eda5`
- base: `main`
- PR: `#63`
- 상태: Open
- commit 수: 2
- 변경 파일 수: 13
- 변경량: 289 insertions, 34 deletions
- 보고서: local untracked 유지

PR 설명에는 작업 요약, runtime URL, 검증 결과만 포함했다. 개인적으로 확인한 Jake의 설계 의도 설명은 요청에 따라 PR 본문에 넣지 않았다.
