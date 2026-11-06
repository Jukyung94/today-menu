# Supabase PostgreSQL 연결

NestJS는 업무 API를 제공하고 Prisma는 Supabase PostgreSQL에 연결합니다.
클라이언트가 업무 테이블을 Data API로 직접 수정하지 않습니다.

## 연결 방식

- IPv6 사용 가능: Direct 5432
- IPv4 개발 환경: Connect 화면의 Session pooler 5432
- Migration에는 Transaction pooler 6543을 사용하지 않습니다.
- Client 연결은 동봉한 공개 Supabase CA를 sslrootcert로 지정하고
  sslmode=verify-full로 인증서와 호스트명을 검증합니다. 인증서 원본은
  https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt
  이며 2031-04-26에 만료됩니다. 인증서 회전 시 공식 Dashboard에서 갱신하세요.
- 공유 pooler 사용 시 pg_stat_ssl은 pooler→Postgres 구간을 보여줍니다.
  Node client→pooler TLS는 client stream의 encrypted/authorized 값으로 확인합니다.
  프로젝트 전체 SSL enforcement는 재부팅이 필요한 별도 운영 설정입니다.
- Prisma CLI는 DIRECT_URL을 우선 사용합니다. 기존 설정과의 호환용
  DATABASE_URL fallback은 전환 전까지만 사용하세요.

## 최초 역할 설정

기존 .env를 보존하고 data/.env에 관리 권한이 있는 기존 연결을 준비합니다.
별도 관리 연결은 SUPABASE_ADMIN_DIRECT_URL 환경변수로 지정할 수 있습니다.

    Set-Location data
    npm.cmd install
    npm.cmd run verify:bootstrap
    npm.cmd run bootstrap -- --apply

Bootstrap은 한 transaction에서 다음 작업을 수행합니다.

1. today_menu_migrator, today_menu_runtime을 생성합니다.
2. Today Menu 테이블·enum·Prisma 이력의 소유권만 migrator로 이관합니다.
3. runtime에는 애플리케이션 테이블 DML만 부여합니다.
4. PostgreSQL 16+에서는 관리 계정의 SET ROLE 권한도 명시합니다.

암호는 로컬에서 생성하고 화면에 출력하지 않습니다. 기존 역할의 암호를 임의로
변경하지 않습니다. 원래 연결과 새 역할의 복구 설정은 Git 제외 .legacy에
보관합니다. data/.env에는 migration/runtime URL을 분리하고, backend/.env에는
runtime URL과 재시작 후에도 유지할 scope secret을 설정합니다.
auth, storage, extensions 등 Supabase 관리 schema는 변경하지 않습니다.

supabase/bootstrap.sql은 psql meta-command 없는 SQL입니다. CLI가 암호를
transaction-local settings로 전달합니다. ALTER TYPE IF EXISTS나 숨김 입력을
지원하지 않는 \prompt -s를 사용하지 않습니다. 검증은 문자열 검사에 그치지 않고
로컬 PostgreSQL 호환 엔진에서 실제 SQL을 실행하여 소유권·권한·seed 보존을 확인합니다.

Bootstrap 재실행은 관리 연결과 이미 생성한 역할의 기존 암호가 필요합니다.
runtime 계정으로 역할 설정이나 migration을 실행하지 마세요.

## Migration

    npm.cmd run migrate:deploy
    npm.cmd run migrate:status

초기 migration이 이미 적용된 DB에는 후속 persistence migration만 적용합니다.
개발 seed는 seeds/development.sql이며 메뉴 24개·속성 172개를 제공합니다.
Migration 자체가 seed를 다시 실행하지는 않습니다.

## Backend 설정

PERSISTENCE_ADAPTER=DATABASE, AUTH_PROVIDER=GUEST_ONLY,
STORAGE_PROVIDER=IN_MEMORY로 시작합니다.
Guest token hash와 idempotency record는 후속 migration의 테이블을 사용합니다.
Backend 설정·API 응답은 backend/docs에서 확인할 수 있습니다.

Supabase Auth/Storage는 별도 provider 기능입니다. 실제 활성화 시에만 서버 전용
키·private bucket을 준비하며, DB URL이나 secret key는 Web/Mobile에 넣지 않습니다.
