import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { LoginPage } from "./pages/LoginPage";
import { ModePage } from "./pages/ModePage";
import { RecommendationPage } from "./pages/RecommendationPage";
import { WelcomePage } from "./pages/WelcomePage";
import { useEffect, useState } from "react";
import { initializeMember, setMemberSession, supabase } from "./auth/supabase";
import "./App.css";

export default function App() {
  const [ready, setReady] = useState(false);
  const [identity, setIdentity] = useState(0);
  useEffect(() => {
    let active = true;
    const changed = () => setIdentity((value) => value + 1);
    window.addEventListener("today-menu-identity-changed", changed);
    void initializeMember().catch(() => undefined).finally(() => { if (active) setReady(true); });
    const subscription = supabase?.auth.onAuthStateChange((_event, session) => setMemberSession(session));
    return () => { active = false; window.removeEventListener("today-menu-identity-changed", changed); subscription?.data.subscription.unsubscribe(); };
  }, []);
  if (!ready) return <main className="auth-page">인증 상태를 확인하고 있어요...</main>;
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<WelcomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/auth/callback" element={<LoginPage />} />
        <Route path="/auth/recovery" element={<LoginPage />} />
        <Route path="/mode" element={<ModePage key={identity} />} />
        <Route path="/recommend" element={<RecommendationPage key={identity} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
