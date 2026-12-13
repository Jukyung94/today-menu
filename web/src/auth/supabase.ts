import { createClient, type Session } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
export const supabase = url && key && /^https?:\/\//.test(url)
  ? createClient(url, key, {
      auth: { flowType: "pkce", detectSessionInUrl: false, persistSession: true, autoRefreshToken: true },
    })
  : null;

const MEMBER_MARKER = "today-menu.member";
let currentSession: Session | null = null;

export function getMemberSession() { return currentSession; }
export function hasMemberMarker() { return localStorage.getItem(MEMBER_MARKER) === "1"; }
export function setMemberSession(session: Session | null) {
  const previous = currentSession?.user.id;
  currentSession = session;
  if (session) localStorage.setItem(MEMBER_MARKER, "1");
  if (previous !== session?.user.id) {
    sessionStorage.removeItem("today-menu.recommendation-session");
    window.dispatchEvent(new Event("today-menu-identity-changed"));
  }
}

export async function initializeMember() {
  if (!supabase) return;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error("회원 세션을 확인하지 못했습니다. 다시 로그인해 주세요.");
  setMemberSession(data.session);
}

export async function refreshMember() {
  if (!supabase) throw new Error("회원 인증 설정이 없습니다.");
  const { data, error } = await supabase.auth.refreshSession();
  if (error || !data.session) throw new Error("회원 세션이 만료되었습니다. 다시 로그인해 주세요.");
  setMemberSession(data.session);
  return data.session;
}

export async function signOutMember() {
  if (!supabase) throw new Error("회원 인증 설정이 없습니다.");
  const { error } = await supabase.auth.signOut();
  if (error) throw new Error("로그아웃하지 못했습니다. 다시 시도해 주세요.");
  localStorage.removeItem(MEMBER_MARKER);
  setMemberSession(null);
  window.dispatchEvent(new Event("today-menu-identity-changed"));
}

export const callbackUrl = (path = "/auth/callback") => `${window.location.origin}${path}`;

// Guest fallback is an explicit user choice, never a failed member refresh.
export async function chooseGuest() {
  if (supabase && (getMemberSession() || hasMemberMarker())) {
    await signOutMember();
  } else {
    localStorage.removeItem(MEMBER_MARKER);
    setMemberSession(null);
  }
}
