import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  apiClient,
  clearRecommendationSessionId,
  executeAuthenticatedMutation,
  executeAuthenticatedQuery,
  type AnswerValue,
  type MealLog,
  type MenuRecommendation,
  type RecommendationContext,
} from "../api";
import { useRecommendationFlow } from "../state/useRecommendationFlow";

type View = "flow" | "log" | "saved" | "history";

const contextValueLabels: Record<string, string> = {
  KOREAN: "한식",
  CHINESE: "중식",
  WESTERN: "양식",
  JAPANESE: "일식",
  RICE_BOWL: "밥",
  NOODLE: "면",
  SOUP_STEW: "국물",
  SALAD: "가벼운 메뉴",
  SPICY: "매콤한 맛",
  MILD: "담백한 맛",
  FRESH: "시원한 맛",
  SOLO: "혼자 먹어요",
  HEARTY: "든든하게",
  QUICK: "빨리 먹고 싶어요",
  GROUP: "여럿이 함께",
};

function contextLabels(context: RecommendationContext) {
  return [
    context.category,
    context.mealForm,
    ...(context.tastes ?? []),
    context.situation,
  ]
    .filter(
      (value): value is string =>
        Boolean(value) && value !== "ANY" && value !== "UNKNOWN",
    )
    .map((value) => contextValueLabels[value] ?? value);
}

function foodEmoji(name: string) {
  if (name.includes("찌개") || name.includes("탕")) return "🥘";
  if (name.includes("면") || name.includes("모밀")) return "🍜";
  if (name.includes("밥")) return "🍛";
  return "🍽️";
}

function formatMealDate(value: string) {
  const date = new Date(value);
  const today = new Date();
  const day = 86_400_000;
  const difference = Math.floor(
    (Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) -
      Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())) /
      day,
  );
  if (difference === 0) return "오늘";
  if (difference === 1) return "어제";
  return new Intl.DateTimeFormat("ko-KR", {
    month: "short",
    day: "numeric",
  }).format(date);
}

