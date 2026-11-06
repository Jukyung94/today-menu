# Today Menu

선택형 질문으로 조건을 수집하고 메뉴 세 가지를 추천하는 MVP입니다.
Web은 NestJS API를 호출하고, 업무 데이터는 Prisma를 통해 Supabase PostgreSQL에
저장합니다. 로컬 Ollama는 추천 이유를 생성하며, 실패하면 기본 설명을 반환합니다.

| 경로 | 역할 |
|---|---|
| web/ | React/Vite 웹과 HTTP API client |
| backend/ | NestJS API, Guest 인증, 추천, 기록, Ollama |
| data/ | Prisma 스키마, migration, 개발 seed, DB 역할 설정 |
| mobile/ | React Native CLI 초기 구현 — 현재 보류 |
| packages/ | 향후 공유 계약과 클라이언트 |

작업공간 소유권은 [WORKSPACES.md](./WORKSPACES.md)를 따릅니다.
현재 API 응답 기준은 [Backend API 계약](./backend/docs/API_CONTRACT.md)입니다.

## 로컬 실행

Node.js 22.12+ 또는 24와 npm을 사용합니다. 최초에는 각 작업공간에서
npm.cmd install을 실행합니다. .env 파일은 Git에서 제외됩니다.
기존 설정을 덮어쓰지 말고, 새 환경에는 각 영역의 .env.runtime.example을 참고하세요.

이미 DB를 준비한 환경에서는 터미널 두 개로 실행합니다.

    npm.cmd run dev:backend

    npm.cmd run dev:web

- Web: http://localhost:5173
- API: http://localhost:4000/api/v1
- Web의 .env.local: VITE_API_MODE=http, VITE_API_BASE_URL=/api/v1
- Ollama: LLM_PROVIDER=OLLAMA, 설치한 모델명을 OLLAMA_MODEL에 지정합니다.
  최초 모델 로딩이 시간 예산을 넘으면 기본 설명으로 정상 진행됩니다.

## 새 개발 DB 준비

[Data의 Supabase 안내](./data/supabase/README.md)를 따릅니다.
이미 적용한 migration은 수정하거나 초기화하지 않습니다.
data/.env의 DIRECT_URL은 migration 계정, DATABASE_URL은 runtime 계정입니다.
Backend는 runtime URL과 재시작 후에도 유지되는 IDEMPOTENCY_SCOPE_SECRET을 사용합니다.

## 검증

    npm.cmd run build:backend
    npm.cmd run test:backend
    npm.cmd run build:web
    npm.cmd run lint:web
    npm.cmd run test:web
    npm.cmd run verify:data

npm.cmd run smoke:integration은 실제 개발 DB에 검증용 Guest와 추천·식사 기록을
추가합니다. 별도 테스트 서버를 재시작하여 인증·기록·중복 요청 replay가 유지되는지
확인합니다. 검증용 데이터는 남으며, 결과 요약은 Git 제외 .legacy에 저장됩니다.

Supabase 로그인·실제 사진 저장·모바일 전체 흐름은 후속 작업입니다.
