# Today Menu Backend

개발 실행은 Node watch와 ts-node의 TypeScript compiler를 사용합니다.
NestJS의 생성자 의존성 주입에 필요한 emitDecoratorMetadata를 유지하기 위한 설정입니다.
esbuild 기반 tsx로 실행하면 정상 import된 서비스도 런타임 의존성이 undefined가 될 수 있습니다.
개발 loader의 기동 검증은 npm.cmd run test:startup으로 실행합니다.

Today Menu MVP의 공용 API를 제공하는 NestJS + TypeScript 모듈형 모놀리스입니다.

## 현재 구현 범위

- `Auth`: 교체 가능한 Repository 기반 guest actor 및 Bearer token
- `Conversation`: 추천 세션, 고정 질문, `sessionVersion` 낙관적 동시성
- `Recommendation`: 규칙 기반 점수 계산, 추천 결과 저장
- `Preference`: 서로 다른 식사 기록 일수 기반 개인화 추천 자격
- `Feedback`: 추천 결과별 사용자 행동 저장
- `MealLog`: 식사 기록 생성 및 페이지 조회
- `Upload`: 교체 가능한 Object Storage Provider와 메타데이터 Repository
- `Llm`: Provider 인터페이스와 규칙 기반 설명 fallback

Repository와 Provider는 환경변수로 in-memory 또는 PostgreSQL/Supabase
adapter를 선택합니다. 테스트 기본값은 외부 인프라가 필요 없는 in-memory입니다.

## 실행

```powershell
npm.cmd install
npm.cmd run dev
```

기본 주소는 `http://localhost:4000/api/v1`입니다.

```powershell
npm.cmd run build
npm.cmd test
```

Prisma Client는 build/test 전에 Data 작업공간의
`data/prisma/schema.prisma`를 읽어 Backend 전용 출력으로 생성합니다. 분리된
backend-only worktree에서는 이전에 동기화된 schema cache로 in-memory build/test를
계속할 수 있지만, DATABASE 배포 전에는 반드시 Data 소유 schema로 다시 생성해야
합니다. 스키마와 migration의 소유권은 계속 Data 작업공간에 있으며 Backend는 이를
수정하지 않습니다.

## Adapter 설정

| 환경변수 | 값 | 동작 |
|---|---|---|
| `PERSISTENCE_ADAPTER` | `IN_MEMORY` | 프로세스 메모리 Repository 사용(기본값) |
| `PERSISTENCE_ADAPTER` | `DATABASE` | Prisma 7 + `@prisma/adapter-pg` Repository 사용 |
| `AUTH_PROVIDER` | `GUEST_ONLY` | guest Bearer token만 허용(기본값) |
| `AUTH_PROVIDER` | `GUEST_AND_SUPABASE` | guest token 이후 Supabase JWT도 검증 |
| `STORAGE_PROVIDER` | `IN_MEMORY` | 업로드 bytes를 메모리에 저장(기본값) |
| `STORAGE_PROVIDER` | `SUPABASE` | Supabase Storage bucket에 저장 |
| `LLM_PROVIDER` | `DISABLED` | 규칙 기반 추천 이유 사용(기본값) |
| `LLM_PROVIDER` | `OLLAMA` | 로컬 Ollama로 추천 이유 문장만 생성 |

`DATABASE`에는 `DATABASE_URL`과 `IDEMPOTENCY_SCOPE_SECRET`이 필수입니다.
`IDEMPOTENCY_SCOPE_SECRET`은 익명 mutation replay scope를 HMAC으로 보호하는 서버
전용 값입니다. Supabase Auth 또는 Storage에는
`SUPABASE_URL`, `SUPABASE_SECRET_KEY`가 필요하고 Storage에는
`SUPABASE_STORAGE_BUCKET`도 필요합니다. secret key는 NestJS 서버 환경에만
설정하고 Web/Mobile bundle이나 공개 환경변수에 넣지 않습니다.

Data migration과 development seed는 Backend가 실행하지 않습니다. 배포 전에
Data 작업공간에서 migration을 적용하고, 개발 환경에만 development seed를
적용해야 합니다.

```powershell
$env:PERSISTENCE_ADAPTER="DATABASE"
$env:DATABASE_URL="postgresql://..."
$env:IDEMPOTENCY_SCOPE_SECRET="server-only-random-secret"
npm.cmd run build
npm.cmd start
```

실제 DB 연결은 애플리케이션 시작 시 수행됩니다. `DATABASE_URL` 없이
`DATABASE`를 선택하면 설정 검증 단계에서 즉시 실패합니다.

## Local Ollama (선택)

Ollama는 DB에서 규칙 기반으로 고른 후보의 추천 이유만 보완합니다.
공개 API와 후보 선정은 유지하며, 음식명·분류·매칭 라벨만 모델에 보냅니다.
[성능 측정·운영 설정](./docs/LLM_PERFORMANCE.md)에 상세 결과가 있습니다.

    LLM_PROVIDER=OLLAMA
    OLLAMA_BASE_URL=http://127.0.0.1:11434
    OLLAMA_MODEL=gpt-oss:20b
    OLLAMA_THINK_LEVEL=low
    OLLAMA_CONTEXT_TOKENS=2048
    OLLAMA_TIMEOUT_MS=8000
    OLLAMA_TOTAL_BUDGET_MS=8000
    OLLAMA_BATCH_MAX_OUTPUT_TOKENS=256
    OLLAMA_KEEP_ALIVE=10m
    OLLAMA_WARMUP_ON_START=true
    OLLAMA_CACHE_TTL_MS=600000
    OLLAMA_CACHE_MAX_ENTRIES=256

