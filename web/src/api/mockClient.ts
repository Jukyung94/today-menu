import { ApiError, type ApiClient } from "./client";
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

const questions: RecommendationQuestion[] = [
  {
    key: "category",
    text: "어떤 종류가 당기세요?",
    description: "오늘의 기분에 가장 가까운 것을 골라주세요.",
    selectionType: "SINGLE",
    options: [
      { value: "KOREAN", icon: "🍚", label: "한식" },
      { value: "CHINESE", icon: "🥟", label: "중식" },
      { value: "WESTERN", icon: "🍝", label: "양식" },
      { value: "JAPANESE", icon: "🍣", label: "일식" },
      { value: "ANY", icon: "✨", label: "상관없어요" },
    ],
  },
  {
    key: "mealForm",
    text: "어떤 식사가 좋으세요?",
    description: "오늘은 어떤 한 끼를 원하시나요?",
    selectionType: "SINGLE",
    options: [
      { value: "RICE_BOWL", icon: "🍚", label: "밥" },
      { value: "NOODLE", icon: "🍜", label: "면" },
      { value: "SOUP_STEW", icon: "🥘", label: "국물" },
      { value: "SALAD", icon: "🥗", label: "가벼운 메뉴" },
      { value: "ANY", icon: "✨", label: "상관없어요" },
    ],
  },
  {
    key: "tastes",
    text: "오늘은 어떤 맛인가요?",
    description: "하나 이상의 맛을 골라주세요.",
    selectionType: "MULTIPLE",
    options: [
      { value: "SPICY", icon: "🌶️", label: "매콤한 맛" },
      { value: "MILD", icon: "🫧", label: "담백한 맛" },
      { value: "FRESH", icon: "❄️", label: "시원한 맛" },
      { value: "ANY", icon: "✨", label: "상관없어요" },
    ],
  },
  {
    key: "situation",
    text: "어떤 상황인가요?",
    description: "마지막 질문이에요.",
    selectionType: "SINGLE",
    options: [
      { value: "SOLO", icon: "🙋", label: "혼자 먹어요" },
      { value: "HEARTY", icon: "💪", label: "든든하게" },
      {
        value: "QUICK",
        icon: "⏱️",
        label: "빨리 먹고 싶어요",
      },
      { value: "GROUP", icon: "👥", label: "여럿이 함께" },
      { value: "ANY", icon: "✨", label: "상관없어요" },
    ],
  },
];

const recommendations: MenuRecommendation[] = [
  {
    resultId: "recommendation-1",
    rank: 1,
    food: { id: "menu-jeyuk", name: "제육덮밥", category: "한식" },
    reason: "매콤하고 든든한 한 끼가 필요한 오늘과 잘 맞아요.",
    matchedTags: ["한식", "밥", "매콤한 맛"].map((label) => ({
      key: label,
      label,
    })),
  },
  {
    resultId: "recommendation-2",
    rank: 2,
    food: { id: "menu-dakgalbi", name: "닭갈비 덮밥", category: "한식" },
    reason: "평소 취향은 살리되, 조금 다른 메뉴를 골라봤어요.",
    matchedTags: ["한식", "밥", "새로운 선택"].map((label) => ({
      key: label,
      label,
    })),
  },
  {
    resultId: "recommendation-3",
    rank: 3,
    food: { id: "menu-kimchi-stew", name: "김치찌개", category: "한식" },
    reason: "밥과 함께 편안하게 즐기기 좋은 든든한 메뉴예요.",
    matchedTags: ["한식", "국물", "따뜻한"].map((label) => ({
      key: label,
      label,
    })),
  },
];

const initialLogs: MealLog[] = [
  {
    id: "meal-log-1",
    foodId: "menu-jeyuk",
    menuName: "제육덮밥",
    rating: 5,
    note: "맛있어요",
    photoIds: ["mock-photo-1"],
    eatenAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  },
  {
    id: "meal-log-2",
    menuName: "냉모밀",
    rating: 4,
    note: "괜찮아요",
    photoIds: ["mock-photo-2"],
    eatenAt: new Date(Date.now() - 86_400_000).toISOString(),
    createdAt: new Date(Date.now() - 86_400_000).toISOString(),
  },
  {
    id: "meal-log-3",
    menuName: "김치찌개",
    rating: 5,
    note: "맛있어요",
    photoIds: [],
    eatenAt: new Date(Date.now() - 6 * 86_400_000).toISOString(),
    createdAt: new Date(Date.now() - 6 * 86_400_000).toISOString(),
  },
];

const sessions = new Map<string, RecommendationSession>();
let mealLogs = [...initialLogs];

function wait() {
  return new Promise<void>((resolve) => window.setTimeout(resolve, 180));
}

function createSession(
  input: CreateRecommendationSessionInput,
): RecommendationSession {
  const sessionId = crypto.randomUUID();
  const now = new Date();
  const common = {
    sessionId,
    version: 1,
    mode: input.mode,
    context: { contextVersion: 1 },
  };

  if (input.mode === "PERSONALIZED_RANDOM") {
    return {
      ...common,
      status: "COMPLETED",
      recommendations,
      completedAt: now.toISOString(),
    };
  }

  return {
    ...common,
    status: "IN_PROGRESS",
    progress: { current: 1, estimatedTotal: questions.length },
    nextQuestion: questions[0],
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 30 * 60_000).toISOString(),
  };
}

