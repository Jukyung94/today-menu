import assert from "node:assert/strict";
import type { Session } from "@supabase/supabase-js";
import { authError } from "../src/auth/authError";
import { saveAuthSession, readAuthSession } from "../src/api/storage";
import { ensureGuestAuth, executeAuthenticatedQuery, verifyMemberAccount } from "../src/api/index";
import { chooseGuest, getMemberSession, hasMemberMarker, refreshMember, setMemberSession, supabase } from "../src/auth/supabase";

const invalidEmail = { code: "email_address_invalid", message: 'Email address "test@gamil.com" is invalid' };
assert.deepEqual(authError(invalidEmail, "fallback"), {
  field: "email",
  text: "이메일 주소를 확인해 주세요.",
});
assert.equal(authError({ code: "weak_password" }, "fallback").field, "password");
assert.match(authError({ code: "invalid_credentials" }, "fallback").text, /이메일 또는 비밀번호/);
assert.match(authError({ code: "over_email_send_rate_limit" }, "fallback").text, /발송 한도/);
assert.deepEqual(authError(new Error("private"), "fallback"), { text: "fallback" });

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}
const local = new MemoryStorage();
const storage = new MemoryStorage();
Object.assign(globalThis, { localStorage: local, sessionStorage: storage, window: { sessionStorage: storage, dispatchEvent: () => true } });
assert.equal(supabase, null);
await assert.rejects(() => refreshMember(), /설정/);
saveAuthSession({ accessToken: "guest-token", expiresAt: "2099-01-01T00:00:00.000Z" });
storage.setItem("today-menu.recommendation-session", "guest-session");
setMemberSession({ access_token: "member-token", user: { id: "member-1" } } as Session);
assert.equal(storage.getItem("today-menu.recommendation-session"), null);
assert.equal(readAuthSession()?.accessToken, "guest-token");
assert.equal(await ensureGuestAuth(), null);
assert.equal(hasMemberMarker(), true);
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = (async (url, init) => {
    assert.ok(String(url).endsWith("/auth/me"));
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer member-token");
    return Response.json({ actor: { id: "00000000-0000-4000-8000-000000000001", type: "REGISTERED" } });
  }) as typeof fetch;
  assert.equal((await verifyMemberAccount()).type, "REGISTERED");
  storage.setItem("today-menu.recommendation-session", "member-session");
  setMemberSession({ access_token: "other-token", user: { id: "member-2" } } as Session);
  assert.equal(storage.getItem("today-menu.recommendation-session"), null);
  await assert.rejects(() => executeAuthenticatedQuery(async () => { setMemberSession(null); return "stale"; }), /계정/);
  await assert.rejects(() => ensureGuestAuth(), /회원 세션/);
  let guestCreated = false;
  globalThis.fetch = (async () => { guestCreated = true; return Response.json({}); }) as typeof fetch;
  await assert.rejects(() => executeAuthenticatedQuery(async () => "must not run"), /회원 세션/);
  assert.equal(guestCreated, false);
  await chooseGuest();
  assert.equal(hasMemberMarker(), false);
  assert.equal(getMemberSession(), null);
  assert.equal((await ensureGuestAuth())?.accessToken, "guest-token");
} finally { globalThis.fetch = originalFetch; }
console.log("Auth contract: member/guest isolation, backend identity, expiry and explicit guest choice passed.");
