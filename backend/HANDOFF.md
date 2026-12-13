# Backend Handoff Requests

## 2026-11-29 LLM 속도 개선 통합

- 대상: Coordinator
- 같은 gpt-oss:20b에서 원인 측정과 일괄 요청·성공 캐시·중복 생성 합치기를 적용했습니다.
- 이전의 15초/20초 및 후보별 순차 호출 설명은 아래 성능 문서의 현재 설정으로 대체합니다.
- 로컬 설정은 8초 예산, 10분 모델 유지, 시작 시 비동기 워밍업입니다.
- Provider/Service 단위 실측: 일괄 생성 1,067.94ms, 캐시 응답 0.09ms.
- Backend build, 43개 테스트와 실제 DB/Ollama 재시작 smoke를 통과했습니다.
- 세부 수치·리소스·재현 명령은 docs/LLM_PERFORMANCE.md에 있습니다.
- DB 밖 신규 음식 생성은 구현하지 않았으며 후속 범위로 유지합니다.

## 2026-11-05 Supabase 영속 Repository 적용 순서

- 대상: Data | Coordinator
- 현재 Backend 구현:
  - `PERSISTENCE_ADAPTER=DATABASE`에서는 Prisma 기반 Auth, Conversation,
    Recommendation, Feedback, MealLog, Upload metadata Repository와
    `idempotency_records` adapter를 사용합니다.
  - guest bearer token은 원문 대신 UTF-8 SHA-256 lowercase hex만
    `guest_access_tokens.token_hash`로 저장·조회합니다.
  - Idempotency-Key 원문도 SHA-256 hash만 저장하며, reserve/takeover/complete는
    lease UUID와 compare-and-set 조건을 사용합니다. 업무 mutation과 완료 응답은
    같은 Prisma transaction에서 확정합니다.
- Data 적용 요청:
  1. Data 소유 migration
     `data/migrations/20260729000100_supabase_persistence/migration.sql`을 main에
     반영하고, Coordinator가 검토한 Direct migration 계정으로 적용해 주세요.
     이 migration의 `guest_access_tokens`, `idempotency_records`,
     `guest_token_hash_algorithm`, `idempotency_scope_type`,
     `idempotency_status` 계약을 Backend가 사용합니다.
  2. 초기 migration은 수정하거나 재적용하지 마세요. Backend는 `/data`의 schema,
     seed, migration을 변경하거나 실행하지 않습니다.
  3. 적용 전에는 DATABASE 모드를 배포하지 마세요. 현재 main에 이 객체들이 없는
     환경에서 guest auth/idempotency DB adapter는 의도적으로 동작하지 않습니다.
- Coordinator 준비 사항:
  - runtime용 `DATABASE_URL`과 migration 전용 `DIRECT_URL`을 분리해 secret
    manager에 등록하세요. Backend runtime은 `DATABASE_URL`만 사용합니다.
  - `IDEMPOTENCY_SCOPE_SECRET`을 Backend server secret으로 등록하세요. 이 값은
    익명 `/auth/guest` replay scope를 HMAC으로 만들며 Web/Mobile이나 저장소에
    노출하면 안 됩니다.
  - Supabase Auth/Storage를 활성화할 때만 서버 전용 `SUPABASE_URL`,
    `SUPABASE_SECRET_KEY`, `SUPABASE_STORAGE_BUCKET`을 제공하세요.
- 계약 세부:
  - actor scope: `SHA256("actor:v1:" + actorId)`
  - anonymous scope:
    `HMAC-SHA256(IDEMPOTENCY_SCOPE_SECRET, "anonymous:v1\\n" + trustedClientAddress + "\\n" + normalizedUserAgent)`
  - request hash: `v1`, uppercase method, canonical path, canonical query,
    canonical JSON body를 LF로 연결한 UTF-8 SHA-256
  - guest token TTL 30일, revoke 후 보존 7일; idempotency lease 30초, 완료
    record TTL 24시간입니다.

## 2026-11-05 API 계약 확인 요청

- 대상: Coordinator
- 필요 사항: Backend는 아래 error code와 status를 구현했습니다. 공통 API 계약에
  반영 여부를 확인해 주세요.
  - mutation에 `Idempotency-Key`가 없으면 `400 IDEMPOTENCY_KEY_REQUIRED`
  - 같은 scope/method/path/key에서 요청 fingerprint가 다르면
    `409 IDEMPOTENCY_KEY_REUSED`
  - 유효 lease가 처리 중이면 `409 IDEMPOTENCY_REQUEST_IN_PROGRESS`
  - 동일 fingerprint의 완료 요청은 원래 status/body와 안전한 `location` header만
    replay하며 `Idempotency-Replayed: true`를 추가합니다.
- 영향: API schema 변경이 아니라, Web/Mobile이 mutation retry를 구현할 때 사용할
  확정 error semantics입니다. 현재 Backend 예시는
  [docs/API_CONTRACT.md](./docs/API_CONTRACT.md)에 있습니다.
- Web 호환 보완: `GET /meal-logs` item과 `POST /meal-logs` 성공 응답은
  `recommendationResultId` 또는 `foodId` 기반 기록에 선택적
  `food: {id,name,category,imageUrl?}`를 포함합니다. `customFoodName`은 그대로
  유지합니다.

## 2026-11-05 Supabase Auth 및 Storage 후속 결정

- 대상: Coordinator
- 필요 사항:
  - Supabase JWT signing-key rotation/JWKS cache 정책, trusted proxy 설정,
    guest→registered actor 전환 UX를 확정하세요.
  - private Storage bucket의 크기/MIME/보존/삭제 및 object upload 성공 후 metadata
    save 실패 시 보상 처리 정책을 확정하세요.
- 현재 상태: Supabase Auth는 `iss`/`exp`/`sub` 검증 및 internal
  `Actor.authSubject` mapping 경계까지만 구현되어 있습니다. Storage도 server-only
  provider 경계만 구현되어 있으며 credentials 없이 기본값은 in-memory입니다.

## 2026-11-05 Local Ollama 선택 기능

- 대상: Coordinator
- 현재 상태: `LLM_PROVIDER=OLLAMA`일 때 Backend가 로컬 `/api/chat`을 통해
  추천 이유만 생성합니다. 모델명은 `OLLAMA_MODEL`로 명시하며 기본값은
  `DISABLED`입니다. Ollama가 없거나 timeout/HTTP 오류/빈 응답이면 기존 규칙
  문구로 fallback하므로 공개 API 계약은 변하지 않습니다.
- 운영 확인 사항:
  - cold model load는 추론 시간과 별개로 수십 초가 걸릴 수 있습니다. Backend의
    기본 한 후보 timeout은 15초, 한 추천의 전체 budget은 20초이며 25초를 넘지
    않게 제한합니다.
  - `gpt-oss:20b`는 실행 예시일 뿐 설정값으로 고정하지 않습니다. gpt-oss의
    `think=low`는 `OLLAMA_THINK_LEVEL=low`로 선택할 수 있고, 다른 모델에는
    비워 두세요.
  - 로컬 Ollama 주소를 외부 공개 proxy로 노출하는 endpoint는 제공하지 않습니다.
    서버 내부 수동 확인은 `npm.cmd run ollama:smoke`만 사용합니다.
