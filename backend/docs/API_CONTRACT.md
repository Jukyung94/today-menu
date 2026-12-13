# Today Menu MVP API Contract

## 회원 인증 확인 (2026-12-07)

`GET /auth/me`는 보호된 읽기 endpoint이며 `Idempotency-Key`가 필요하지 않습니다.
성공 응답은 `{ "actor": { "id": "uuid", "type": "GUEST" } }` 또는
`{ "actor": { "id": "uuid", "type": "REGISTERED" } }`입니다. 유효한 guest token
또는 `AUTH_PROVIDER=GUEST_AND_SUPABASE`에서 검증한 회원 JWT를 사용합니다.
이메일/비밀번호·OAuth·확인/복구 메일은 Supabase Auth가 처리하고 Backend에
비밀번호를 보내지 않습니다. 회원 Auth에는 `SUPABASE_URL`과
`SUPABASE_PUBLISHABLE_KEY`를 사용합니다. Storage 서버 secret과 분리합니다.
회원과 guest 기록은 별개이며 `/auth/guest-migration`은 제공하지 않습니다.

Base URL은 `/api/v1`입니다. 모든 field는 `camelCase`, enum은
`UPPER_SNAKE_CASE`, ID는 UUID, 시간은 ISO 8601 UTC 문자열입니다.

## 공통 HTTP 규칙

- 보호 endpoint는 `Authorization: Bearer <accessToken>`이 필요합니다.
- `POST`, `PUT`, `PATCH`, `DELETE`에는 printable ASCII 1~255자의
  `Idempotency-Key` header가 필요합니다.
- 동일 scope, HTTP method, canonical path, key, request fingerprint 요청은 최초
  status/body를 replay하고 `Idempotency-Replayed: true`를 응답합니다.
- 같은 key를 다른 query/body에 사용하면 `409 IDEMPOTENCY_KEY_REUSED`입니다.
- 오류 형식은 다음과 같습니다.

```json
{
  "error": {
    "code": "SESSION_VERSION_CONFLICT",
    "message": "Expected sessionVersion 2.",
    "fieldErrors": { "sessionVersion": ["current version is 2"] },
    "requestId": "b52ac6fd-1f11-4f10-b3d8-20ea16a4d548"
  }
}
```

`fieldErrors`는 검증 오류에만 선택적으로 포함됩니다. 모든 mutation error도
Idempotency-Key를 포함해야 합니다.

## Health

`GET /health` → `200`

```json
{ "status": "OK", "timestamp": "2026-11-05T02:00:00.000Z" }
```

## Guest auth

`POST /auth/guest` — public, `Idempotency-Key` 필요. 본문은 비워 둘 수 있습니다.

```json
{
  "accessToken": "opaque-token-returned-once",
  "tokenType": "BEARER",
  "expiresAt": "2026-12-05T02:00:00.000Z",
  "actor": {
    "id": "b52ac6fd-1f11-4f10-b3d8-20ea16a4d548",
    "type": "GUEST"
  }
}
```

## Recommendation sessions

`POST /recommendation-sessions` — Bearer + `Idempotency-Key` 필요.

```json
{ "mode": "GUIDED", "locale": "ko-KR" }
```

`mode`는 `GUIDED` 또는 `PERSONALIZED_RANDOM`입니다. 진행 중 응답은 `201`이며:

```json
{
  "sessionId": "6d6398dd-cf7e-4b93-bbeb-bf7fd1a76c61",
  "mode": "GUIDED",
  "status": "IN_PROGRESS",
  "version": 1,
  "context": { "contextVersion": 1 },
  "progress": { "current": 1, "estimatedTotal": 4 },
  "nextQuestion": {
    "key": "category",
    "text": "어떤 종류의 음식이 당기세요?",
    "selectionType": "SINGLE",
    "options": [{ "value": "KOREAN", "label": "한식" }]
  },
  "createdAt": "2026-11-05T02:00:00.000Z",
  "expiresAt": "2026-11-05T02:30:00.000Z"
}
```

`POST /recommendation-sessions/{sessionId}/answers` — Bearer +
`Idempotency-Key` 필요.

```json
{
  "sessionVersion": 1,
  "questionKey": "category",
  "selectedValues": ["KOREAN"]
}
```

`selectedValues`의 원소는 string, number, boolean만 가능합니다. 응답은 다음 질문의
진행 응답(`200`) 또는 마지막 답변 뒤의 완료 응답(`200`)입니다. 다음 요청에는
직전 응답의 `version`을 `sessionVersion`으로 보내야 합니다.