위 값은 backend/.env에서 설정합니다. gpt-oss는 현재 개발 모델의 예시이며,
모델명은 코드에 고정하지 않습니다. 다른 모델은 지원하는 thinking 옵션을 확인하세요.

최대 세 메뉴의 이유를 한 번의 structured JSON 요청으로 생성합니다. 성공한 이유는
모델·음식·조건별로 최대 256개, 10분간 캐시하며 동시 중복 요청을 합칩니다.
잘못된 JSON/빈 응답/오류/시간 초과는 기본 설명으로 처리하고 실패 결과는 캐시하지 않습니다.

시작 시 비동기 워밍업은 HTTP 기동을 막지 않습니다. cold load가 끝나기 전에는
기본 설명이 나올 수 있으므로 ollama_warmup ready:true 로그를 확인하세요.
모델 유지 시간이 길어지면 재로딩이 줄지만 GPU 메모리는 그만큼 오래 사용합니다.

LLM 활성화 DB 모드에서는 추론 중 transaction을 열지 않고, 결과 저장과
idempotency 완료만 짧은 transaction으로 처리합니다.

    npm.cmd run ollama:smoke
    npm.cmd run ollama:benchmark
    node scripts/benchmark-reasons.mjs

새 모델을 자동 다운로드하지 않습니다. DB 밖 음식을 생성하는 기능은 후속 범위입니다.

## 공통 HTTP 규칙

- JSON 필드는 `camelCase`, enum 값은 `UPPER_SNAKE_CASE`입니다.
- 인증이 필요한 요청은 `Authorization: Bearer <accessToken>`을 사용합니다.
- 모든 변경 요청은 `Idempotency-Key`가 필요합니다. 동일 scope·method·경로·요청
  fingerprint의 재요청에는 최초 응답을 반환합니다. 동일 key를 다른 요청에
  재사용하면 `409 IDEMPOTENCY_KEY_REUSED`입니다.
- ID는 UUID, 시간은 ISO 8601입니다.
- 오류는 `{"error":{"code","message","fieldErrors?","requestId"}}` 형식입니다.
- 추천 답변은 응답의 `version`을 다음 요청의 `sessionVersion`으로 전달합니다.

## MVP endpoints

| Method | Path | 설명 |
|---|---|---|
| GET | `/api/v1/health` | 상태 확인 |
| POST | `/api/v1/auth/guest` | guest actor와 access token 발급 |
| POST | `/api/v1/recommendation-sessions` | `GUIDED` 또는 `PERSONALIZED_RANDOM` 세션 시작 |
| GET | `/api/v1/recommendation-sessions/{sessionId}` | 세션 진행/완료 상태 조회 |
| POST | `/api/v1/recommendation-sessions/{sessionId}/answers` | 현재 질문 답변 |
| POST | `/api/v1/recommendation-feedback` | 추천 결과 행동/평점 저장 |
| POST | `/api/v1/uploads` | `file` multipart 이미지 업로드(최대 5 MB) |
| POST | `/api/v1/meal-logs` | 식사 기록 생성 |
| GET | `/api/v1/meal-logs` | `limit`, `offset` 기반 식사 기록 조회 |
| GET | `/api/v1/preferences/recommendation-eligibility` | 개인화 추천 자격 조회 |

### Guided session 예시

```json
{
  "mode": "GUIDED",
  "locale": "ko-KR"
}
```

```json
{
  "sessionVersion": 1,
  "questionKey": "category",
  "selectedValues": ["KOREAN"]
}
```

질문 순서는 `category`, `mealForm`, `tastes`, `situation`이며 옵션 값은 API
응답의 `nextQuestion.options`를 기준으로 사용합니다.

## 구조와 교체 지점

```text
src/
├─ auth/
├─ conversation/
├─ feedback/
├─ health/
├─ idempotency/
├─ llm/
├─ meal-log/
├─ preference/
├─ recommendation/
├─ shared/http/
└─ upload/
```

Controller는 HTTP 입력과 응답을, Service는 유스케이스를, Repository는 영속
데이터를 담당합니다. 외부 LLM, 인증 검증, 파일 저장소는 Provider 인터페이스
뒤에 있습니다.

DATABASE binding은 Auth actor, Conversation, Recommendation, Feedback, MealLog,
Upload metadata를 Prisma adapter로 교체합니다. 답변은 actor/session/status/version
조건 갱신과 answer 생성을 한 transaction으로 처리하고, 완료는 결과 전체 생성과
`COMPLETED` 전환을 한 Serializable transaction으로 처리합니다.

Data의 Supabase persistence migration이 적용된 DATABASE 모드에서는 guest token
hash와 Idempotency-Key 완료 응답도 PostgreSQL에 영속화됩니다. Backend는 token 및
key 원문을 저장하지 않습니다. 아직 이 migration이 적용되지 않은 환경에서는
DATABASE 모드를 배포하지 마세요. 적용 순서와 필요한 runtime secret은
[HANDOFF.md](./HANDOFF.md)에 기록되어 있습니다.

Supabase 상세 경계는 [docs/SUPABASE_INTEGRATION.md](./docs/SUPABASE_INTEGRATION.md)를
참조하세요. 요청/응답 예시는 [docs/API_CONTRACT.md](./docs/API_CONTRACT.md)에
있습니다.
