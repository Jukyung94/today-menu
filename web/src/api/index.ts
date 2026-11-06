import { ApiError, type ApiClient } from "./client";
import { HttpApiClient } from "./httpClient";
import { MockApiClient } from "./mockClient";
import {
  clearAuthSession,
  readAuthSession,
  saveAuthSession,
} from "./storage";
import type { MutationOptions } from "./types";

const apiMode = import.meta.env.VITE_API_MODE ?? "mock";
const baseUrl = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

export const apiClient: ApiClient =
  apiMode === "http"
    ? new HttpApiClient(baseUrl, () => readAuthSession()?.accessToken ?? null)
    : new MockApiClient();

let guestAuthInFlight: Promise<ReturnType<typeof readAuthSession>> | null = null;

function newMutationOptions(): MutationOptions {
  return { idempotencyKey: crypto.randomUUID() };
}

export async function ensureGuestAuth(forceRefresh = false) {
  const existing = forceRefresh ? null : readAuthSession();
  if (existing) return existing;

  if (forceRefresh) clearAuthSession();
  if (!guestAuthInFlight) {
    guestAuthInFlight = apiClient
      .authenticateGuest(newMutationOptions())
      .then((session) => {
        saveAuthSession(session);
        return session;
      })
      .finally(() => {
        guestAuthInFlight = null;
      });
  }
  return guestAuthInFlight;
}

export async function executeAuthenticatedQuery<T>(
  operation: () => Promise<T>,
): Promise<T> {
  await ensureGuestAuth();
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== "AUTH_REQUIRED") {
      throw error;
    }
    clearAuthSession();
    await ensureGuestAuth(true);
    return operation();
  }
}

export async function executeAuthenticatedMutation<T>(
  operation: (options: MutationOptions) => Promise<T>,
): Promise<T> {
  // The closure is invoked again only after guest auth is refreshed. Keeping
  // this option outside it preserves the same Idempotency-Key on that retry.
  const options = newMutationOptions();
  return executeAuthenticatedQuery(() => operation(options));
}

export { ApiError } from "./client";
export type { ApiClient, ApiErrorCode } from "./client";
export {
  clearRecommendationSessionId,
  readRecommendationSessionId,
  saveRecommendationSessionId,
} from "./storage";
export type * from "./types";
