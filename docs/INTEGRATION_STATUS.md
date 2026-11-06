# Supabase / Ollama integration — 2026-11-06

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
