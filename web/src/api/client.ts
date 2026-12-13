import type {
  AuthSession,
  CreateMealLogInput,
  CreateRecommendationSessionInput,
  MealLog,
  RecommendationEligibility,
  RecommendationSession,
  MutationOptions,
  SubmitAnswerInput,
  SubmitFeedbackInput,
  Upload,
} from "./types";

export type ApiErrorCode =
  | "AUTH_REQUIRED"
  | "SESSION_EXPIRED"
  | "SESSION_NOT_FOUND"
  | "SESSION_VERSION_CONFLICT"
  | "IDEMPOTENCY_KEY_REUSED"
  | "NETWORK_ERROR"
  | "VALIDATION_ERROR"
  | "UNKNOWN";

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status?: number;

  constructor(
    message: string,
    code: ApiErrorCode,
    status?: number,
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export interface ApiClient {
  getCurrentActor(): Promise<{ id: string; type: "GUEST" | "REGISTERED" }>;
  authenticateGuest(options?: MutationOptions): Promise<AuthSession>;
  createRecommendationSession(
    input: CreateRecommendationSessionInput,
    options?: MutationOptions,
  ): Promise<RecommendationSession>;
  getRecommendationSession(
    sessionId: string,
  ): Promise<RecommendationSession>;
  submitAnswer(
    sessionId: string,
    input: SubmitAnswerInput,
    options?: MutationOptions,
  ): Promise<RecommendationSession>;
  submitFeedback(
    input: SubmitFeedbackInput,
    options?: MutationOptions,
  ): Promise<void>;
  upload(file: File, options?: MutationOptions): Promise<Upload>;
  createMealLog(
    input: CreateMealLogInput,
    options?: MutationOptions,
  ): Promise<MealLog>;
  listMealLogs(): Promise<MealLog[]>;
  getRecommendationEligibility(): Promise<RecommendationEligibility>;
}
