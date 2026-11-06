# Data Handoff Requests

## 2026-07-28 Prisma 7 데이터 계층 연동

- 대상: Backend
- 필요 사항:
  - `data/prisma/schema.prisma`에서 Prisma Client를 생성하고 Backend 패키지에 Prisma 7.9 호환 `@prisma/client`, PostgreSQL driver adapter와 driver 의존성을 선언해 주세요.
  - 배포 시 `data` 디렉터리에서 `npm run migrate:deploy`를 실행한 뒤 `seeds/development.sql`은 개발 환경에만 적용해 주세요.
  - API의 `sessionVersion`은 `recommendation_sessions.version`에 대응합니다. 답변 transaction에서 `id`, `actor_id`, 기존 `version`, `IN_PROGRESS` 상태를 함께 조건으로 잠그고 성공 시 version을 1 증가시키세요. `session_answers.session_version`에는 증가 후 확정 version을 기록하세요.
  - `selectedValues`는 string/number/boolean만 포함한 비어 있지 않은 JSON 배열로 저장하세요.
  - 완료 처리 transaction에서 결과 전체를 저장한 뒤 세션의 `status=COMPLETED`, `completed_at`, `ruleset_version`을 함께 확정하세요.
  - 각 결과의 `context_snapshot`, `food_snapshot`, `score_breakdown`, `ruleset_version`을 채우세요. `matched_tags`는 `{key,label}` 배열, `match_score`는 `0..100`, rating은 `1..5`입니다.
  - 피드백 저장 시 인증 actor가 결과 소유 세션의 actor인지 검증하세요. DB는 `resultId`와 `sessionId`의 조합 일치까지 보장합니다.
  - MealLog 요청에 `recommendationResultId`가 있으면 `source=RECOMMENDATION`, 없으면 `source=MANUAL`로 저장하세요. `photoIds`는 같은 actor가 소유하고 `READY`인 `uploaded_files`만 연결하세요.
- 변경 이유: Data MVP 스키마와 API 보완 계약의 동시성, 소유권, 추천 재현성 규칙을 Backend transaction에 반영해야 합니다.
- 호환성 영향: Prisma 7.9 계열은 Node.js `20.19+`, `22.12+` 또는 `24+`가 필요합니다. JSON/BigInt/Decimal은 API 직렬화 전에 명시적으로 number/string 정책을 적용해야 합니다.
- 요청/응답 또는 데이터 예시:

```json
{
  "contextSnapshot": {
    "contextVersion": 1,
    "category": "KOREAN",
    "mealForm": "RICE_BOWL",
    "tastes": ["SPICY"],
    "budgetMax": 12000
  },
  "scoreBreakdown": {
    "rulesetVersion": "rules-v1",
    "rules": [
      {
        "key": "tasteMatch",
        "rawScore": 1,
        "weight": 30,
        "contribution": 30
      }
    ],
    "excludedBy": []
  }
}
```

## 2026-07-28 공통 계약 보존·개인정보 정책 확인

- 대상: Coordinator | Backend
- 필요 사항: `Context.location`의 좌표 정밀도, 보존 기간, 삭제/익명화 정책과 actor soft-delete 이후 추천·식사 기록 처리 정책을 공통 운영 문서에서 결정해 주세요.
- 변경 이유: 추천 당시 context 재현 요구와 위치정보 최소 보존 원칙 사이의 운영 기준이 필요합니다.
- 호환성 영향: 향후 위치 필드 암호화·축약 또는 context migration이 필요할 수 있습니다. 현재 DB는 전달받은 context를 JSONB snapshot으로 보존합니다.
- 요청/응답 또는 데이터 예시: 정밀 좌표 대신 허용된 격자/지역 코드만 context에 전달하는 방식을 권장합니다.

## 2026-07-29 Supabase PostgreSQL Repository 전환