export function RecommendationPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const mode = searchParams.get("mode") === "random"
    ? "PERSONALIZED_RANDOM"
    : "GUIDED";
  const flow = useRecommendationFlow(mode);
  const [view, setView] = useState<View>("flow");
  const [selectedResult, setSelectedResult] =
    useState<MenuRecommendation | null>(null);
  const [selectedValues, setSelectedValues] = useState<AnswerValue[]>([]);
  const [numberValue, setNumberValue] = useState("");
  const [rating, setRating] = useState(5);
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [history, setHistory] = useState<MealLog[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const saveInFlight = useRef(false);
  const uploadedPhoto = useRef<{ file: File; uploadId: string } | null>(null);
  const pendingMeal = useRef<{
    signature: string;
    idempotencyKey: string;
    eatenAt: string;
  } | null>(null);

  const question =
    flow.session?.status === "IN_PROGRESS"
      ? flow.session.nextQuestion
      : null;
  const questionKey = question?.key;

  useEffect(() => {
    setSelectedValues([]);
    setNumberValue("");
  }, [questionKey]);

  useEffect(() => {
    if (view !== "history") return;
    let active = true;
    async function loadHistory() {
      setHistoryLoading(true);
      setHistoryError(null);
      try {
        const logs = await executeAuthenticatedQuery(() =>
          apiClient.listMealLogs(),
        );
        if (active) setHistory(logs);
      } catch (error) {
        if (active) {
          setHistoryError(
            error instanceof Error
              ? error.message
              : "식사 기록을 불러오지 못했습니다.",
          );
        }
      } finally {
        if (active) setHistoryLoading(false);
      }
    }
    void loadHistory();
    return () => {
      active = false;
    };
  }, [view, saved]);

  const labels = useMemo(
    () => contextLabels(flow.session?.context ?? { contextVersion: 0 }),
    [flow.session?.context],
  );

  function toggleValue(value: AnswerValue) {
    setSelectedValues((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  function selectResult(result: MenuRecommendation) {
    if (selectedResult?.resultId !== result.resultId) pendingMeal.current = null;
    setSelectedResult(result);
    setSaved(false);
    setFormError(null);
    setView("log");
    void executeAuthenticatedMutation((options) =>
      apiClient.submitFeedback(
        {
          resultId: result.resultId,
          actionType: "SELECTED",
        },
        options,
      ),
    ).catch((error: unknown) => {
      setFormError(
        error instanceof Error
          ? `메뉴 선택을 반영하지 못했습니다: ${error.message}`
          : "메뉴 선택을 반영하지 못했습니다.",
      );
    });
  }

  async function saveMealLog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedResult || saving || saved || saveInFlight.current) return;
    saveInFlight.current = true;
    setSaving(true);
    setSaved(false);
    setFormError(null);
    try {
      let uploadId: string | undefined;
      if (photo) {
        if (uploadedPhoto.current?.file === photo) {
          uploadId = uploadedPhoto.current.uploadId;
        } else {
          const uploaded = await executeAuthenticatedMutation((options) =>
            apiClient.upload(photo, options),
          );
          uploadId = uploaded.id;
          uploadedPhoto.current = { file: photo, uploadId };
        }
      }
      const signature = JSON.stringify({
        resultId: selectedResult.resultId,
        foodId: selectedResult.food.id,
        rating,
        note: note.trim(),
        uploadId: uploadId ?? null,
      });
      if (pendingMeal.current?.signature !== signature) {
        pendingMeal.current = {
          signature,
          idempotencyKey: crypto.randomUUID(),
          eatenAt: new Date().toISOString(),
        };
      }
      const request = pendingMeal.current;
      await executeAuthenticatedMutation((options) =>
        apiClient.createMealLog(
          {
            recommendationResultId: selectedResult.resultId,
            foodId: selectedResult.food.id,
            rating,
            note: note.trim() || undefined,
            photoIds: uploadId ? [uploadId] : undefined,
            eatenAt: request.eatenAt,
          },
          { ...options, idempotencyKey: request.idempotencyKey },
        ),
      );
      pendingMeal.current = null;
      // A completed recommendation should not be restored as an unsaved meal.
      try { clearRecommendationSessionId(); } catch { /* The meal is already saved. */ }
      setSaved(true);
      setView("saved");
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : "식사 기록을 저장하지 못했습니다.",
      );
    } finally {
      setSaving(false);
      saveInFlight.current = false;
    }
  }

  return (
    <main className="app">
      <header>
        <button className="brand" disabled={saving} onClick={() => navigate("/")}>
          <b>오늘</b> 오늘 메뉴
        </button>
        <nav>
          <button
            className={view === "history" ? "active" : ""}
            disabled={saving}
            onClick={() => setView("history")}
          >
            기록
          </button>
          <button disabled={saving} onClick={() => navigate("/login")}>계정</button>
        </nav>
      </header>

      {view === "flow" &&
        (flow.status === "LOADING" || flow.status === "RECOVERING" || flow.status === "SUBMITTING") && (
          <section className="quiz flow-message" role="status" aria-live="polite">
            {flow.status === "SUBMITTING" ? (
              <span className="answer-spinner" aria-hidden="true" />
            ) : (
              <b aria-hidden="true">{flow.status === "RECOVERING" ? "↻" : "🍽️"}</b>
            )}
            <h2>
              {flow.status === "RECOVERING"
                ? "최신 답변을 불러오고 있어요."
                : flow.status === "SUBMITTING"
                  ? flow.session?.status === "IN_PROGRESS" &&
                    flow.session.progress.current >= flow.session.progress.estimatedTotal
                    ? "답변을 바탕으로 메뉴를 고르고 있어요."
                    : "답변을 확인하고 다음 질문을 준비하고 있어요."
                  : "오늘의 추천을 준비하고 있어요."}
            </h2>
          </section>
        )}

      {view === "flow" && flow.status === "ERROR" && (
        <section className="quiz flow-message" role="alert">
          <b>!</b>
          <h2>추천을 이어가지 못했어요.</h2>
          <p className="description">{flow.error}</p>
          <button className="primary" onClick={() => void flow.retry()}>
            다시 시도하기 →
          </button>
        </section>
      )}

      {view === "flow" && question && flow.status === "READY" && (
        <section className="quiz">
          <button
            className="text-button"
            onClick={() => navigate("/mode")}
          >
            ← 추천 방식
          </button>
          <div className="progress">
            <span>오늘의 메뉴 추천</span>
            <span>
              {flow.session?.status === "IN_PROGRESS"
                ? `${flow.session.progress.current} / ${flow.session.progress.estimatedTotal}`
                : null}
            </span>
          </div>
          <div className="bar">
            <i
              style={{
                width: `${
                  flow.session?.status === "IN_PROGRESS"
                    ? (flow.session.progress.current /
                        flow.session.progress.estimatedTotal) *
                      100
                    : 0
                }%`,
              }}
            />
          </div>
          <p className="eyebrow">취향 선택</p>
          <h2>{question.text}</h2>
          {question.description && (
            <p className="description">{question.description}</p>
          )}

          {question.selectionType === "NUMBER" ? (
            <form
              className="number-answer"
              onSubmit={(event) => {
                event.preventDefault();
                if (numberValue) void flow.answer([Number(numberValue)]);
              }}
            >
              <input
                type="number"
                value={numberValue}
                onChange={(event) => setNumberValue(event.target.value)}
                aria-label={question.text}
                required
              />
              <button className="primary">
                다음 →
              </button>
            </form>
          ) : (
            <>
              <div className="choices">
                {(question.options ?? [])
                  .filter((option) => !option.isFallback)
                  .map((option) => {
                    const selected = selectedValues.includes(option.value);
                    return (
                      <button
                        key={String(option.value)}
                        className={selected ? "selected" : ""}
                        onClick={() => {
                          if (question.selectionType === "MULTIPLE") {
                            toggleValue(option.value);
                          } else {
                            void flow.answer([option.value]);
                          }
                        }}
                      >
                        <b>{option.icon ?? "•"}</b>
                        <strong>{option.label}</strong>
                        <i>{selected ? "✓" : "→"}</i>
                      </button>
                    );
                  })}
              </div>
              {question.selectionType === "MULTIPLE" && (
                <button
                  className="primary choice-submit"
                  disabled={selectedValues.length === 0}
                  onClick={() => void flow.answer(selectedValues)}
                >
                  선택 완료 →
                </button>
              )}
              {question.options?.find((option) => option.isFallback) && (
                <button
                  className="text-button center"
                  onClick={() => {
                    const fallback = question.options?.find(
                      (option) => option.isFallback,
                    );
                    if (fallback) void flow.answer([fallback.value]);
                  }}
                >
                  잘 모르겠어요
                </button>
              )}
            </>
          )}
        </section>
      )}

      {view === "flow" &&
        flow.session?.status === "COMPLETED" &&
        flow.status !== "ERROR" && (
          <section className="result">
            <p className="eyebrow">오늘의 추천</p>
            <h2>
              취향에 맞춰
              <br />
              <i>{flow.session.recommendations.length}가지 메뉴</i>를 골랐어요.
            </h2>
            {labels.length > 0 && <p className="pill">{labels.join(" · ")}</p>}
            <div className="menu-list">
              {flow.session.recommendations.map((result) => (
                <article key={result.resultId}>
                  <em>{String(result.rank).padStart(2, "0")}</em>
                  <b className="food">{foodEmoji(result.food.name)}</b>
                  <div>
                    <h3>{result.food.name}</h3>
                    <p>
                      {result.matchedTags.map((tag) => (
                        <span key={tag.key}>{tag.label}</span>
                      ))}
                    </p>
                    <small>{result.reason}</small>
                  </div>
                  <button onClick={() => selectResult(result)}>
                    이 메뉴 선택 →
                  </button>
                </article>
              ))}
            </div>
            <p className="result-actions">
              <button onClick={flow.restart}>조건 바꾸기</button>
              <button onClick={() => navigate("/")}>나중에 결정하기</button>
            </p>
          </section>
        )}

      {view === "log" && selectedResult && (
        <section className="log">
          <div>
            <button className="text-button" disabled={saving} onClick={() => setView("flow")}>
              ← 추천 결과
            </button>
            <p className="eyebrow">식사 기록</p>
            <h2>
              {selectedResult.food.name}
              <br />
              맛있게 드셨나요?
            </h2>
            <p className="description">
              한 줄 메모와 사진으로 오늘의 한 끼를 남겨보세요.
            </p>
          </div>
          <form onSubmit={saveMealLog}>
            <label>만족도</label>
            <p className="stars">
              {[1, 2, 3, 4, 5].map((score) => (
                <button
                  type="button"
                  disabled={saving}
                  className={rating >= score ? "on" : ""}
                  onClick={() => {
                    if (score !== rating) pendingMeal.current = null;
                    setRating(score);
                  }}
                  key={score}
                >
                  ★
                </button>
              ))}
            </p>
            <label htmlFor="note">
              짧은 메모 <small>선택</small>
            </label>
            <textarea
              id="note"
              value={note}
              disabled={saving}
              onChange={(event) => {
                pendingMeal.current = null;
                setNote(event.target.value);
              }}
              placeholder="예: 매콤해서 기분 전환이 됐어요."
            />
            <label className="upload" htmlFor="photo">
              <input
                id="photo"
                type="file"
                accept="image/*"
                disabled={saving}
                onChange={(event) =>
                  {
                    uploadedPhoto.current = null;
                    pendingMeal.current = null;
                    setPhoto(event.target.files?.[0] ?? null);
                  }
                }
              />
              <b>＋</b>
              <strong>{photo ? photo.name : "사진 한 장 추가하기"}</strong>
              <small>선택 · 사진은 비공개로 저장돼요</small>
            </label>
            <button className="primary" disabled={saving}>
              {saving ? "저장하고 있어요..." : "식사 기록 저장하기 →"}
            </button>
            {formError && (
              <p className="inline-error" role="alert">
                {formError}
              </p>
            )}
          </form>
        </section>
      )}

      {view === "saved" && (
        <section className="quiz flow-message" role="status">
          <b aria-hidden="true">✓</b>
          <p className="eyebrow">식사 기록</p>
          <h2>오늘의 식사를 기록했어요.</h2>
          <p className="description">남겨주신 기록을 다음 추천에 반영할게요.</p>
          <button className="primary" onClick={() => setView("history")}>
            내 식사 기록 보기 →
          </button>
          <button className="text-button center" onClick={() => navigate("/")}>
            처음으로
          </button>
        </section>
      )}

      {view === "history" && (
        <section className="history">
          <p className="eyebrow">나의 식사 기록</p>
          <h2>
            최근,
            <br />
            <i>{history.length}번의 맛있는 선택</i>
          </h2>
          <div className="stats">
            <article>
              <small>기록한 식사</small>
              <strong>{history.length}끼</strong>
            </article>
            <article>
              <small>평균 만족도</small>
              <strong>
                {history.length
                  ? (
                      history.reduce((sum, log) => sum + log.rating, 0) /
                      history.length
                    ).toFixed(1)
                  : "-"}{" "}
                ★
              </strong>
            </article>
            <article>
              <small>사진이 있는 기록</small>
              <strong>{history.filter((log) => log.photoIds.length > 0).length}장</strong>
            </article>
          </div>
          <p className="recent-title">최근 기록</p>
          {historyLoading && <p className="description">불러오고 있어요...</p>}
          {historyError && (
            <p className="inline-error" role="alert">
              {historyError}
            </p>
          )}
          {history.map((log) => (
            <article className="history-row" key={log.id}>
              <small>{formatMealDate(log.eatenAt)}</small>
              <strong>
                {log.menuName}
                <span>
                  {log.note ?? `만족도 ${log.rating}점`}
                  {log.photoIds.length > 0 ? " · 사진 1장" : ""}
                </span>
              </strong>
              <b>{foodEmoji(log.menuName)}</b>
            </article>
          ))}
        </section>
      )}
    </main>
  );
}
