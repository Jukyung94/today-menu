# Prisma

`schema.prisma`는 애플리케이션 모델의 기준입니다. Prisma CLI는 상위 `prisma.config.ts`에서 `DIRECT_URL`과 migration 경로를 읽습니다. `DIRECT_URL`이 없는 이전 환경에서는 DDL 권한이 있는 legacy `DATABASE_URL`을 fallback으로 읽습니다. NestJS runtime의 Prisma adapter는 별도 `DATABASE_URL`을 사용하며, bootstrap 이후 runtime URL을 Prisma CLI migration에 사용하면 안 됩니다.

생성 클라이언트의 기본 출력은 `data/generated/client`이며 Git에 포함하지 않습니다. Backend 런타임에서 사용할 때는 같은 Prisma 버전으로 생성하고 PostgreSQL driver adapter를 Backend 의존성에 선언해야 합니다. 자세한 연동 요청은 `data/HANDOFF.md`를 참고합니다.

Prisma가 표현하지 못하는 세밀한 `CHECK` 제약은 초기 migration에 직접 추가했습니다. 스키마와 migration의 테이블·컬럼·관계는 함께 유지하되, migration을 schema에서 무검토 재생성하지 않습니다.
