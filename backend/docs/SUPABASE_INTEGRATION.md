# Supabase Integration Boundary

통합 보완: Guest token 조회 테이블에는 hash만 저장합니다. 중복 요청 응답에 포함되는
accessToken도 그대로 DB에 저장하지 않고 AES-256-GCM으로 암호화합니다. 키는 안정적인
서버 전용 IDEMPOTENCY_SCOPE_SECRET에서 별도 용도로 파생합니다. 재시작 후 같은 응답을
재전송할 수 있도록 이 secret을 보존해야 합니다. 기존 개발 replay 기록의 전환은
scripts/encrypt-auth-replays.mjs로 수행했으며 token 값은 출력하지 않습니다.

2026-11-06 통합 검증에서는 Supabase runtime 계정 및 CA 인증서 검증 TLS 연결,
실제 Ollama 추천 이유 생성, Backend 재시작 후 인증·기록·idempotency replay를 확인했습니다.

## 책임 분리

- NestJS는 API, 인증 actor 매핑, transaction, 추천 규칙과 업무 유스케이스를
  소유합니다.
- PostgreSQL 업무 테이블은 Prisma Repository로만 접근합니다.
- Supabase Auth와 Storage는 Provider adapter로 연결합니다.
- Edge Functions, 클라이언트 직접 DB CRUD, Realtime, RAG/pgvector는 현재 범위에
  포함하지 않습니다.

## Auth 2차 단계

`AUTH_PROVIDER=GUEST_AND_SUPABASE`일 때 Bearer token은 다음 순서로 처리됩니다.

1. guest token의 SHA-256 hash를 Repository에서 조회합니다.
2. guest token이 아니면 Supabase Auth `getClaims()`로 JWT signature와 만료를
   검증합니다.
3. `iss`가 정확히 `${SUPABASE_URL}/auth/v1`인지, `exp`가 미래인지, `sub`가 비어
   있지 않은 문자열인지 다시 확인합니다.
4. `sub`를 `Actor(authProvider="SUPABASE", authSubject=sub)`에 upsert하고 내부
   actor UUID로 권한을 판단합니다.

Supabase 프로젝트가 비대칭 signing key를 사용하면 Auth의 JWKS endpoint는
`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`입니다. signing key 회전 시 JWKS
cache 전파 시간을 운영 절차에 반영해야 합니다. 실제 URL과 secret이 없으면
Supabase Provider를 활성화하지 않으며 가짜 JWT 또는 fallback secret을 사용하지
않습니다.

Guest access token 원문은 Repository나 DB에 저장하지 않습니다. 고엔트로피 원문의
SHA-256 lowercase hex만 `guest_access_tokens.token_hash` lookup key로 사용합니다.
`PERSISTENCE_ADAPTER=DATABASE`에서는 만료/revoke/actor soft-delete 조건을 한
query로 확인하고, 성공 시 `last_used_at`만 갱신합니다. 이 adapter는 Data 소유
Supabase persistence migration이 적용된 뒤에만 배포할 수 있습니다.

## Persistent idempotency

모든 mutation은 `Idempotency-Key`를 사용합니다. PostgreSQL adapter는 원문 key나
익명 client address를 저장하지 않습니다.

- key/request hash는 SHA-256 lowercase hex입니다.
- actor scope는 internal actor UUID에서 계산합니다.
- `/auth/guest` 같은 익명 요청은 server-only `IDEMPOTENCY_SCOPE_SECRET` HMAC으로
  scope를 계산합니다.
- `IN_PROGRESS` lease는 30초이며 만료 lease만 CAS로 takeover합니다.
- 업무 mutation과 `COMPLETED` response 저장은 같은 Prisma transaction입니다.
- completed response는 status/body와 `location`처럼 명시적으로 안전한 header만
  replay합니다. Authorization, cookie, request ID는 저장하지 않습니다.

## Storage

`ObjectStorageProvider`는 bytes 저장과 storage provider/bucket/object key 반환만
담당합니다. `UploadRepository`는 checksum, byte size, 상태와 object locator를
업무 DB에 기록합니다.

- `STORAGE_PROVIDER=IN_MEMORY`: 로컬 테스트용이며 재시작 시 bytes가 사라집니다.
- `STORAGE_PROVIDER=SUPABASE`: 서버 전용 Supabase client가 private bucket에
  업로드합니다.

`SUPABASE_SECRET_KEY`는 NestJS 서버 secret manager에만 배치합니다. Web/Mobile에
노출하거나 공개 접두사가 있는 환경변수로 전달하지 않습니다. 운영 전 bucket
생성, 용량/MIME 정책, object 정리 보상 transaction과 signed download URL 정책을
확정해야 합니다.
