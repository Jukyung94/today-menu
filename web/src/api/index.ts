import { ApiError, type ApiClient } from "./client";
import { HttpApiClient } from "./httpClient";
import { MockApiClient } from "./mockClient";
import {
  clearAuthSession,
  readAuthSession,
  saveAuthSession,
} from "./storage";
import type { MutationOptions } from "./types";
import { getMemberSession, hasMemberMarker, refreshMember } from "../auth/supabase";

const apiMode = import.meta.env.VITE_API_MODE ?? "mock";
const baseUrl = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

export const apiClient: ApiClient =
  apiMode === "http"
    ? new HttpApiClient(baseUrl, () => getMemberSession()?.access_token ?? (hasMemberMarker() ? null : readAuthSession()?.accessToken ?? null))
    : new MockApiClient();

let guestAuthInFlight: Promise<ReturnType<typeof readAuthSession>> | null = null;

function newMutationOptions(): MutationOptions {
  return { idempotencyKey: crypto.randomUUID() };
}

export async function ensureGuestAuth(forceRefresh = false) {
  if (getMemberSession()) return null;
  if (hasMemberMarker()) throw new Error("회원 세션이 만료되었습니다. 다시 로그인해 주세요.");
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
  const identity = getMemberSession()?.user.id ?? "guest";
  const checkIdentity = (result: T) => {
    if ((getMemberSession()?.user.id ?? "guest") !== identity) {
      throw new Error("계정이 변경되어 요청을 중단했습니다.");
    }
    return result;
  };
  try {
    return checkIdentity(await operation());
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== "AUTH_REQUIRED") {
      throw error;
    }
    if (getMemberSession() || hasMemberMarker()) {
      await refreshMember();
      return checkIdentity(await operation());
    }
    clearAuthSession();
    await ensureGuestAuth(true);
    return checkIdentity(await operation());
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

export async function verifyMemberAccount() {
  if (!getMemberSession()) throw new Error("다시 로그인해 주세요.");
  const actor = await executeAuthenticatedQuery(() => apiClient.getCurrentActor());
  if (actor.type !== "REGISTERED") throw new Error("회원 인증을 확인하지 못했습니다.");
  return actor;
}

export { ApiError } from "./client";
export type { ApiClient, ApiErrorCode } from "./client";
export {
  clearRecommendationSessionId,
  readRecommendationSessionId,
  saveRecommendationSessionId,
} from "./storage";
export type * from "./types";
