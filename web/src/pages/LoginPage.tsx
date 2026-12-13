import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { authError, type AuthField } from "../auth/authError";
import { callbackUrl, chooseGuest, getMemberSession, setMemberSession, signOutMember, supabase } from "../auth/supabase";

import { verifyMemberAccount } from "../api";

type Screen = "login" | "signup" | "forgot" | "recovery" | "callback";

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [screen, setScreen] = useState<Screen>(location.pathname === "/auth/callback" ? "callback" : location.pathname === "/auth/recovery" ? "recovery" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; failed: boolean; field?: AuthField }>({ text: "", failed: false });
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);
  const [member, setMember] = useState(Boolean(getMemberSession()));
  const [recoveryVerified, setRecoveryVerified] = useState(false);
  const callbackStarted = useRef(false);
  const alertRef = useRef<HTMLDivElement>(null);

  function show(text: string, failed = false) { setNotice({ text, failed }); }
  function clearError(field: AuthField) {
    if (notice.failed && (!notice.field || notice.field === field)) show("");
  }
  useEffect(() => {
    if (notice.failed) alertRef.current?.scrollIntoView({ block: "nearest" });
  }, [notice]);
  useEffect(() => {
    const changed = () => setMember(Boolean(getMemberSession()));
    window.addEventListener("today-menu-identity-changed", changed);
    return () => window.removeEventListener("today-menu-identity-changed", changed);
  }, []);
  useEffect(() => {
    if (screen !== "callback" && screen !== "recovery") return;
    if (callbackStarted.current) return;
    callbackStarted.current = true;
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const providerError = params.has("error") || params.has("error_code") || window.location.hash.includes("error=");
    window.history.replaceState(null, "", window.location.pathname);
    if (!supabase || !code || providerError) {
      show("인증 링크가 만료되었거나 유효하지 않습니다. 다시 요청해 주세요.", true);
      return;
    }
    setBusy(true);
    void supabase.auth.exchangeCodeForSession(code).then(async ({ data, error }) => {
      if (error || !data.session) { show("인증을 완료하지 못했습니다. 같은 기기에서 새 링크를 요청해 주세요.", true); return; }
      setMemberSession(data.session);
      setMember(true);
      if (screen === "recovery") setRecoveryVerified(true);
      if (screen === "callback") await verifyMemberAccount();
      show(screen === "recovery" ? "새 비밀번호를 입력해 주세요." : "인증이 완료되었습니다.");
      if (screen === "callback") setScreen("login");
    }).catch(() => show("인증 서버에 연결하지 못했습니다. 다시 시도해 주세요.", true)).finally(() => setBusy(false));
  }, [screen]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    setBusy(true); show("");
    try {
      if (screen === "recovery") {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setPassword(""); setScreen("login"); show("비밀번호를 변경했습니다.");
      } else if (screen === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: callbackUrl("/auth/recovery") });
        if (error) throw error;
        show("계정이 있다면 비밀번호 재설정 안내 메일을 보내드렸습니다.");
      } else if (screen === "signup") {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: callbackUrl() } });
        if (error) throw error;
        setPassword("");
        if (data.session) { setMemberSession(data.session); setMember(true); await verifyMemberAccount(); show("가입이 완료되었습니다."); }
        else {
          setConfirmationEmail(email.trim());
          show("가입 확인 메일을 확인해 주세요. 인증 후 이 기기에서 로그인해 주세요.");
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error || !data.session) throw error ?? new Error();
        setMemberSession(data.session); setMember(true); setPassword(""); await verifyMemberAccount(); show("로그인했습니다.");
      }
    } catch (error) {
      const fallback = getMemberSession() && screen !== "recovery"
        ? "인증은 되었지만 서비스 연결을 확인하지 못했습니다. 잠시 후 계속하기를 눌러 주세요."
        : "요청을 완료하지 못했어요. 잠시 후 다시 시도해 주세요.";
      setNotice({ ...authError(error, fallback), failed: true });
    }
    finally { setBusy(false); }
  }

  async function resend() {
    if (!supabase || !confirmationEmail || busy) return;
    setBusy(true);
    try { const { error } = await supabase.auth.resend({ type: "signup", email: confirmationEmail, options: { emailRedirectTo: callbackUrl() } }); if (error) throw error; show("가입 확인 메일 재발송을 요청했습니다."); }
    catch (error) { show(authError(error, "메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.").text, true); }
    finally { setBusy(false); }
  }

  async function oauth(provider: "google" | "kakao") {
    if (!supabase || busy) return;
    setBusy(true);
    try { const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: callbackUrl() } }); if (error) throw error; }
    catch { show("소셜 로그인을 시작하지 못했습니다. 공급자 설정을 확인해 주세요.", true); setBusy(false); }
  }

  async function continueMember() {
    if (busy) return;
    setBusy(true);
    try { await verifyMemberAccount(); navigate("/mode"); }
    catch { show("서비스 연결을 확인하지 못했습니다. 서버 실행 상태를 확인하거나 다시 로그인해 주세요.", true); }
    finally { setBusy(false); }
  }

  async function continueGuest() {
    if (busy) return;
    setBusy(true);
    try { await chooseGuest(); navigate("/mode"); }
    catch { show("게스트 전환을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.", true); }
    finally { setBusy(false); }
  }

  const hasForm = screen !== "callback" && (!member || screen === "recovery");
  const alert = notice.failed && <div ref={alertRef} id="auth-error" className="auth-error" role="alert">{notice.text}</div>;
  return <main className="auth-page">
    <Link className="auth-back" to="/">← 돌아가기</Link>
    <section className="auth-card">
      <span className="welcome-logo">오늘</span>
      <p className="eyebrow">나의 메뉴 취향 저장하기</p>
      <h1>{screen === "signup" ? "회원가입" : screen === "forgot" ? "비밀번호 찾기" : screen === "recovery" ? "비밀번호 재설정" : "반가워요!"}</h1>
      {!supabase && <p role="alert">회원 인증이 설정되지 않았습니다. 게스트로 이용할 수 있어요.</p>}
      {member && screen !== "recovery" ? <>
        <p>회원으로 로그인되어 있어요.</p><p className="entry-note">회원 기록은 게스트 기록과 별도로 저장됩니다.</p>
        <button className="auth-provider" disabled={busy} onClick={() => void continueMember()}>계속하기</button>
        <button className="auth-guest" disabled={busy} onClick={() => { setBusy(true); void signOutMember().then(() => { setMember(false); show("로그아웃했습니다."); }).catch(() => show("로그아웃하지 못했습니다.", true)).finally(() => setBusy(false)); }}>로그아웃</button>
      </> : screen !== "callback" && <>
        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          {screen !== "recovery" && <label>이메일
            <input type="email" autoComplete="email" required readOnly={busy} value={email}
              aria-invalid={notice.field === "email"} aria-describedby={notice.field === "email" ? "auth-error" : undefined}
              onChange={(event) => {
                setEmail(event.target.value);
                if (!notice.failed) show("");
                else clearError("email");
                setConfirmationEmail(null);
              }} />
          </label>}
          {notice.field === "email" && alert}
          {screen !== "forgot" && <label>비밀번호
            <input type="password" autoComplete={screen === "login" ? "current-password" : "new-password"} minLength={6} required readOnly={busy} value={password}
              aria-invalid={notice.field === "password"} aria-describedby={notice.field === "password" ? "auth-error" : undefined}
              onChange={(event) => { setPassword(event.target.value); clearError("password"); }} />
          </label>}
          {notice.field !== "email" && alert}
          <button className="auth-provider" disabled={!supabase || busy || (screen === "recovery" && !recoveryVerified)}>{screen === "signup" ? "이메일로 가입하기" : screen === "forgot" ? "재설정 메일 보내기" : screen === "recovery" ? "비밀번호 변경" : "이메일로 로그인"}</button>
        </form>
        {(screen === "login" || screen === "signup") && <>
          <button className="auth-provider kakao" disabled={!supabase || busy || import.meta.env.VITE_AUTH_KAKAO_ENABLED !== "true"} onClick={() => void oauth("kakao")}>카카오로 계속하기</button>
          <button className="auth-provider" disabled={!supabase || busy || import.meta.env.VITE_AUTH_GOOGLE_ENABLED !== "true"} onClick={() => void oauth("google")}>Google로 계속하기</button>
          {import.meta.env.VITE_AUTH_KAKAO_ENABLED !== "true" && import.meta.env.VITE_AUTH_GOOGLE_ENABLED !== "true" && <p className="entry-note">소셜 로그인은 준비 중이에요.</p>}
          <div className="auth-links" aria-label="계정 도움말">
            <button className="auth-link" disabled={busy} onClick={() => { setScreen(screen === "login" ? "signup" : "login"); show(""); }}>{screen === "login" ? "회원가입" : "로그인"}</button>
            {screen === "login" && <><span aria-hidden="true">·</span><button className="auth-link" disabled={busy} onClick={() => { setScreen("forgot"); show(""); }}>비밀번호 찾기</button></>}
          </div>
        </>}
        {screen === "forgot" && <button className="auth-guest" disabled={busy} onClick={() => { setScreen("login"); show(""); }}>로그인으로 돌아가기</button>}
        <button className="auth-guest auth-guest-secondary" disabled={busy} onClick={() => void continueGuest()}>가입 없이 둘러보기</button>
      </>}
      {!hasForm && alert}
      {notice.text && !notice.failed && <p className="saved" role="status">{notice.text}</p>}
      {confirmationEmail && !member && (screen === "signup" || screen === "login") && <div className="auth-confirmation">
        <p>확인 메일을 받지 못하셨나요?</p>
        <button className="auth-link" disabled={!supabase || busy} onClick={() => void resend()}>인증 메일 다시 보내기</button>
      </div>}
    </section>
  </main>;
}