function updateContext(
  context: RecommendationContext,
  questionKey: string,
  values: Array<string | number | boolean>,
) {
  const next = {
    ...context,
    contextVersion: context.contextVersion + 1,
  };
  const normalized = values.map(String);
  if (questionKey === "category") next.category = normalized[0];
  if (questionKey === "mealForm") next.mealForm = normalized[0];
  if (questionKey === "tastes") next.tastes = normalized;
  if (questionKey === "situation") next.situation = normalized[0];
  return next;
}

export class MockApiClient implements ApiClient {
  async getCurrentActor(): Promise<{ id: string; type: "GUEST" | "REGISTERED" }> {
    throw new ApiError("회원 계정 확인은 실제 API 연결이 필요합니다.", "UNKNOWN");
  }
  async authenticateGuest(_options?: MutationOptions): Promise<AuthSession> {
    await wait();
    return {
      accessToken: `mock-${crypto.randomUUID()}`,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    };
  }

  async createRecommendationSession(
    input: CreateRecommendationSessionInput,
    _options?: MutationOptions,
  ) {
    await wait();
    const session = createSession(input);
    sessions.set(session.sessionId, session);
    return session;
  }

  async getRecommendationSession(sessionId: string) {
    await wait();
    const session = sessions.get(sessionId);
    if (!session) {
      throw new ApiError("추천 세션이 만료되었습니다.", "SESSION_EXPIRED", 404);
    }
    return session;
  }

  async submitAnswer(
    sessionId: string,
    input: SubmitAnswerInput,
    _options?: MutationOptions,
  ) {
    await wait();
    const session = sessions.get(sessionId);
    if (!session) {
      throw new ApiError("추천 세션이 만료되었습니다.", "SESSION_EXPIRED", 404);
    }
    if (session.version !== input.sessionVersion) {
      throw new ApiError(
        "다른 화면에서 답변이 변경되었습니다.",
        "SESSION_VERSION_CONFLICT",
        409,
      );
    }
    if (
      session.status !== "IN_PROGRESS" ||
      session.nextQuestion.key !== input.questionKey
    ) {
      throw new ApiError(
        "현재 질문과 답변이 맞지 않습니다.",
        "VALIDATION_ERROR",
        422,
      );
    }

    if (
      session.nextQuestion.selectionType === "SINGLE" &&
      input.selectedValues.length !== 1
    ) {
      throw new ApiError(
        "선택지를 찾을 수 없습니다.",
        "VALIDATION_ERROR",
        422,
      );
    }
    const options = session.nextQuestion.options ?? [];
    if (
      input.selectedValues.length === 0 ||
      input.selectedValues.some(
        (selectedValue) =>
          !options.some(({ value }) => value === selectedValue),
      )
    ) {
      throw new ApiError(
        "선택지를 찾을 수 없습니다.",
        "VALIDATION_ERROR",
        422,
      );
    }

    const context = updateContext(
      session.context,
      input.questionKey,
      input.selectedValues,
    );
    const nextQuestion = questions[session.progress.current] ?? null;
    const next: RecommendationSession = nextQuestion
      ? {
          ...session,
          version: session.version + 1,
          context,
          progress: {
            current: session.progress.current + 1,
            estimatedTotal: questions.length,
          },
          nextQuestion,
        }
      : {
          sessionId: session.sessionId,
          mode: session.mode,
          status: "COMPLETED",
          version: session.version + 1,
          context,
          recommendations,
          completedAt: new Date().toISOString(),
        };
    sessions.set(sessionId, next);
    return next;
  }

  async submitFeedback(
    _input: SubmitFeedbackInput,
    _options?: MutationOptions,
  ) {
    await wait();
  }

  async upload(_file: File, _options?: MutationOptions): Promise<Upload> {
    await wait();
    return { id: crypto.randomUUID(), url: "mock://uploaded-photo" };
  }

  async createMealLog(input: CreateMealLogInput, _options?: MutationOptions) {
    await wait();
    const recommendation = recommendations.find(
      ({ resultId }) => resultId === input.recommendationResultId,
    );
    const mealLog: MealLog = {
      id: crypto.randomUUID(),
      ...(input.recommendationResultId
        ? { recommendationResultId: input.recommendationResultId }
        : {}),
      ...(input.foodId ? { foodId: input.foodId } : {}),
      menuName:
        input.customFoodName ?? recommendation?.food.name ?? "선택한 메뉴",
      rating: input.rating,
      ...(input.note ? { note: input.note } : {}),
      photoIds: input.photoIds ?? [],
      eatenAt: input.eatenAt ?? new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
    mealLogs = [mealLog, ...mealLogs];
    return mealLog;
  }

  async listMealLogs() {
    await wait();
    return mealLogs;
  }

  async getRecommendationEligibility(): Promise<RecommendationEligibility> {
    await wait();
    return { eligible: true, recordedDays: 12, requiredDays: 7 };
  }
}