- 대상: Backend
- 필요 사항:
  - NestJS runtime Prisma adapter는 `DATABASE_URL`을 사용하고, Prisma CLI migration은 Data 배포 단계에서 `DIRECT_URL`을 사용해 주세요.
  - persistent NestJS 환경은 Direct 연결을 우선하고 IPv4-only이면 Supavisor Session mode `:5432`를 사용하세요. Transaction mode `:6543`은 serverless와 prepared statement 비활성화가 검증된 경우에만 runtime에서 사용하세요.
  - `guest_access_tokens` Repository를 구현해 원문 token을 저장하지 말고 UTF-8 token의 SHA-256 lowercase hex만 저장·조회하세요. 발급 기본 TTL은 30일이며 만료 또는 revoke된 token은 인증에 사용할 수 없습니다.
  - Guest→REGISTERED 전환은 actor row lock, identity 중복 확인, actor 갱신, guest token revoke를 하나의 transaction으로 처리하세요.
  - Supabase Auth JWT를 사용할 때 `sub`를 `authSubject`, 고정값 `SUPABASE`를 `authProvider`에 매핑하세요. `Actor.id`를 `sub`로 덮어쓰지 마세요.
  - in-memory `IdempotencyService`를 `idempotency_records` Repository로 교체하세요. reserve/takeover/complete는 unique key와 lease token을 사용한 compare-and-set이어야 합니다.
  - 업무 mutation과 idempotency `COMPLETED` 저장은 같은 transaction 경계에 두세요. 서로 다른 `request_hash`의 key 재사용은 conflict, 완료 record는 status/body와 허용된 header를 replay하세요.
  - Guest token은 최소 매일, idempotency record는 최소 매시간 만료 batch cleanup을 실행하세요. cleanup은 여러 인스턴스가 동시에 실행해도 안전해야 합니다.
  - 업로드에는 `storageProvider='SUPABASE'`, Supabase bucket ID와 상대 object key를 저장하세요. object 작업은 Storage API로 수행하고 `storage.objects`를 Prisma로 수정하지 마세요.
- 변경 이유: Backend 재시작과 다중 인스턴스에서도 guest 인증과 `Idempotency-Key` 동작을 유지하고 Supabase PostgreSQL을 단일 영속 저장소로 사용해야 합니다.
- 호환성 영향: Auth/Idempotency Repository 인터페이스가 hash 조회, lease 획득과 transaction-aware complete를 지원하도록 변경되어야 합니다. `response_headers`에는 인증정보·cookie·request ID를 저장하면 안 됩니다.
- 요청/응답 또는 데이터 예시:

```text
reserve(scope, method, path, keyHash, requestHash, leaseToken, lockedUntil, expiresAt)
  -> ACQUIRED | IN_PROGRESS | REPLAY | HASH_CONFLICT

complete(recordId, leaseToken, responseStatus, responseBody, safeHeaders)
  -> updated row count must be 1
```

## 2026-07-29 Supabase 프로젝트 연결 입력 요청

- 대상: Coordinator | Backend
- 필요 사항:
  - Supabase project ref, region, DB network가 IPv6를 지원하는지 여부를 확정해 주세요.
  - secret manager에 `DATABASE_URL`용 `today_menu_runtime` 암호와 `DIRECT_URL`용 `today_menu_migrator` 암호를 별도로 등록해 주세요.
  - Data bootstrap 실행에만 사용할 관리자 Direct URL을 안전하게 제공하고 실행 후 저장하지 마세요.
  - Auth 단계에서 `SUPABASE_URL`, 서버 전용 Storage 작업에 필요한 key 종류와 JWT 검증 설정을 확정해 주세요. service-role secret은 Web/Mobile에 제공하면 안 됩니다.
  - `IDEMPOTENCY_SCOPE_SECRET`을 Backend secret manager에 등록해 주세요. anonymous scope와 key 재사용 범위는 2026-11-05 Repository contract에서 확정했습니다.
- 변경 이유: 외부 Supabase 프로젝트와 credentials가 현재 없으므로 bootstrap·migration·Auth·Storage의 실제 원격 적용에는 프로젝트별 입력이 필요합니다.
- 호환성 영향: Direct endpoint는 기본 IPv6이며 IPv4-only runner는 Session pooler를 사용해야 합니다. anonymous scope는 secret-protected HMAC으로 raw client address를 저장하지 않습니다.
- 요청/응답 또는 데이터 예시:

```dotenv
DATABASE_URL=postgresql://today_menu_runtime.[PROJECT_REF]:***@[REGION].pooler.supabase.com:5432/postgres?sslmode=require
DIRECT_URL=postgresql://today_menu_migrator:***@db.[PROJECT_REF].supabase.co:5432/postgres?sslmode=require
SUPABASE_URL=https://[PROJECT_REF].supabase.co
SUPABASE_SERVICE_ROLE_KEY=***
```

실제 secret 값은 저장소 파일에 커밋하지 않습니다.

## 2026-11-05 Supabase 영속 Repository 구현·통합 순서

- 대상: Backend | Coordinator
- 필요 사항:
  - Data contract 기준 파일은 `data/prisma/schema.prisma`, migration은 `data/migrations/20260729000100_supabase_persistence/migration.sql`, 구현 알고리즘은 `data/reference/PERSISTENCE.md`입니다. Backend는 이 경로를 읽기 전용으로 참조하세요.
  - 적용 순서는 Coordinator가 `data/supabase/bootstrap.sql`을 관리자 Direct 연결로 실행하고, migrator `DIRECT_URL`로 `migrate status`/`migrate deploy`를 수행한 다음 Backend의 PostgreSQL Repository를 배포하는 순서입니다. 초기 migration은 이미 원격 DB에 적용돼 있으므로 수정하거나 재적용하지 마세요.
  - `GuestAccessTokenRepository.findActiveByTokenHash`는 `token_hash`, `revoked_at IS NULL`, `expires_at > now()`, actor soft-delete 조건을 단일 조회로 적용하세요. `revokeActiveForActor`는 Guest→REGISTERED transaction 안에서 실행해야 합니다.
  - `IdempotencyRepository.reserve`, `takeOverExpiredLease`, `complete`, `deleteExpired`를 transaction-aware API로 제공하세요. `complete`는 record ID·`IN_PROGRESS` status·lease UUID를 모두 조건으로 비교해야 합니다.
  - hash contract는 token/key=`SHA-256(UTF-8 원문)`, authenticated scope=`SHA-256("actor:v1:" + actorId)`, anonymous scope=`HMAC-SHA-256(IDEMPOTENCY_SCOPE_SECRET, "anonymous:v1\\n" + trustedClientAddress + "\\n" + normalizedUserAgent)`입니다. 모든 digest는 lowercase hex 64자입니다.
  - request hash는 `apiVersion`, uppercase method, canonical path, canonical query, RFC 8785 JCS body를 LF로 결합한 UTF-8 SHA-256입니다. query/body가 달라지면 같은 key는 conflict여야 합니다.
  - `/auth/guest` replays access token을 포함할 수 있으므로 anonymous scope에는 Backend secret으로 보호된 HMAC을 사용해야 합니다. plain IP, access token, Idempotency-Key 원문을 DB·log·observability에 저장하지 마세요.
  - `idempotency_records`는 `IN_PROGRESS` lease 30초, completed TTL 24시간을 기본으로 합니다. Guest token은 30일 TTL이고 revoke 후 7일 보존합니다. Backend scheduler는 token을 매일, idempotency record를 매시간 batch cleanup하세요.
- 변경 이유: 기존 main Backend는 in-memory Auth/Idempotency 구현이므로 재시작·다중 인스턴스·실제 Supabase Session pooler에서 안전하지 않습니다. Data migration은 이 구현을 위한 영속 제약만 제공합니다.
- 호환성 영향: bootstrap은 Today Menu `public` 객체와 `_prisma_migrations`의 owner를 `today_menu_migrator`로 이관하고 `PUBLIC`/Data API role grant를 회수합니다. 적용 전 Coordinator가 전체 migration SQL과 기존 grant/owner를 검토해야 합니다.
- 요청/응답 또는 데이터 예시:

```text
reserve: INSERT ... ON CONFLICT DO NOTHING RETURNING record
existing IN_PROGRESS: UPDATE ... WHERE id=? AND locked_until<=now() RETURNING record
complete: UPDATE ... WHERE id=? AND status='IN_PROGRESS' AND lease_token=?
replay: completed response status/body + safe replay headers only
```
