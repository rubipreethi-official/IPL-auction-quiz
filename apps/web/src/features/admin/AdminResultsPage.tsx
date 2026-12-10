import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Download, Flame, Trophy } from "lucide-react";
import { type MatchResultsDto } from "@ipl-quiz/shared";
import { AwardsPanel } from "../../components/AwardsPanel.js";
import { ApiClientError, apiRequest } from "../../lib/api.js";

export function AdminResultsPage() {
  const { matchId } = useParams<{ matchId: string }>();
  const [results, setResults] = useState<MatchResultsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!matchId) return;
    setLoading(true);
    apiRequest<MatchResultsDto>(`/api/matches/${matchId}/results`)
      .then(setResults)
      .catch((err) =>
        setError(err instanceof ApiClientError ? err.message : "Could not load match results."),
      )
      .finally(() => setLoading(false));
  }, [matchId]);

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-950 p-8 text-center text-sm text-slate-400">
        Loading post-match analytics...
      </main>
    );
  }

  if (!results) {
    return (
      <main className="min-h-screen bg-slate-950 p-8 text-center">
        <p className="text-rose-300">{error ?? "Results unavailable."}</p>
        <Link to="/admin" className="mt-4 inline-block text-sm text-amber-300 underline">
          Back to Dashboard
        </Link>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/80">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="flex items-center gap-3">
            <Link
              to={`/admin/matches/${results.matchId}`}
              className="inline-flex items-center gap-1 text-sm font-semibold text-slate-300 hover:text-amber-300"
            >
              <ArrowLeft className="h-4 w-4" /> Match Room
            </Link>
            <span className="text-slate-600">|</span>
            <h1 className="text-base font-bold text-white">
              Results: {results.quizTitle} (#{results.matchCode})
            </h1>
          </div>

          <a
            href={`/api/matches/${results.matchId}/export.csv`}
            download={`match-${results.matchCode}-results.csv`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            <Download className="h-4 w-4" /> Export CSV
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8">
        <AwardsPanel awards={results.awards} />

        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center gap-2">
            <Flame className="h-5 w-5 text-amber-400" />
            <h2 className="text-lg font-bold text-white">Hardest Questions</h2>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {results.hardestQuestions.map((q) => (
              <div
                key={q.questionId}
                className="rounded-xl border border-slate-800 bg-slate-950/70 p-4"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-300">
                    Q{q.orderIndex + 1} ({q.type})
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-bold ${
                      q.accuracyPercent < 40
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {q.accuracyPercent}% correct ({q.correctCount}/{q.totalAnswers})
                  </span>
                </div>
                <p className="mt-2 text-sm font-semibold text-white">{q.prompt}</p>
                <p className="mt-1 text-xs text-slate-400">
                  Avg response: {(q.avgResponseMs / 1000).toFixed(2)}s
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-amber-400" />
            <h2 className="text-lg font-bold text-white">
              Final Team Standings ({results.totalPlayers})
            </h2>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 text-xs text-slate-400 uppercase">
                <tr>
                  <th className="py-2 pr-3">Rank</th>
                  <th className="py-2 pr-3">Team</th>
                  <th className="py-2 pr-3">Members</th>
                  <th className="py-2 pr-3">Roll No</th>
                  <th className="py-2 pr-3">College</th>
                  <th className="py-2 pr-3 text-right">Score</th>
                  <th className="py-2 text-right">Avg Time / Q</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {results.leaderboard.map((row) => {
                  const membersText =
                    row.teamMembers && row.teamMembers.length > 0
                      ? row.teamMembers.join(", ")
                      : row.name;
                  return (
                    <tr key={row.playerId}>
                      <td className="py-2.5 pr-3 font-mono font-bold text-amber-400">
                        #{row.rank}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-white">
                        {row.teamName || row.name}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-300">{membersText}</td>
                      <td className="py-2.5 pr-3 font-mono text-xs text-slate-300">
                        {row.rollNumber}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-400">{row.college || "—"}</td>
                      <td className="py-2.5 pr-3 text-right font-mono font-bold text-emerald-300">
                        {row.totalScore}
                      </td>
                      <td className="py-2.5 text-right font-mono text-xs text-slate-400">
                        {(row.avgResponseMs / 1000).toFixed(2)}s
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
