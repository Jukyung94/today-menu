# 로컬 LLM 지연 측정과 개선 — 2026-11-29

## 측정 환경

- NVIDIA RTX 4070 Ti SUPER: VRAM 16,376 MiB
- AMD Ryzen 5 7600, 논리 코어 12개
- RAM 약 31.1 GiB, 측정 시작 시 여유 약 14.1 GiB
- Ollama 0.40.19, 설치된 gpt-oss:20b MXFP4, context 2048, think low
- 새 모델 다운로드나 120b 모델 실행은 하지 않았습니다.

## 관찰 결과

모델이 내려간 상태의 첫 단일 요청은 67,047ms였습니다. Ollama 응답의 load_duration은
41,108ms, prompt_eval_duration은 23,980ms, eval_duration은 1,939ms였습니다.
이 숫자만으로 디스크 I/O나 커널 초기화 중 어느 부분인지 단정할 수는 없습니다.

모델 로드 후 /api/ps에서 size와 size_vram이 모두 12,737,524,530 bytes였습니다.
이 시점에는 모델 전체가 GPU에 올라가 있었고 CPU offload는 관찰되지 않았습니다.
nvidia-smi의 전체 GPU 메모리 사용량은 약 13,749~14,058 MiB였습니다.
현재 20b 모델은 이 PC에서 실행 가능하지만 다른 GPU 앱과 함께 사용할 여유는 크지 않습니다.
VRAM을 점유하는 모델 유지 시간을 길게 잡으면 최초 재로딩은 줄고 리소스 점유는 늘어납니다.

| 비교 | 측정 시간 |
|---|---:|
| 최초 cold 단일 요청 | 67,047ms |
| warm 순차 요청 3개, 첫 측정 | 1,684ms |
| warm 일괄 요청, 첫 측정 | 1,098ms |
| warm 순차 요청 3개, 재측정 | 1,542ms |
| warm 일괄 요청, 재측정 | 950ms |
| 실제 개선된 Provider + Service 일괄 요청 | 1,067.94ms |
| 같은 Service의 캐시 응답 | 0.09ms |

최적화 측정은 같은 모델을 사용하며, 3개 모두 실제 생성 문장을 반환했습니다.
첫 로딩과 warm 응답을 서로 다른 알고리즘의 속도 차이로 해석하지 마세요.
위 숫자는 이유 생성 부분이며 전체 API에는 DB 인증·세션 조회·transaction 시간이 추가됩니다.
최근 별도 DB 측정에서는 단순 조회의 왕복이 평균 123ms였습니다.
측정 스크립트 둘을 동시에 실행하면 GPU queue 시간이 섞일 수 있으므로 비교 측정은
한 번에 하나씩 실행합니다. 위 재측정의 첫 워밍업 요청은 다른 요청과 경합할 수 있어 비교에서 제외했습니다.

## 적용한 변경

1. 음식별 최대 3회 호출 대신 structured JSON 응답을 사용하는 일괄 호출 1회.
2. 모델·음식·매칭 조건별 성공 응답 캐시: TTL 10분, 최대 256개.
3. 동시에 들어온 동일한 생성 요청을 하나로 합칩니다.
4. 모델 유지 시간 기본 1분 → 10분. 현재 개발 설정에서 시작 시 비동기 워밍업을 활성화했습니다.
5. 워밍업은 HTTP readiness를 막지 않습니다. 준비 전 요청은 최대 8초를 기다리고 기본 설명으로 진행합니다.
6. 잘못된 JSON·개수 불일치·빈 응답·금지된 주장에는 기본 설명을 사용합니다.
   실패한 batch를 단일 요청 3개로 재시도하거나 실패 결과를 캐시하지 않습니다.
7. Ollama load/prompt/generation 시간, 캐시 적중·생성·fallback 개수를 로그에 남깁니다.
   프롬프트·개인정보·token·DB 연결 문자열은 로그에 넣지 않습니다.

후보 선정과 데이터 스키마, 공개 API 응답, DB 저장 방식은 유지합니다.
DB에 없는 음식을 LLM이 제안하는 기능은 별도 후속 작업입니다.

## 설정과 검증

- OLLAMA_KEEP_ALIVE=10m
- OLLAMA_WARMUP_ON_START=true: 로컬 개발 프로필에 명시적으로 설정. 코드 기본값은 false.
- OLLAMA_TIMEOUT_MS=8000, OLLAMA_TOTAL_BUDGET_MS=8000
- OLLAMA_BATCH_MAX_OUTPUT_TOKENS=256
- OLLAMA_CACHE_TTL_MS=600000, OLLAMA_CACHE_MAX_ENTRIES=256

Backend를 재시작하고 ollama_warmup 로그의 ready:true를 확인하면 warm 상태에서 테스트할 수 있습니다.
모델이 10분 뒤 내려가거나 PC를 다시 켜면 초기 로딩 비용 자체는 여전히 존재합니다.

    npm.cmd run test:startup
    npm.cmd test
    npm.cmd run ollama:benchmark
    node scripts/benchmark-reasons.mjs

Backend build·43개 테스트·개발 loader 기동 검증을 통과했습니다.
실제 Supabase + Ollama smoke에서 생성 이유 3개, 서버 재시작 후 인증·기록 유지,
idempotency replay 및 중복 기록 방지를 확인했습니다. 이 smoke는 개발 DB에
검증용 Guest·추천·식사 기록을 남깁니다. 성능 스크립트 자체는 DB를 사용하지 않습니다.
로컬 측정 JSON은 Git 제외 backend/.llm-benchmarks에 저장합니다.

참고:
- https://docs.ollama.com/api/chat
- https://docs.ollama.com/faq
- https://docs.ollama.com/capabilities/structured-outputs
