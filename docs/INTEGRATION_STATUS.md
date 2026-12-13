# Supabase / Ollama integration — 2026-11-06

## 2026-12-07 이메일 인증 통합 업데이트

- 별도 Web 작업공간의 이메일 가입/로그인/재발송/비밀번호 복구와 PKCE callback,
  회원 세션/명시적 guest 선택을 현재 실행 프로젝트에 선별 통합했습니다.
- Backend에 `GET /api/v1/auth/me`, Supabase 서명/issuer/expiry/audience/role/UUID/
  인증수준/비익명 회원 claim 검증 및 삭제 회원 재활성화 방지를 반영했습니다.
- Auth 검증용 publishable key와 Storage 서버 secret을 분리했습니다. 로컬
  Backend는 `GUEST_AND_SUPABASE`, `DATABASE`, `OLLAMA`를 사용합니다.
- 회원 기록은 guest 기록과 별개입니다. 미완성 guest migration은 통합하지 않았으며
  UI에도 노출하지 않습니다. Data 스키마/migration과 원격 계정 설정은 바꾸지 않았습니다.
- LLM batch/cache/warmup, TypeScript 개발 loader 및 사용자 환경 예제 변경을 보존했습니다.
- 검증: Backend build + 12 suites / 56 tests + dev startup 통과; Web build/lint/
  HTTP·auth fixtures 통과. 실제 브라우저에서 이메일 로그인/가입/복구 화면 확인,
  Web `/login` 및 API proxy health 200, 인증 없는 `/auth/me` 401을 확인했습니다.
- 실제 사용자의 가입 확인 메일 수신·로그인·refresh·OAuth 성공은 아직 미검증입니다.
  Supabase redirect URL 등록은 사용자가 완료했다고 알려 주었습니다.
- npm audit는 기존 Web 의존성의 high 경고 5건을 보고했습니다(라우터/Vite 및
  간접 개발 의존성). 신규 Supabase 패키지 경고는 없으며, 운영 전 별도 보완이 필요합니다.
- 변경은 미커밋 로컬 상태입니다. 기존 작업공간을 덮어쓰거나 push/merge하지 않았습니다.

아래 내용은 이전 통합 체크포인트 기록입니다.

Data·Backend·Web 담당 작업을 통합한 개발용 체크포인트입니다.

## Completed

- 기존 initial migration의 checksum을 유지했습니다.
- 후속 persistence migration을 개발 Supabase에 적용했습니다.
- migration/runtime 계정을 분리하고 기존 앱 테이블·enum·Prisma 이력의 소유권을
  migrator로 이관했습니다. runtime은 DML만 허용하며 schema CREATE 권한이 없습니다.
- CA 및 호스트명 검증을 사용한 client→Session pooler TLS 1.3 연결을 확인했습니다.
- 초기 메뉴 24개와 음식 속성 172개를 보존했습니다.
- Guest token hash, idempotency lease/CAS/replay, mutation transaction을 DB에 연결했습니다.
- 인증 replay 응답의 bearer token은 AES-256-GCM으로 암호화하며 기존 검증 기록도 전환했습니다.
- Web은 HTTP 모드이며 /api 개발 proxy로 Backend에 연결합니다.
- Ollama gpt-oss:20b는 추천 이유만 생성합니다. cold load/실패에는 기본 설명으로 진행합니다.

## Validation

- Backend build: passed
- Backend tests: 10 suites / 35 tests passed
- Web build, lint, HTTP contract fixtures: passed
- Data schema validation, 2 migrations fresh replay, seed rerun, constraints: passed
- Bootstrap SQL execution, ownership/runtime privilege checks, seed preservation: passed
- 실제 DB + Ollama smoke: 3 recommendations / 3 generated reasons
- Backend 재시작 후 기존 Guest token, completed session, meal log, idempotency replay 유지
- 같은 key의 meal 재시도는 1개만 생성, 다른 body에 재사용하면 409
- Web 문서 및 /api/v1/health proxy 응답: HTTP 200

## Local services and configuration

- Web: http://127.0.0.1:5173/
- Backend: http://localhost:4000/api/v1
- Ollama: http://127.0.0.1:11434
- data/.env: migration DIRECT_URL / runtime DATABASE_URL
- backend/.env: runtime DATABASE_URL, stable IDEMPOTENCY_SCOPE_SECRET, Ollama settings
- web/.env.local: HTTP mode; DB credentials are not present

실제 credentials는 Git 제외 파일에만 있습니다. 기존 설정과 역할 복구 정보는 Git 제외
.legacy/supabase-bootstrap-*에 보관됩니다. 사용자 변경이 있는 기존 .env.example 세 파일은
보존하고 커밋 대상에서 제외합니다. 새 환경의 예시는 .env.runtime.example을 사용합니다.

실제 DB 검증은 검증용 Guest·추천·식사 기록을 추가합니다. 마지막 성공 결과는
.legacy/last-integration-smoke.json에 있으며 token이나 DB password는 포함하지 않습니다.
실패한 시도에서 만들어진 검증용 기록도 개발 DB에 남아 있습니다.

## Remaining

- 전체 브라우저 UI 시나리오의 수동 QA
- Supabase 사용자 로그인·계정 전환·Storage 사진 보존 정책
- 운영 배포와 프로젝트 SSL enforcement/인증서 회전 정책
- Mobile: 계속 보류
