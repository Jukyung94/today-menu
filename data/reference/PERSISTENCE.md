# Auth 및 Idempotency 영속 계약

## Guest access token

`guest_access_tokens`에는 원문 bearer token을 저장하지 않습니다.

1. Backend가 충분한 엔트로피의 opaque token을 생성합니다.
2. 응답에는 원문을 한 번만 반환합니다.
3. UTF-8 token bytes의 SHA-256 lowercase hex를 `token_hash`에 저장합니다.
4. 인증 요청에서도 같은 방식으로 hash한 뒤 unique index로 조회합니다.
5. 조회 query는 `revoked_at IS NULL`, `expires_at > now()`, `actors.deleted_at IS NULL`을 모두 확인합니다. 조회된 actor의 `kind`도 API가 기대하는 유형과 일치해야 합니다.
6. 성공한 인증은 필요한 경우에만 `last_used_at`을 갱신합니다. 원문 token과 hash 전 입력은 log에 남기지 않습니다.

MVP 기본 TTL은 발급 후 30일입니다. Guest→REGISTERED 전환, 로그아웃 또는 침해 의심 시 `revoked_at`을 설정합니다. 정리 job은 최소 매일 다음 기준으로 삭제합니다.

- `expires_at < now()`
- 또는 `revoked_at < now() - interval '7 days'`

원문 token, token prefix, 인증 header는 로그·DB·관측 이벤트에 남기지 않습니다.

## Actor와 Supabase Auth

- Supabase JWT `sub`는 `actors.auth_subject`에 문자열로 저장합니다.
- `auth_provider`는 대문자 `SUPABASE`로 정규화합니다.
- `Actor.id`는 내부 UUID로 유지하며 JWT `sub`와 동일하게 강제하지 않습니다.
- 기존 `(auth_provider, auth_subject)` unique 제약이 한 identity가 여러 actor에 연결되는 것을 막습니다.

Guest 전환 transaction:

1. Guest actor를 `SELECT ... FOR UPDATE`로 잠급니다.
2. 같은 `SUPABASE/sub` identity가 다른 actor에 존재하는지 확인합니다.
3. 없으면 `kind=REGISTERED`, provider, subject를 원자적으로 갱신합니다.
4. 해당 actor의 활성 guest token을 모두 revoke합니다.
5. 이미 존재하면 자동 재지정하지 않고 명시적인 계정 병합 또는 conflict로 처리합니다.

`actors_auth_identity_key`는 `(auth_provider, auth_subject)`의 중복을 차단합니다. PostgreSQL unique 제약은 NULL을 서로 다르게 취급하므로 guest actor의 두 identity column이 모두 NULL인 것은 허용되며, `REGISTERED` actor는 initial migration의 check 제약에 따라 `auth_subject`가 필요합니다.

## Idempotency

`idempotency_records`는 다중 Backend 인스턴스가 공유하는 lease 기반 상태 저장소입니다.

- 원문 `Idempotency-Key` 대신 UTF-8 원문의 SHA-256 lowercase hex를 `idempotency_key_hash`에 저장합니다. 길이·형식 검증을 마친 header만 hash합니다.
- `request_hash`는 `apiVersion`, uppercase HTTP method, canonical path, canonical query, RFC 8785 JSON Canonicalization Scheme(JCS) body를 LF로 결합한 UTF-8 bytes의 SHA-256 lowercase hex입니다. body가 없으면 JCS body 위치는 빈 문자열입니다.
- 인증 요청은 `scope_type=ACTOR`, `actor_id`, 그리고 `SHA256("actor:v1:" + actorId)`인 `scope_hash`를 사용합니다.
- `/auth/guest`처럼 인증 전 요청은 `scope_type=ANONYMOUS`, `actor_id=NULL`을 사용합니다. `scope_hash`는 원문 IP를 저장하지 않도록 `HMAC-SHA256(IDEMPOTENCY_SCOPE_SECRET, "anonymous:v1\n" + trustedClientAddress + "\n" + normalizedUserAgent)`의 lowercase hex로 계산합니다. proxy를 신뢰하지 않으면 `trustedClientAddress`에 전달 헤더를 사용하지 않습니다.
- 기본 완료 record TTL은 24시간, 처리 lease는 30초를 권장합니다.

처리 algorithm:

1. unique `(scope_type, scope_hash, http_method, request_path, idempotency_key_hash)`로 `IN_PROGRESS`, 새 UUID `lease_token`, `locked_until`, `expires_at`을 `INSERT ... ON CONFLICT DO NOTHING RETURNING` 합니다.
2. insert가 0행이면 같은 key row를 새 statement에서 읽습니다.
3. `request_hash`가 다르면 `IDEMPOTENCY_KEY_REUSED` conflict입니다.
4. `COMPLETED`이면 저장된 status/body와 허용된 header만 replay합니다.
5. `IN_PROGRESS`이고 lease가 유효하면 처리 중 응답을 반환합니다.
6. lease가 만료되었으면 `WHERE id = ? AND status = 'IN_PROGRESS' AND locked_until <= now()` 조건으로 새 UUID lease와 `locked_until`을 갱신해 원자적으로 획득합니다. 0행이면 다시 읽습니다.
7. 업무 mutation과 idempotency 완료 갱신은 같은 DB transaction에서 처리합니다. 완료 갱신은 `WHERE id = ? AND status = 'IN_PROGRESS' AND lease_token = ?`를 사용해 오래된 worker의 write를 막습니다.
8. 예외로 업무 transaction이 rollback되면 idempotency insert/완료도 rollback합니다. 처리 시작 전에 실패한 경우만 row를 삭제하거나 lease 만료 후 재시도할 수 있게 둡니다.

`response_headers`에는 replay에 꼭 필요한 안전한 header만 저장합니다. `Authorization`, cookie, request ID와 hop-by-hop header는 저장하지 않습니다.

정리 job은 최소 매시간 `expires_at < now()`인 record를 batch delete합니다. PostgreSQL row에 자동 TTL은 없으므로 Backend scheduler 또는 플랫폼 scheduler가 담당합니다. 이번 단계에서는 `pg_cron` 확장을 요구하지 않습니다.

`IDEMPOTENCY_SCOPE_SECRET`은 Backend secret manager에만 두며 Web/Mobile과 저장소 파일에 두지 않습니다. 동일 key 재사용 범위는 `scope + method + canonical path`입니다.
