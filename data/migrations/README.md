# Migrations

Prisma가 timestamp 이름 순서로 적용하는 PostgreSQL migration을 관리합니다.

- `20260728000100_initial/migration.sql`: MVP 10개 테이블, enum, index, FK, JSON/범위/상태 `CHECK` 제약
- `20260729000100_supabase_persistence/migration.sql`: guest token hash, 다중 인스턴스 idempotency, Supabase Storage 식별자 보강, `PUBLIC`·Data API 역할 권한 회수. 기존 initial migration이 `postgres` 소유인 Supabase 프로젝트는 먼저 `supabase/bootstrap.sql`을 실행해야 합니다.
- `migration_lock.toml`: PostgreSQL provider 고정

적용:

```powershell
Set-Location data
npm.cmd run migrate:deploy
```

운영·공유 DB에는 `prisma migrate dev`나 `db push`를 사용하지 않습니다. 이미 적용된 디렉터리는 수정하지 말고 후속 timestamp migration을 추가합니다. Supabase 배포는 migration 역할의 `DIRECT_URL` 또는 IPv4-only 환경의 Session-pooler URL로 `migrate deploy`만 실행합니다. `DIRECT_URL`을 설정하지 않은 legacy 프로젝트만 DDL 권한이 있는 `DATABASE_URL` fallback을 사용할 수 있습니다.
