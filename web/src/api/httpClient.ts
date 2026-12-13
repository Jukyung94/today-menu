import { ApiError, type ApiClient, type ApiErrorCode } from "./client";
import type {
  AuthSession,
  CreateMealLogInput,
  CreateRecommendationSessionInput,
  MealLog,
  MenuRecommendation,
  MutationOptions,
  RecommendationContext,
  RecommendationEligibility,
  RecommendationQuestion,
  RecommendationSession,
  SubmitAnswerInput,
  SubmitFeedbackInput,
  Upload,
} from "./types";

interface ErrorPayload {
  error?: {
    code?: string;
    message?: string;
  };
}

interface WireUpload {
  uploadId: string;
}

interface WireEligibility {
  eligible: boolean;
  minimumHistoryDays: number;
  recordedDays: number;
}

interface WireMealLog {
  mealLogId: string;
  recommendationResultId?: string;
  foodId?: string;
  customFoodName?: string | null;
  food?: { name?: string | null } | null;
  rating: number;
  note?: string;
  photoIds: string[];
  eatenAt: string;
  createdAt: string;
}

interface WireMealLogPage {
  items: WireMealLog[];
}

const knownErrorCodes = new Set<ApiErrorCode>([
  "AUTH_REQUIRED",
  "SESSION_EXPIRED",
  "SESSION_NOT_FOUND",
  "SESSION_VERSION_CONFLICT",
  "IDEMPOTENCY_KEY_REUSED",
  "NETWORK_ERROR",
  "VALIDATION_ERROR",
  "UNKNOWN",
]);

function createIdempotencyKey() {
  return crypto.randomUUID();
}

function errorCode(payload: ErrorPayload, status: number): ApiErrorCode {
  const code = payload.error?.code;
  if (code && knownErrorCodes.has(code as ApiErrorCode)) {
    return code as ApiErrorCode;
  }
  if (code === "INVALID_ACCESS_TOKEN" || status === 401) return "AUTH_REQUIRED";
  if (code === "RECOMMENDATION_SESSION_EXPIRED" || status === 410) {
    return "SESSION_EXPIRED";
  }
  if (code === "RECOMMENDATION_SESSION_NOT_FOUND") return "SESSION_NOT_FOUND";
  if (code === "SESSION_VERSION_CONFLICT") return "SESSION_VERSION_CONFLICT";
  if (code === "IDEMPOTENCY_KEY_REUSED") return "IDEMPOTENCY_KEY_REUSED";
  if (status === 400 || status === 422) return "VALIDATION_ERROR";
  return "UNKNOWN";
}

function unwrap<T>(payload: T | { data: T }): T {
  if (typeof payload === "object" && payload !== null && "data" in payload) {
    return payload.data;
  }
  return payload;
}

function invalidResponse(message: string): ApiError {
  return new ApiError(`서버 응답 형식이 올바르지 않습니다: ${message}`, "UNKNOWN");
}

function asRecord(value: unknown, message: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalidResponse(message);
  }
  return value as Record<string, unknown>;
}

function stringValue(
  value: unknown,
  field: string,
  required = true,
): string | undefined {
  if (value === undefined && !required) return undefined;
  if (typeof value !== "string") throw invalidResponse(`${field} is missing`);
  return value;
}

function numberValue(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw invalidResponse(`${field} is missing`);
  }
  return value;
}

function normalizeAuthSession(payload: unknown): AuthSession {
  const value = asRecord(payload, "guest auth payload");
  return {
    accessToken: stringValue(value.accessToken, "accessToken")!,
    expiresAt: stringValue(value.expiresAt, "expiresAt")!,
  };
}

function normalizeSession(payload: unknown): RecommendationSession {
  const value = asRecord(payload, "recommendation session payload");
  const status = stringValue(value.status, "status");
  const context = asRecord(value.context, "context");
  const base = {
    sessionId: stringValue(value.sessionId, "sessionId")!,
    mode: stringValue(value.mode, "mode") as RecommendationSession["mode"],
    version: numberValue(value.version, "version"),
    context: context as unknown as RecommendationContext,
  };

  if (status === "IN_PROGRESS") {
    const progress = asRecord(value.progress, "progress");
    const nextQuestion = asRecord(value.nextQuestion, "nextQuestion");
    return {
      ...base,
      status,
      progress: {
        current: numberValue(progress.current, "progress.current"),
        estimatedTotal: numberValue(
          progress.estimatedTotal,
          "progress.estimatedTotal",
        ),
      },
      nextQuestion: nextQuestion as unknown as RecommendationQuestion,
      createdAt: stringValue(value.createdAt, "createdAt")!,
      expiresAt: stringValue(value.expiresAt, "expiresAt")!,
    };
  }

  if (status === "COMPLETED" && Array.isArray(value.recommendations)) {
    return {
      ...base,
      status,
      recommendations: value.recommendations as MenuRecommendation[],
      completedAt: stringValue(value.completedAt, "completedAt")!,
    };
  }

  throw invalidResponse("unknown recommendation session status");
}

function normalizeEligibility(payload: unknown): RecommendationEligibility {
  const value = payload as WireEligibility;
  if (
    typeof value?.eligible !== "boolean" ||
    !Number.isFinite(value.minimumHistoryDays) ||
    !Number.isFinite(value.recordedDays)
  ) {
    throw invalidResponse("recommendation eligibility payload");
  }
  return {
    eligible: value.eligible,
    requiredDays: value.minimumHistoryDays,
    recordedDays: value.recordedDays,
  };
}

function normalizeUpload(payload: unknown): Upload {
  const value = payload as WireUpload;
  if (typeof value?.uploadId !== "string") {
    throw invalidResponse("upload payload");
  }
  return { id: value.uploadId };
}

