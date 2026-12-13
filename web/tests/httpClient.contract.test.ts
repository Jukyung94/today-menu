import assert from "node:assert/strict";
import { ApiError } from "../src/api/client.ts";
import { HttpApiClient } from "../src/api/httpClient.ts";

interface CapturedCall {
  url: string;
  method: string;
  idempotencyKey: string | null;
}

const originalFetch = globalThis.fetch;
const calls: CapturedCall[] = [];
let uploadAttempt = 0;

const mealLogBase = {
  mealLogId: "00000000-0000-4000-8000-000000000002",
  foodId: "00000000-0000-4000-8000-000000000003",
  rating: 5,
  photoIds: ["00000000-0000-4000-8000-000000000004"],
  eatenAt: "2026-11-05T03:00:00.000Z",
  createdAt: "2026-11-05T03:00:00.000Z",
};

globalThis.fetch = (async (input, init) => {
  const url = String(input);
  const method = init?.method ?? "GET";
  const headers = new Headers(init?.headers);
  calls.push({
    url,
    method,
    idempotencyKey: headers.get("Idempotency-Key"),
  });

  if (url.endsWith("/auth/guest")) {
    return Response.json({
      accessToken: "guest-token",
      expiresAt: "2026-12-01T00:00:00.000Z",
    });
  }
  if (url.endsWith("/preferences/recommendation-eligibility")) {
    return Response.json({
      eligible: false,
      minimumHistoryDays: 7,
      recordedDays: 3,
      remainingDays: 4,
    });
  }
  if (url.endsWith("/uploads")) {
    uploadAttempt += 1;
    if (uploadAttempt === 1) throw new TypeError("temporary connection loss");
    return Response.json({
      uploadId: "00000000-0000-4000-8000-000000000001",
      status: "READY",
    });
  }
  if (url.endsWith("/meal-logs") && method === "POST") {
    return Response.json({
      ...mealLogBase,
      customFoodName: "  직접 입력한 메뉴  ",
      food: { name: "제육덮밥" },
    });
  }
  if (url.endsWith("/meal-logs")) {
    return Response.json({
      items: [
        { ...mealLogBase, food: { name: " 제육덮밥 " } },
        { ...mealLogBase, customFoodName: " 직접 입력 ", food: { name: "제육덮밥" } },
        { ...mealLogBase, customFoodName: "  ", food: { name: " 김치찌개 " } },
        { ...mealLogBase, customFoodName: "  ", food: { name: "  " } },
        { ...mealLogBase, foodId: undefined, food: null },
      ],
      total: 5,
      limit: 20,
      offset: 0,
    });
  }
  if (url.endsWith("/recommendation-sessions") && method === "POST") {
    return Response.json({
      sessionId: "00000000-0000-4000-8000-000000000005",
      mode: "GUIDED",
      status: "IN_PROGRESS",
      version: 1,
      context: { contextVersion: 1 },
      progress: { current: 1, estimatedTotal: 4 },
      nextQuestion: {
        key: "category",
        text: "어떤 종류가 당기세요?",
        selectionType: "SINGLE",
        options: [{ value: "KOREAN", label: "한식" }],
      },
      createdAt: "2026-11-05T03:00:00.000Z",
      expiresAt: "2026-11-05T03:30:00.000Z",
    });
  }
  if (url.endsWith("/answers") && method === "POST") {
    return Response.json({
      sessionId: "00000000-0000-4000-8000-000000000005",
      mode: "GUIDED",
      status: "COMPLETED",
      version: 5,
      context: { contextVersion: 5, category: "KOREAN" },
      recommendations: [
        {
          resultId: "00000000-0000-4000-8000-000000000006",
          rank: 1,
          food: {
            id: "00000000-0000-4000-8000-000000000007",
            name: "제육덮밥",
            category: "KOREAN",
          },
          reason: "fixture reason",
          matchedTags: [{ key: "category", label: "한식" }],
          matchScore: 10,
        },
      ],
      completedAt: "2026-11-05T03:10:00.000Z",
    });
  }
  if (url.includes("recommendation-sessions")) {
    return Response.json(
      {
        error: {
          code: "RECOMMENDATION_SESSION_EXPIRED",
          message: "expired",
        },
      },
      { status: 410 },
    );
  }
  throw new Error(`Unexpected request: ${url}`);
}) as typeof fetch;

try {
  const client = new HttpApiClient("http://api.test/api/v1", () => "guest-token");

  const guest = await client.authenticateGuest({ idempotencyKey: "guest-key" });
  assert.equal(guest.accessToken, "guest-token");

  const eligibility = await client.getRecommendationEligibility();
  assert.deepEqual(eligibility, {
    eligible: false,
    requiredDays: 7,
    recordedDays: 3,
  });

  const upload = await client.upload(
    new File(["image"], "meal.png", { type: "image/png" }),
    { idempotencyKey: "upload-key" },
  );
  assert.equal(upload.id, "00000000-0000-4000-8000-000000000001");

  const started = await client.createRecommendationSession(
    { mode: "GUIDED", locale: "ko-KR" },
    { idempotencyKey: "start-key" },
  );
  assert.equal(started.status, "IN_PROGRESS");
  assert.equal(started.nextQuestion.key, "category");

  const completed = await client.submitAnswer(
    started.sessionId,
    {
      sessionVersion: started.version,
      questionKey: "category",
      selectedValues: ["KOREAN"],
    },
    { idempotencyKey: "answer-key" },
  );
  assert.equal(completed.status, "COMPLETED");
  assert.equal(completed.recommendations[0]?.food.name, "제육덮밥");

  const logs = await client.listMealLogs();
  assert.deepEqual(logs.map((log) => log.menuName), [
    "제육덮밥", "직접 입력", "김치찌개", "추천 메뉴", "기록한 메뉴",
  ]);
  assert.equal(logs[0]?.photoIds.length, 1);

  const savedLog = await client.createMealLog({
    foodId: mealLogBase.foodId,
    rating: 5,
  });
  assert.equal(savedLog.menuName, "직접 입력한 메뉴");

  await assert.rejects(
    () => client.getRecommendationSession("00000000-0000-4000-8000-000000000005"),
    (error: unknown) =>
      error instanceof ApiError && error.code === "SESSION_EXPIRED",
  );

  const uploadCalls = calls.filter(({ url }) => url.endsWith("/uploads"));
  assert.equal(uploadCalls.length, 2);
  assert.deepEqual(
    uploadCalls.map(({ idempotencyKey }) => idempotencyKey),
    ["upload-key", "upload-key"],
  );
} finally {
  globalThis.fetch = originalFetch;
}
