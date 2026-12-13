# Web Workspace

## 회원 인증 통합 (2026-12-07)

- `/login`에 이메일 가입·로그인, 확인 메일 재발송, 비밀번호 찾기를 제공합니다.
- `/auth/callback`, `/auth/recovery`는 Supabase PKCE 복귀 경로입니다. 이메일 링크는
  가입/복구를 시작한 브라우저와 같은 주소(origin)에서 열어야 합니다.
- `web/.env.local`에 `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`를 설정합니다.
  공개 키만 사용하며 DB URL, secret/service-role key는 웹에 넣지 않습니다.
- Supabase에 같은 Web origin의 Site URL 및 두 복귀 경로를 허용해야 합니다.
  일반 사용자에게 확인/복구 메일을 보내려면 별도 SMTP 설정이 필요합니다.
- 소셜 로그인은 Supabase provider 설정과 `VITE_AUTH_GOOGLE_ENABLED=true` 또는
  `VITE_AUTH_KAKAO_ENABLED=true` 설정이 모두 준비된 경우에만 사용합니다.
- 로그인 후 `/api/v1/auth/me`로 Backend 회원 연결을 검증합니다. 회원과 게스트는
  별도 기록을 사용하며, 게스트 기록 이전 UI/API는 이번 통합에서 제공하지 않습니다.
- 회원 세션 상실 시 자동 guest 재발급을 하지 않습니다. 로그인 또는 명시적인
  게스트 선택이 필요합니다. 계정 변경 시 추천 상태를 비웁니다.
- `npm run test:http`는 HTTP adapter와 회원/게스트 격리 fixture를 검증합니다.
  실제 이메일 수신·사용자 로그인·토큰 갱신 성공은 별도 실계정 검증이 필요합니다.

React, Vite, TypeScript 기반 브라우저용 Today Menu 서비스입니다.

## 소유 범위

- 수정 가능: `/web/**`
- 읽기 가능: 전체 저장소
- 수정 금지: `/mobile`, `/backend`, `/data`, 루트, `/docs`, `/packages`

공통 변경은 [HANDOFF.md](./HANDOFF.md)에 요청합니다.

## 현재 상태

기존 모바일 우선 목업의 시각적 기준을 유지하면서, 화면의 추천·기록 상태는
`ApiClient`를 통해 공급합니다. 기본 실행은 외부 인프라가 필요 없는 mock이며,
HTTP mode는 NestJS `/api/v1` 계약을 직접 사용합니다. HTTP 연결 또는 응답 형식
실패 시 mock으로 자동 전환하지 않고 화면에 오류를 표시합니다.

## MVP 목표

1. 화면 단위 구조와 API 상태를 분리합니다.
2. Guest 인증 토큰을 관리합니다.
3. 추천 세션 시작·복구·답변 API를 연결합니다.
4. 서버가 반환한 질문과 선택지를 렌더링합니다.
5. 추천 결과·피드백·식사 기록 API를 연결합니다.
6. 로딩·오류·세션 만료·버전 충돌을 처리합니다.

## 실행

```powershell
npm.cmd install
npm.cmd run dev
npm.cmd run build
npm.cmd run lint
npm.cmd run test:http
```

기본값은 Backend 없이 동작하는 in-memory mock adapter입니다. 실제 NestJS API를
사용하려면 Backend를 먼저 `http://localhost:4000`에서 실행하고, Web의
`.env.local`에 다음 값을 설정합니다. `.env.local`은 저장소에 포함하지 않으며,
서버 비밀값을 Web 환경변수에 넣지 않습니다.

```text
VITE_API_MODE=http
VITE_API_BASE_URL=/api/v1
VITE_API_PROXY_TARGET=http://localhost:4000
```

`npm.cmd run dev`의 Vite proxy가 `/api/*`를 `VITE_API_PROXY_TARGET`으로
전달합니다. 배포 환경에서는 같은 origin reverse proxy를 사용하거나
`VITE_API_BASE_URL`을 공개 API base URL로 설정해야 합니다.

## 현재 구조

```text
src/api/types.ts                 공통 API 계약과 Web 표시 모델
src/api/client.ts                UI가 의존하는 ApiClient 경계
src/api/mockClient.ts            Backend 독립 개발용 mock adapter
src/api/httpClient.ts            /api/v1 HTTP adapter
src/api/storage.ts               Guest 토큰·복구 세션 ID 저장
src/state/useRecommendationFlow  추천 서버 상태와 충돌 복구
src/pages                        기존 목업의 화면 구조
```

- Guest 토큰과 진행 중인 추천 세션 ID는 탭 단위 `sessionStorage`에
  저장합니다.
- `HttpApiClient`는 Backend의 `minimumHistoryDays`, `uploadId`, meal-log
  page wrapper를 화면 모델로 정규화합니다. API가 다른 형식을 반환하면
  성공으로 처리하지 않습니다.
- `useRecommendationFlow`가 세션 생성·복구, 답변 제출, 로딩·오류와
  `sessionVersion` 충돌 시 최신 세션 재조회를 담당합니다.
- 모든 mutation은 새 `Idempotency-Key`를 만들고, 전송 실패 재시도와 guest
  token 재발급 뒤의 같은 논리 요청에서는 동일 키를 다시 사용합니다.
- 질문 수, 문구, 선택지는 컴포넌트가 아니라 API 응답을 기준으로
  렌더링합니다.
- HTTP mode의 실제 Backend e2e 검증은 Backend가 DATABASE adapter로 실행된
  환경에서 별도로 수행해야 합니다.
- `npm.cmd run test:http`은 실제 네트워크를 호출하지 않는 HTTP adapter
  fixture 검증입니다. NestJS의 eligibility, upload, meal-log page 응답
  정규화와 upload 전송 재시도의 동일 `Idempotency-Key`를 확인합니다.
