import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Copy, Edit3, LogOut, Play, Plus, Trash2, Trophy } from "lucide-react";
import type { AdminUserDto, MatchSettingsInput, MatchSummaryDto, QuizSummaryDto } from "@ipl-quiz/shared";
import { ApiClientError, apiRequest } from "../../lib/api.js";
import { HostMatchSettingsModal } from "./HostMatchSettingsModal.js";

interface AdminDashboardPageProps {
  admin: AdminUserDto;
  onLoggedOut: () => void;
}

export function AdminDashboardPage({ admin, onLoggedOut }: AdminDashboardPageProps) {
  const navigate = useNavigate();
  const [quizzes, setQuizzes] = useState<QuizSummaryDto[]>([]);
  const [matches, setMatches] = useState<MatchSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);
  const [hostModalQuiz, setHostModalQuiz] = useState<QuizSummaryDto | null>(null);
  const [launchingMatch, setLaunchingMatch] = useState(false);

  async function loadQuizzes() {
    setLoading(true);
    setError(null);
    try {
      const [quizData, matchData] = await Promise.all([
        apiRequest<{ quizzes: QuizSummaryDto[] }>("/api/quizzes"),
        apiRequest<{ matches: MatchSummaryDto[] }>("/api/matches"),
      ]);
      setQuizzes(quizData.quizzes);
      setMatches(matchData.matches);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load dashboard data.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadQuizzes();
  }, []);

  async function handleCreateQuiz(e: FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const res = await apiRequest<{ quiz: { id: string } }>("/api/quizzes", {
        method: "POST",
        body: JSON.stringify({ title: newTitle.trim(), description: newDesc.trim() }),
      });
      setNewTitle("");
      setNewDesc("");
      navigate(`/admin/quizzes/${res.quiz.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not create quiz.");
    } finally {
      setCreating(false);
    }
  }

  async function handleDuplicate(quizId: string) {
    setError(null);
    try {
      await apiRequest(`/api/quizzes/${quizId}/duplicate`, { method: "POST" });
      await loadQuizzes();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not duplicate quiz.");
    }
  }

  async function handleDelete(quizId: string, title: string) {
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
    setError(null);
    try {
      await apiRequest(`/api/quizzes/${quizId}`, { method: "DELETE" });
      setQuizzes((prev) => prev.filter((q) => q.id !== quizId));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not delete quiz.");
    }
  }

  async function handleHostMatch(quizId: string, settings: MatchSettingsInput) {
    setError(null);
    setLaunchingMatch(true);
    try {
      const res = await apiRequest<{ match: { id: string } }>("/api/matches", {
        method: "POST",
        body: JSON.stringify({ quizId, settings }),
      });
      setHostModalQuiz(null);
      navigate(`/admin/matches/${res.match.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not launch match.");
    } finally {
      setLaunchingMatch(false);
    }
  }

  async function handleLogout() {
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
    } finally {
      onLoggedOut();
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/70">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500 text-slate-950">
              <Trophy className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white">IPL Auction Quiz • Admin</h1>
              <p className="text-xs text-slate-400">{admin.email}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-rose-400/60 hover:text-rose-300"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8">
        {error && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
          >
            {error}
          </div>
        )}

        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="text-base font-bold text-amber-300">Create New Quiz</h2>
          <form onSubmit={handleCreateQuiz} className="mt-4 grid gap-3 sm:grid-cols-12">
            <input
              type="text"
              required
              minLength={2}
              maxLength={160}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Quiz title (e.g. Mega Auction Finals 2026)"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none sm:col-span-5"
            />
            <input
              type="text"
              maxLength={1000}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Short description (optional)"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none sm:col-span-5"
            />
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-60 sm:col-span-2"
            >
              <Plus className="h-4 w-4" />
              {creating ? "Creating..." : "Create"}
            </button>
          </form>
        </section>

        <section className="mt-8">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white">Your Quizzes</h2>
            <span className="text-xs text-slate-400">{quizzes.length} total</span>
          </div>

          {loading ? (
            <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-900/40 p-8 text-center text-sm text-slate-400">
              Loading quizzes...
            </div>
          ) : quizzes.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-slate-800 bg-slate-900/30 p-8 text-center text-sm text-slate-400">
              No quizzes yet. Create your first quiz above or run <code>pnpm db:seed</code> for the
              10-question sample quiz.
            </div>
          ) : (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {quizzes.map((quiz) => (
                <article
                  key={quiz.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/70 p-5"
                >
                  <div>
                    <h3 className="text-base font-bold text-white">{quiz.title}</h3>
                    {quiz.description && (
                      <p className="mt-1 line-clamp-2 text-xs text-slate-400">{quiz.description}</p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2 text-xs">
                      <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-300">
                        {quiz.questionCount} questions
                      </span>
                      <span className="rounded-full bg-blue-500/15 px-2.5 py-0.5 font-semibold text-blue-300">
                        {quiz.matchCount} matches run
                      </span>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
                    <button
                      type="button"
                      disabled={quiz.questionCount === 0}
                      onClick={() => setHostModalQuiz(quiz)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Host Match
                    </button>
                    <Link
                      to={`/admin/quizzes/${quiz.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit Questions
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleDuplicate(quiz.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-amber-400/50"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(quiz.id, quiz.title)}
                      className="ml-auto inline-flex items-center gap-1 rounded-lg border border-slate-800 px-2.5 py-1.5 text-xs text-rose-300 hover:border-rose-500/50 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {matches.length > 0 && (
          <section className="mt-10">
            <h2 className="text-lg font-bold text-white">Recent Matches</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {matches.slice(0, 6).map((m) => (
                <Link
                  key={m.id}
                  to={`/admin/matches/${m.id}`}
                  className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 hover:border-amber-400/50"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-base font-extrabold text-amber-400">
                      #{m.code}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 font-semibold text-slate-200">
                      {m.status}
                    </span>
                  </div>
                  <p className="mt-1.5 truncate text-sm font-semibold text-white">{m.quizTitle}</p>
                  <p className="mt-1 text-xs text-slate-400">{m.playerCount} player(s)</p>
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>

      {hostModalQuiz && (
        <HostMatchSettingsModal
          quizTitle={hostModalQuiz.title}
          launching={launchingMatch}
          onClose={() => setHostModalQuiz(null)}
          onLaunch={(settings) => handleHostMatch(hostModalQuiz.id, settings)}
        />
      )}
    </div>
  );
}