```json
{
  "sessionId": "6d6398dd-cf7e-4b93-bbeb-bf7fd1a76c61",
  "mode": "GUIDED",
  "status": "COMPLETED",
  "version": 5,
  "context": {
    "contextVersion": 5,
    "category": "KOREAN",
    "mealForm": "RICE_BOWL",
    "tastes": ["SPICY"],
    "situation": "HEARTY"
  },
  "recommendations": [
    {
      "resultId": "c3b975d4-063d-42e0-9b9c-772fae0234fa",
      "rank": 1,
      "food": { "id": "a58d48aa-fa0a-4002-8a71-3bcbf4e30a4f", "name": "제육덮밥", "category": "KOREAN" },
      "reason": "한식 조건과 잘 맞는 메뉴예요.",
      "matchedTags": [{ "key": "KOREAN", "label": "한식" }],
      "estimatedPrice": 10000,
      "matchScore": 88
    }
  ],
  "completedAt": "2026-11-05T02:03:00.000Z"
}
```

`GET /recommendation-sessions/{sessionId}`는 동일한 진행/완료 응답을 `200`으로
반환합니다. `PERSONALIZED_RANDOM`은 7일의 서로 다른 식사 기록이 없으면
`422 PERSONALIZED_RECOMMENDATION_NOT_ELIGIBLE`입니다.

## Recommendation feedback

`POST /recommendation-feedback` — Bearer + `Idempotency-Key` 필요.

```json
{ "resultId": "c3b975d4-063d-42e0-9b9c-772fae0234fa", "actionType": "SELECTED", "rating": 5 }
```

`actionType`은 `VIEWED`, `SELECTED`, `SAVED`, `DISLIKED`,
`DO_NOT_RECOMMEND`이고 `rating`은 선택적 1~5입니다. 성공(`201`) 응답:

```json
{
  "feedbackId": "5bb5188e-5402-4d2e-8209-c0176209fd0d",
  "resultId": "c3b975d4-063d-42e0-9b9c-772fae0234fa",
  "actionType": "SELECTED",
  "rating": 5,
  "createdAt": "2026-11-05T02:04:00.000Z"
}
```

## Upload

`POST /uploads` — Bearer + `Idempotency-Key` 필요. `multipart/form-data`의 `file`
field에 최대 5 MB image를 보냅니다. 성공(`201`) 응답:

```json
{
  "uploadId": "4fbd4e79-d750-4f23-82a9-383dedce8dd7",
  "fileName": "lunch.png",
  "mimeType": "image/png",
  "size": 48210,
  "status": "READY",
  "createdAt": "2026-11-05T02:05:00.000Z"
}
```

## Meal logs

`POST /meal-logs` — Bearer + `Idempotency-Key` 필요.

```json
{
  "recommendationResultId": "c3b975d4-063d-42e0-9b9c-772fae0234fa",
  "rating": 5,
  "note": "매콤했어요.",
  "photoIds": ["4fbd4e79-d750-4f23-82a9-383dedce8dd7"],
  "eatenAt": "2026-11-05T02:05:00.000Z"
}
```

`recommendationResultId`, `foodId`, `customFoodName` 중 하나가 필요합니다. 성공
응답은 `201`이며 input의 식별자, rating, 선택 note/photoIds/eatenAt과 새
`mealLogId`, `createdAt`을 포함합니다. `recommendationResultId` 또는 `foodId`로
생성한 기록에는 화면 표시용 `food: {id,name,category,imageUrl?}`도 포함됩니다.

`GET /meal-logs?limit=20&offset=0` — Bearer 필요. 기본 `limit=20`이고 pagination
응답은 다음과 같습니다.

```json
{
  "items": [{
    "mealLogId": "5a30c607-6d96-447c-a9fc-69d50a8688c9",
    "food": { "id": "a58d48aa-fa0a-4002-8a71-3bcbf4e30a4f", "name": "제육덮밥", "category": "KOREAN" },
    "rating": 5,
    "photoIds": [],
    "eatenAt": "2026-11-05T02:05:00.000Z",
    "createdAt": "2026-11-05T02:05:01.000Z"
  }],
  "total": 1,
  "limit": 20,
  "offset": 0
}
```

## Personalization eligibility

`GET /preferences/recommendation-eligibility` — Bearer 필요.

```json
{
  "eligible": false,
  "minimumHistoryDays": 7,
  "recordedDays": 1,
  "remainingDays": 6
}
```
