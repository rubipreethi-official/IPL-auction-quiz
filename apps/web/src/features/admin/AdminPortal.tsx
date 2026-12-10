import { useEffect, useState } from "react";
import { Route, Routes } from "react-router-dom";
import type { AdminUserDto } from "@ipl-quiz/shared";
import { apiRequest, setCsrfToken } from "../../lib/api.js";
import { AdminDashboardPage } from "./AdminDashboardPage.js";
import { AdminLiveRoomPage } from "./AdminLiveRoomPage.js";
import { AdminLoginPage } from "./AdminLoginPage.js";
import { AdminResultsPage } from "./AdminResultsPage.js";
import { QuizEditorPage } from "./QuizEditorPage.js";

export function AdminPortal() {
  const [admin, setAdmin] = useState<AdminUserDto | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    apiRequest<{ admin: AdminUserDto; csrfToken: string }>("/api/auth/me")
      .then((res) => {
        if (!active) return;
        setCsrfToken(res.csrfToken);
        setAdmin(res.admin);
      })
      .catch(() => {
        if (active) setAdmin(null);
      })
      .finally(() => {
        if (active) setChecking(false);
      });

    return () => {
      active = false;
    };
  }, []);

  if (checking) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        Verifying control room session...
      </main>
    );
  }

  if (!admin) {
    return <AdminLoginPage onLoggedIn={setAdmin} />;
  }

  return (
    <Routes>
      <Route index element={<AdminDashboardPage admin={admin} onLoggedOut={() => setAdmin(null)} />} />
      <Route path="quizzes/:quizId" element={<QuizEditorPage />} />
      <Route path="matches/:matchId" element={<AdminLiveRoomPage />} />
      <Route path="matches/:matchId/results" element={<AdminResultsPage />} />
    </Routes>
  );
}