function normalizeMealLog(payload: WireMealLog): MealLog {
  if (
    typeof payload.mealLogId !== "string" ||
    typeof payload.rating !== "number" ||
    !Array.isArray(payload.photoIds) ||
    typeof payload.eatenAt !== "string" ||
    typeof payload.createdAt !== "string"
  ) {
    throw invalidResponse("meal log payload");
  }

  return {
    id: payload.mealLogId,
    ...(payload.recommendationResultId
      ? { recommendationResultId: payload.recommendationResultId }
      : {}),
    ...(payload.foodId ? { foodId: payload.foodId } : {}),
    menuName:
      (typeof payload.customFoodName === "string" && payload.customFoodName.trim()) ||
      (typeof payload.food?.name === "string" && payload.food.name.trim()) ||
      (payload.foodId ? "추천 메뉴" : "기록한 메뉴"),
    rating: payload.rating,
    ...(payload.note ? { note: payload.note } : {}),
    photoIds: payload.photoIds,
    eatenAt: payload.eatenAt,
    createdAt: payload.createdAt,
  };
}

function normalizeMealLogPage(payload: unknown): MealLog[] {
  const page = payload as WireMealLogPage;
  if (!Array.isArray(page?.items)) {
    throw invalidResponse("meal log list payload");
  }
  return page.items.map(normalizeMealLog);
}

export class HttpApiClient implements ApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken: () => string | null;

  constructor(baseUrl: string, getAccessToken: () => string | null) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.getAccessToken = getAccessToken;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    authenticated = true,
    mutation?: MutationOptions,
  ): Promise<T> {
    const method = (init.method ?? "GET").toUpperCase();
    const isMutation = !["GET", "HEAD", "OPTIONS"].includes(method);
    const idempotencyKey = isMutation
      ? mutation?.idempotencyKey ?? createIdempotencyKey()
      : undefined;
    const headers = new Headers(init.headers);
    const token = this.getAccessToken();
    if (authenticated && token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    if (init.body && !(init.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }
    if (idempotencyKey) {
      headers.set("Idempotency-Key", idempotencyKey);
    }

    // A transport retry is the same logical mutation, so it deliberately
    // reuses the idempotency key generated above.
    for (let attempt = 0; attempt < (isMutation ? 2 : 1); attempt += 1) {
      let response: Response;
      try {
        response = await fetch(`${this.baseUrl}${path}`, {
          ...init,
          headers,
        });
      } catch {
        if (attempt === 0 && isMutation) continue;
        throw new ApiError(
          "서버에 연결할 수 없습니다. 서버 실행 상태를 확인해 주세요.",
          "NETWORK_ERROR",
        );
      }

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as ErrorPayload;
        throw new ApiError(
          payload.error?.message ?? "요청을 처리하지 못했습니다.",
          errorCode(payload, response.status),
          response.status,
        );
      }

      if (response.status === 204) return undefined as T;
      return unwrap((await response.json()) as T | { data: T });
    }

    throw new ApiError("서버에 연결할 수 없습니다.", "NETWORK_ERROR");
  }

  async authenticateGuest(options?: MutationOptions) {
    return normalizeAuthSession(
      await this.request<unknown>(
        "/auth/guest",
        { method: "POST" },
        false,
        options,
      ),
    );
  }

  async getCurrentActor(): Promise<{ id: string; type: "GUEST" | "REGISTERED" }> {
    const payload = asRecord(await this.request<unknown>("/auth/me"), "actor payload");
    const actor = asRecord(payload.actor, "actor");
    if (actor.type !== "GUEST" && actor.type !== "REGISTERED") throw invalidResponse("actor.type");
    return { id: stringValue(actor.id, "actor.id")!, type: actor.type };
  }

  async createRecommendationSession(
    input: CreateRecommendationSessionInput,
    options?: MutationOptions,
  ) {
    return normalizeSession(
      await this.request<unknown>(
        "/recommendation-sessions",
        { method: "POST", body: JSON.stringify(input) },
        true,
        options,
      ),
    );
  }

  async getRecommendationSession(sessionId: string) {
    return normalizeSession(
      await this.request<unknown>(
        `/recommendation-sessions/${encodeURIComponent(sessionId)}`,
      ),
    );
  }

  async submitAnswer(
    sessionId: string,
    input: SubmitAnswerInput,
    options?: MutationOptions,
  ) {
    return normalizeSession(
      await this.request<unknown>(
        `/recommendation-sessions/${encodeURIComponent(sessionId)}/answers`,
        { method: "POST", body: JSON.stringify(input) },
        true,
        options,
      ),
    );
  }

  async submitFeedback(
    input: SubmitFeedbackInput,
    options?: MutationOptions,
  ) {
    await this.request<unknown>(
      "/recommendation-feedback",
      { method: "POST", body: JSON.stringify(input) },
      true,
      options,
    );
  }

  async upload(file: File, options?: MutationOptions) {
    const body = new FormData();
    body.append("file", file);
    return normalizeUpload(
      await this.request<unknown>(
        "/uploads",
        { method: "POST", body },
        true,
        options,
      ),
    );
  }

  async createMealLog(
    input: CreateMealLogInput,
    options?: MutationOptions,
  ) {
    return normalizeMealLog(
      (await this.request<unknown>(
        "/meal-logs",
        { method: "POST", body: JSON.stringify(input) },
        true,
        options,
      )) as WireMealLog,
    );
  }

  async listMealLogs() {
    return normalizeMealLogPage(await this.request<unknown>("/meal-logs"));
  }

  async getRecommendationEligibility() {
    return normalizeEligibility(
      await this.request<unknown>(
        "/preferences/recommendation-eligibility",
      ),
    );
  }
}
