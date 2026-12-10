import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  ExternalLink,
  Lock,
  Pause,
  Play,
  SkipForward,
  Square,
  Trash2,
  Unlock,
  UserX,
  X,
} from "lucide-react";
import {
  FICTIONAL_TEAMS,
  SOCKET_EVENTS,
  type AdminAnswerStatsPayload,
  type MatchPhaseChangedPayload,
  type MatchRevealPayload,
  type MatchStateSyncPayload,
  type MatchStatus,
  type MatchTransitionAction,
  type PlayerSnapshot,
  type TakeoverRequestPayload,
} from "@ipl-quiz/shared";
import { ApiClientError, apiRequest } from "../../lib/api.js";
import { useMatchSocket } from "../../hooks/useMatchSocket.js";

export function AdminLiveRoomPage() {
  const { matchId } = useParams<{ matchId: string }>();
  const navigate = useNavigate();

  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [joinUrl, setJoinUrl] = useState<string>("");
  const [matchCode, setMatchCode] = useState<string>("");
  const [quizTitle, setQuizTitle] = useState<string>("");
  const [status, setStatus] = useState<MatchStatus>("LOBBY");
  const [questionIdx, setQuestionIdx] = useState(0);
  const [totalQuestions, setTotalQuestions] = useState(0);
  const [phaseEndsAtMs, setPhaseEndsAtMs] = useState<number | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowTick, setNowTick] = useState(Date.now());
  const [lobbyLocked, setLobbyLocked] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [question, setQuestion] = useState<MatchStateSyncPayload["question"]>(null);
  const [players, setPlayers] = useState<readonly PlayerSnapshot[]>([]);
  const [stats, setStats] = useState<AdminAnswerStatsPayload>({
    questionIdx: 0,
    answeredCount: 0,
    totalPlayers: 0,
    distribution: {},
  });
  const [reveal, setReveal] = useState<MatchRevealPayload | null>(null);
  const [takeovers, setTakeovers] = useState<TakeoverRequestPayload[]>([]);
  const [error, setError] = useState<string | null>(null);

  const auth = useMemo(
    () => (matchId ? ({ role: "admin", matchId } as const) : null),
    [matchId],
  );
  const { socket, status: connStatus } = useMatchSocket(auth);

  useEffect(() => {
    if (!matchId) return;
    apiRequest<{ code: string; joinUrl: string; qrDataUrl: string }>(
      `/api/matches/${matchId}/qr?origin=${encodeURIComponent(window.location.origin)}`,
    )
      .then((res) => {
        setMatchCode(res.code);
        setJoinUrl(res.joinUrl);
        setQrDataUrl(res.qrDataUrl);
      })
      .catch((err) => {
        setError(err instanceof ApiClientError ? err.message : "Could not load match QR.");
      });
  }, [matchId]);

  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 200);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!socket) return;

    const onSync = (payload: MatchStateSyncPayload) => {
      setMatchCode(payload.matchCode);
      if (payload.quizTitle) setQuizTitle(payload.quizTitle);
      setStatus(payload.status);
      setQuestionIdx(payload.questionIdx);
      setTotalQuestions(payload.totalQuestions);
      setPhaseEndsAtMs(payload.phaseEndsAtMs);
      setServerOffsetMs(payload.serverTimeMs - Date.now());
      setLobbyLocked(payload.settings.lobbyLocked);
      setAutoAdvance(payload.settings.autoAdvance ?? true);
      setQuestion(payload.question);
    };

    const onPhase = (payload: MatchPhaseChangedPayload) => {
      setStatus(payload.status);
      setQuestionIdx(payload.questionIdx);
      setTotalQuestions(payload.totalQuestions);
      setPhaseEndsAtMs(payload.phaseEndsAtMs);
      setServerOffsetMs(payload.serverTimeMs - Date.now());
      setQuestion(payload.question);
      if (payload.status === "QUESTION_COUNTDOWN" || payload.status === "ANSWERING") {
        setReveal(null);
        setStats((prev) => ({
          questionIdx: payload.questionIdx,
          answeredCount: 0,
          totalPlayers: prev.totalPlayers,
          distribution: {},
        }));
      }
    };

    const onLobby = (payload: { playerCount: number; players: readonly PlayerSnapshot[] }) => {
      setPlayers(payload.players);
      setStats((prev) => ({ ...prev, totalPlayers: payload.playerCount }));
    };

    const onStats = (payload: AdminAnswerStatsPayload) => {
      setStats(payload);
    };

    const onReveal = (payload: MatchRevealPayload) => {
      setReveal(payload);
    };

    const onTakeover = (payload: TakeoverRequestPayload) => {
      setTakeovers((prev) => [...prev.filter((t) => t.requestId !== payload.requestId), payload]);
    };

    const onErr = (payload: { message: string }) => {
      setError(payload.message);
    };

    socket.on(SOCKET_EVENTS.MATCH_STATE_SYNC, onSync);
    socket.on(SOCKET_EVENTS.MATCH_PHASE_CHANGED, onPhase);
    socket.on(SOCKET_EVENTS.LOBBY_PLAYER_JOINED, onLobby);
    socket.on(SOCKET_EVENTS.ADMIN_ANSWER_STATS, onStats);
    socket.on(SOCKET_EVENTS.MATCH_REVEAL, onReveal);
    socket.on(SOCKET_EVENTS.ADMIN_TAKEOVER_REQUEST, onTakeover);
    socket.on(SOCKET_EVENTS.ERROR, onErr);

    return () => {
      socket.off(SOCKET_EVENTS.MATCH_STATE_SYNC, onSync);
      socket.off(SOCKET_EVENTS.MATCH_PHASE_CHANGED, onPhase);
      socket.off(SOCKET_EVENTS.LOBBY_PLAYER_JOINED, onLobby);
      socket.off(SOCKET_EVENTS.ADMIN_ANSWER_STATS, onStats);
      socket.off(SOCKET_EVENTS.MATCH_REVEAL, onReveal);
      socket.off(SOCKET_EVENTS.ADMIN_TAKEOVER_REQUEST, onTakeover);
      socket.off(SOCKET_EVENTS.ERROR, onErr);
    };
  }, [socket]);

  function sendTransition(action: MatchTransitionAction) {
    if (!socket || !matchId) return;
    setError(null);
    socket.emit(SOCKET_EVENTS.ADMIN_MATCH_TRANSITION, { matchId, action });
  }

  function toggleLobbyLock() {
    if (!socket || !matchId) return;
    socket.emit(SOCKET_EVENTS.ADMIN_LOBBY_LOCK, { matchId, locked: !lobbyLocked });
  }

  function kickPlayer(playerId: string, name: string) {
    if (!socket || !matchId || !window.confirm(`Kick ${name} from the match?`)) return;
    socket.emit(SOCKET_EVENTS.ADMIN_KICK_PLAYER, { matchId, playerId });
  }

  function handleTakeover(requestId: string, approve: boolean) {
    if (!socket || !matchId) return;
    socket.emit(SOCKET_EVENTS.ADMIN_APPROVE_TAKEOVER, { matchId, requestId, approve });
    setTakeovers((prev) => prev.filter((t) => t.requestId !== requestId));
  }

  async function handleDeleteMatch() {
    if (!matchId || !window.confirm("Delete this match and all student data permanently?")) return;
    try {
      await apiRequest(`/api/matches/${matchId}`, { method: "DELETE" });
      navigate("/admin");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not delete match.");
    }
  }

  const remainingSec =
    phaseEndsAtMs !== null
      ? Math.max(0, Math.ceil((phaseEndsAtMs - (nowTick + serverOffsetMs)) / 1000))
      : null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/80">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <Link
              to="/admin"
              className="inline-flex items-center gap-1 text-sm font-semibold text-slate-300 hover:text-amber-300"
            >
              <ArrowLeft className="h-4 w-4" />
              Dashboard
            </Link>
            <span className="text-slate-600">|</span>
            <h1 className="text-sm font-bold text-white sm:text-base">
              {quizTitle || "Live Match Room"}
            </h1>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span
              className={`rounded-full px-2.5 py-1 font-semibold ${
                connStatus === "connected"
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-amber-500/15 text-amber-300"
              }`}
            >
              Socket: {connStatus}
            </span>
            <span
              className={`rounded-full px-2.5 py-1 font-semibold ${
                autoAdvance
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-slate-800 text-slate-300"
              }`}
            >
              {autoAdvance ? "Auto-Advance: ON" : "Auto-Advance: Manual"}
            </span>
            {matchCode && (
              <Link
                to={`/projector/${matchCode}`}
                target="_blank"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 font-semibold text-amber-300 hover:border-amber-400"
              >
                Projector <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            )}
            {matchId && (
              <Link
                to={`/admin/matches/${matchId}/results`}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 font-semibold text-emerald-300 hover:bg-emerald-500/25"
              >
                Results &amp; CSV
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        {takeovers.map((req) => (
          <div
            key={req.requestId}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/50 bg-amber-500/10 p-4"
          >
            <div className="text-sm">
              <p className="font-bold text-amber-300">Second-Device Takeover Request</p>
              <p className="text-slate-200">
                Roll <strong>{req.rollNumber}</strong>
                {req.college ? ` (${req.college})` : ""} — currently active as{" "}
                <strong>{req.existingName}</strong>. Allow new device?
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleTakeover(req.requestId, true)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950"
              >
                <Check className="h-3.5 w-3.5" /> Approve
              </button>
              <button
                type="button"
                onClick={() => handleTakeover(req.requestId, false)}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/50 px-3 py-1.5 text-xs font-semibold text-rose-200"
              >
                <X className="h-3.5 w-3.5" /> Reject
              </button>
            </div>
          </div>
        ))}

        <div className="grid gap-6 lg:grid-cols-3">
          {/* Left: Join Code & QR */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 text-center">
            <p className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
              6-Digit Match Code
            </p>
            <p className="mt-1 font-mono text-4xl font-extrabold tracking-widest text-amber-400">
              {matchCode || "------"}
            </p>
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt={`Join QR for ${matchCode}`}
                className="mx-auto mt-4 h-44 w-44 rounded-xl bg-white p-2"
              />
            )}
            {joinUrl && <p className="mt-2 break-all text-xs text-slate-400">{joinUrl}</p>}

            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={toggleLobbyLock}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                  lobbyLocked
                    ? "border-amber-400/60 bg-amber-500/15 text-amber-300"
                    : "border-slate-700 text-slate-200 hover:border-slate-500"
                }`}
              >
                {lobbyLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                {lobbyLocked ? "Lobby Locked" : "Lock Lobby"}
              </button>

              <button
                type="button"
                onClick={handleDeleteMatch}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 px-3.5 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Match
              </button>
            </div>
          </section>

          {/* Center + Right: Live State Machine Controls & Question */}
          <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <span className="rounded-lg bg-blue-500/20 px-2.5 py-1 text-xs font-bold text-blue-300">
                  STATE: {status}
                </span>
                <span className="ml-2 text-xs text-slate-400">
                  Question {totalQuestions > 0 ? questionIdx + 1 : 0} / {totalQuestions}
                </span>
              </div>
              {remainingSec !== null && (
                <span className="font-mono text-2xl font-extrabold text-amber-400">
                  {remainingSec}s
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {status === "LOBBY" && (
                <button
                  type="button"
                  onClick={() => sendTransition("START")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <Play className="h-4 w-4" /> Start Match
                </button>
              )}

              {(status === "QUESTION_COUNTDOWN" ||
                status === "ANSWERING" ||
                status === "LOCKED" ||
                status === "REVEAL" ||
                status === "LEADERBOARD") && (
                <button
                  type="button"
                  onClick={() => sendTransition("PAUSE")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/15 px-4 py-2 text-xs font-bold text-amber-200"
                >
                  <Pause className="h-4 w-4" /> Pause
                </button>
              )}

              {status === "PAUSED" && (
                <button
                  type="button"
                  onClick={() => sendTransition("RESUME")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950"
                >
                  <Play className="h-4 w-4" /> Resume
                </button>
              )}

              {(status === "QUESTION_COUNTDOWN" || status === "ANSWERING") && (
                <button
                  type="button"
                  onClick={() => sendTransition("SKIP")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700"
                >
                  <SkipForward className="h-4 w-4" />{" "}
                  {status === "QUESTION_COUNTDOWN" ? "Open Answering Now" : "Lock Answers Now"}
                </button>
              )}

              {(status === "ANSWERING" || status === "LOCKED") && (
                <button
                  type="button"
                  onClick={() => sendTransition("REVEAL")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
                >
                  Reveal Answer
                </button>
              )}

              {(status === "REVEAL" || status === "LEADERBOARD") && (
                <button
                  type="button"
                  onClick={() => sendTransition("NEXT")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
                >
                  {status === "REVEAL"
                    ? "Show Leaderboard"
                    : questionIdx + 1 >= totalQuestions
                      ? "Final Podium"
                      : "Next Question"}
                </button>
              )}

              {status !== "ENDED" && (
                <button
                  type="button"
                  onClick={() => sendTransition("END")}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 px-3.5 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/10"
                >
                  <Square className="h-3.5 w-3.5" /> End Match
                </button>
              )}
            </div>

            {question && (
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                <p className="text-xs font-semibold text-amber-300">{question.type}</p>
                <p className="mt-1 text-base font-bold text-white">{question.prompt}</p>
                <div className="mt-3 flex items-center justify-between text-xs text-slate-300">
                  <span>
                    Answered: <strong>{stats.answeredCount}</strong> / {players.length}
                  </span>
                </div>
                {Object.keys(stats.distribution).length > 0 && (
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {Object.entries(stats.distribution).map(([bucket, count]) => (
                      <div
                        key={bucket}
                        className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs"
                      >
                        <span className="font-bold text-amber-300">{bucket}:</span>{" "}
                        <span className="text-white">{count}</span>
                      </div>
                    ))}
                  </div>
                )}
                {reveal && (
                  <div className="mt-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                    <strong>Correct:</strong> {JSON.stringify(reveal.correctAnswer)}
                    {reveal.explanation && <p className="mt-1">{reveal.explanation}</p>}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Player Roster */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">Joined Teams ({players.length})</h2>
          </div>
          {players.length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">
              Waiting for students to scan the QR code or enter <strong>{matchCode}</strong>.
            </p>
          ) : (
            <div className="mt-3 grid gap-2 sm:grid-cols-2 md:grid-cols-3">
              {players.map((p) => {
                const team = FICTIONAL_TEAMS.find((t) => t.id === p.teamId);
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-bold text-white">
                        {p.teamName || p.name || team?.shortCode || p.teamId}
                      </p>
                      <p className="text-slate-400">
                        {p.teamMembers && p.teamMembers.length > 0
                          ? `Members: ${p.teamMembers.join(", ")}`
                          : p.name}{" "}
                        • {p.rollNumber}
                        {p.college ? ` • ${p.college}` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => kickPlayer(p.id, p.name)}
                      aria-label={`Kick ${p.name}`}
                      className="rounded-lg p-1.5 text-rose-300 hover:bg-rose-500/15"
                    >
                      <UserX className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
