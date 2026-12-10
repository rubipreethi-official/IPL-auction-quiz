import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Volume2, VolumeX } from "lucide-react";
import {
  SOCKET_EVENTS,
  type AdminAnswerStatsPayload,
  type LeaderboardEntry,
  type MatchAward,
  type MatchFinalPodiumPayload,
  type MatchLeaderboardPayload,
  type MatchPhaseChangedPayload,
  type MatchRevealPayload,
  type MatchStateSyncPayload,
  type MatchStatus,
  type SanitizedQuestion,
  type TeamLeaderboardEntry,
} from "@ipl-quiz/shared";
import { AwardsPanel } from "../../components/AwardsPanel.js";
import { LeaderboardPanel } from "../../components/LeaderboardPanel.js";
import { useMatchSocket } from "../../hooks/useMatchSocket.js";
import { useSoundEffects } from "../../hooks/useSoundEffects.js";
import { apiRequest } from "../../lib/api.js";

const CricketBallTransition = lazy(() =>
  import("../../animations/CricketAnimations.js").then((m) => ({
    default: m.CricketBallTransition,
  })),
);
const GavelSoldBadge = lazy(() =>
  import("../../animations/CricketAnimations.js").then((m) => ({ default: m.GavelSoldBadge })),
);
const TrophyPodium = lazy(() =>
  import("../../animations/CricketAnimations.js").then((m) => ({ default: m.TrophyPodium })),
);

const OPTION_BADGES = [
  { letter: "A", shape: "▲", color: "border-rose-500/60 bg-rose-500/15" },
  { letter: "B", shape: "◆", color: "border-sky-500/60 bg-sky-500/15" },
  { letter: "C", shape: "●", color: "border-amber-500/60 bg-amber-500/15" },
  { letter: "D", shape: "■", color: "border-emerald-500/60 bg-emerald-500/15" },
] as const;

export function ProjectorPage() {
  const { code } = useParams<{ code: string }>();

  const auth = useMemo(
    () => (code && /^\d{6}$/.test(code) ? ({ role: "projector", matchCode: code } as const) : null),
    [code],
  );
  const { socket, status: connStatus } = useMatchSocket(auth);
  const sound = useSoundEffects(true);

  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [matchStatus, setMatchStatus] = useState<MatchStatus>("LOBBY");
  const [quizTitle, setQuizTitle] = useState("IPL Auction Quiz");
  const [playerCount, setPlayerCount] = useState(0);
  const [questionIdx, setQuestionIdx] = useState(0);
  const [totalQuestions, setTotalQuestions] = useState(0);
  const [phaseEndsAtMs, setPhaseEndsAtMs] = useState<number | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowTick, setNowTick] = useState(Date.now());
  const [question, setQuestion] = useState<SanitizedQuestion | null>(null);
  const [stats, setStats] = useState<AdminAnswerStatsPayload | null>(null);
  const [reveal, setReveal] = useState<MatchRevealPayload | null>(null);
  const [top10, setTop10] = useState<readonly LeaderboardEntry[]>([]);
  const [teamLeaderboard, setTeamLeaderboard] = useState<readonly TeamLeaderboardEntry[]>([]);
  const [awards, setAwards] = useState<readonly MatchAward[]>([]);
  const [enableTeamMode, setEnableTeamMode] = useState(true);
  const [enableHammer, setEnableHammer] = useState(true);
  const [showBallTransition, setShowBallTransition] = useState(false);

  useEffect(() => {
    if (!code || !/^\d{6}$/.test(code)) return;
    apiRequest<{ qrDataUrl: string }>(
      `/api/matches/code/${code}/qr?origin=${encodeURIComponent(window.location.origin)}`,
    )
      .then((res) => setQrDataUrl(res.qrDataUrl))
      .catch(() => {});
  }, [code]);

  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 200);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!socket) return;

    const onSync = (payload: MatchStateSyncPayload) => {
      setMatchStatus(payload.status);
      if (payload.quizTitle) setQuizTitle(payload.quizTitle);
      if (payload.playerCount !== undefined) setPlayerCount(payload.playerCount);
      setQuestionIdx(payload.questionIdx);
      setTotalQuestions(payload.totalQuestions);
      setPhaseEndsAtMs(payload.phaseEndsAtMs);
      setServerOffsetMs(payload.serverTimeMs - Date.now());
      setQuestion(payload.question);
      setTop10(payload.leaderboardTop10);
      setTeamLeaderboard(payload.teamLeaderboard);
      setEnableTeamMode(payload.settings.enableTeamMode);
      setEnableHammer(payload.settings.enableHammer);
    };

    const onPhase = (payload: MatchPhaseChangedPayload) => {
      setMatchStatus(payload.status);
      setQuestionIdx(payload.questionIdx);
      setTotalQuestions(payload.totalQuestions);
      setPhaseEndsAtMs(payload.phaseEndsAtMs);
      setServerOffsetMs(payload.serverTimeMs - Date.now());
      setQuestion(payload.question);
      if (payload.status === "QUESTION_COUNTDOWN") {
        setReveal(null);
      }
      if (payload.status === "ANSWERING") {
        setShowBallTransition(true);
        sound.playBatHit();
        setTimeout(() => setShowBallTransition(false), 800);
      }
    };

    const onLobby = (payload: { playerCount: number }) => setPlayerCount(payload.playerCount);
    const onStats = (payload: AdminAnswerStatsPayload) => {
      setStats(payload);
      setPlayerCount(payload.totalPlayers);
    };
    const onReveal = (payload: MatchRevealPayload) => {
      setReveal(payload);
      if (enableHammer) sound.playGavelSold();
    };
    const onLeaderboard = (payload: MatchLeaderboardPayload) => {
      setTop10(payload.top10);
      setTeamLeaderboard(payload.teamLeaderboard);
    };
    const onPodium = (payload: MatchFinalPodiumPayload) => {
      setTop10(payload.podium);
      setTeamLeaderboard(payload.teamLeaderboard);
      setAwards(payload.awards);
      sound.playCrowdCheer();
    };

    socket.on(SOCKET_EVENTS.MATCH_STATE_SYNC, onSync);
    socket.on(SOCKET_EVENTS.MATCH_PHASE_CHANGED, onPhase);
    socket.on(SOCKET_EVENTS.LOBBY_PLAYER_JOINED, onLobby);
    socket.on(SOCKET_EVENTS.ADMIN_ANSWER_STATS, onStats);
    socket.on(SOCKET_EVENTS.MATCH_REVEAL, onReveal);
    socket.on(SOCKET_EVENTS.MATCH_LEADERBOARD, onLeaderboard);
    socket.on(SOCKET_EVENTS.MATCH_FINAL_PODIUM, onPodium);

    return () => {
      socket.off(SOCKET_EVENTS.MATCH_STATE_SYNC, onSync);
      socket.off(SOCKET_EVENTS.MATCH_PHASE_CHANGED, onPhase);
      socket.off(SOCKET_EVENTS.LOBBY_PLAYER_JOINED, onLobby);
      socket.off(SOCKET_EVENTS.ADMIN_ANSWER_STATS, onStats);
      socket.off(SOCKET_EVENTS.MATCH_REVEAL, onReveal);
      socket.off(SOCKET_EVENTS.MATCH_LEADERBOARD, onLeaderboard);
      socket.off(SOCKET_EVENTS.MATCH_FINAL_PODIUM, onPodium);
    };
  }, [socket, enableHammer, sound]);

  const remainingSec =
    phaseEndsAtMs !== null
      ? Math.max(0, Math.ceil((phaseEndsAtMs - (nowTick + serverOffsetMs)) / 1000))
      : null;

  const distributionEntries = Object.entries(reveal?.distribution ?? stats?.distribution ?? {});
  const maxDistCount = Math.max(1, ...distributionEntries.map(([, c]) => c));

  return (
    <main className="stadium-bg min-h-screen p-6 text-slate-100 sm:p-8">
      {showBallTransition && (
        <Suspense fallback={null}>
          <CricketBallTransition />
        </Suspense>
      )}

      <div className="mx-auto max-w-6xl">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
          <div>
            <p className="text-xs font-bold tracking-widest text-amber-400 uppercase">
              Stadium Big Screen ({connStatus})
            </p>
            <h1 className="text-2xl font-extrabold text-white sm:text-3xl">{quizTitle}</h1>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={sound.toggleMute}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/80 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-amber-400"
            >
              {sound.muted ? (
                <>
                  <VolumeX className="h-4 w-4" /> Audio Off
                </>
              ) : (
                <>
                  <Volume2 className="h-4 w-4 text-amber-300" /> Audio On
                </>
              )}
            </button>

            <div className="text-right">
              <p className="text-xs text-slate-400">JOIN CODE</p>
              <p className="font-mono text-3xl font-black tracking-widest text-amber-400">
                {code ?? "------"}
              </p>
            </div>
          </div>
        </header>

        {matchStatus === "LOBBY" && (
          <div className="pitch-stripes mt-10 grid items-center gap-8 rounded-3xl border border-emerald-500/30 bg-slate-900/80 p-8 md:grid-cols-2">
            <div className="text-center md:text-left">
              <p className="text-sm font-bold tracking-widest text-emerald-400 uppercase">
                Scan QR or Visit /join
              </p>
              <p className="mt-2 font-mono text-7xl font-black tracking-widest text-amber-400">
                {code}
              </p>
              <p className="mt-4 text-lg text-slate-300">
                Enter your unique team name and team member names (1–4) on one device to join.
              </p>
              <p className="mt-6 inline-block rounded-2xl border border-emerald-500/40 bg-emerald-500/15 px-5 py-2.5 text-2xl font-extrabold text-emerald-300">
                {playerCount} Team(s) Ready
              </p>
            </div>
            <div className="flex justify-center">
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt={`Join QR ${code}`}
                  className="h-64 w-64 rounded-2xl bg-white p-3 shadow-2xl"
                />
              )}
            </div>
          </div>
        )}

        {matchStatus === "QUESTION_COUNTDOWN" && (
          <div className="mt-20 text-center">
            <p className="text-2xl font-bold text-amber-300">
              Ball {questionIdx + 1} of {totalQuestions}
            </p>
            <p className="mt-6 font-mono text-9xl font-black text-white">{remainingSec ?? 3}</p>
          </div>
        )}

        {(matchStatus === "ANSWERING" || matchStatus === "LOCKED" || matchStatus === "REVEAL") &&
          question && (
            <div className="mt-6 space-y-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="rounded-xl bg-blue-500/20 px-4 py-1.5 text-sm font-bold text-blue-300">
                    Question {questionIdx + 1} / {totalQuestions}
                  </span>
                  {question.isPowerplay && (
                    <span className="rounded-xl bg-amber-500/25 px-3 py-1.5 text-xs font-black tracking-wider text-amber-300 uppercase">
                      POWERPLAY 2X
                    </span>
                  )}
                </div>
                {remainingSec !== null && (
                  <span className="font-mono text-5xl font-black text-amber-400">
                    {remainingSec}s
                  </span>
                )}
              </div>

              <div className="rounded-3xl border border-slate-800 bg-slate-900/90 p-8 shadow-2xl">
                <h2 className="text-3xl font-extrabold text-white">{question.prompt}</h2>
                {question.imageUrl && (
                  <img
                    src={question.imageUrl}
                    alt="Question diagram"
                    className="mx-auto mt-5 max-h-72 rounded-2xl object-contain"
                  />
                )}
                {question.options.length > 0 && (
                  <div className="mt-6 grid grid-cols-2 gap-4">
                    {question.options.map((opt, idx) => {
                      const badge = OPTION_BADGES[idx % OPTION_BADGES.length]!;
                      const isCorrect =
                        matchStatus === "REVEAL" &&
                        ((reveal?.correctAnswer.kind === "OPTION_INDEX" &&
                          reveal.correctAnswer.index === idx) ||
                          (reveal?.correctAnswer.kind === "BOOLEAN" &&
                            ((idx === 0 && reveal.correctAnswer.value) ||
                              (idx === 1 && !reveal.correctAnswer.value))));
                      return (
                        <div
                          key={idx}
                          className={`rounded-2xl border-2 p-5 text-xl font-bold text-white transition ${
                            isCorrect
                              ? "border-emerald-400 bg-emerald-500/30 ring-2 ring-emerald-400"
                              : badge.color
                          }`}
                        >
                          <span className="mr-3 text-amber-300">
                            {badge.shape} {badge.letter}.
                          </span>
                          {opt}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {matchStatus === "REVEAL" && reveal && (
                <div className="rounded-2xl border border-emerald-500/40 bg-slate-900/90 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {enableHammer && (
                        <Suspense fallback={null}>
                          <GavelSoldBadge label="CORRECT ANSWER!" />
                        </Suspense>
                      )}
                      <p className="text-base font-bold text-emerald-300">
                        {reveal.explanation || "Answer Revealed!"}
                      </p>
                    </div>
                  </div>

                  {distributionEntries.length > 0 && (
                    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {distributionEntries.map(([bucket, count]) => (
                        <div
                          key={bucket}
                          className="rounded-xl border border-slate-800 bg-slate-950 p-3"
                        >
                          <div className="flex justify-between text-xs font-bold">
                            <span className="text-amber-300">{bucket}</span>
                            <span className="text-white">{count}</span>
                          </div>
                          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
                            <div
                              className="h-full bg-emerald-400"
                              style={{ width: `${Math.round((count / maxDistCount) * 100)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="text-lg text-slate-300">
                Answers Locked: <strong>{stats?.answeredCount ?? 0}</strong> / {playerCount}
              </div>
            </div>
          )}

        {matchStatus === "LEADERBOARD" && (
          <div className="mt-8">
            <LeaderboardPanel
              title="Top 10 Leaderboard"
              top10={top10}
              teamLeaderboard={teamLeaderboard}
              enableTeamMode={enableTeamMode}
              mode="live"
              questionNumber={questionIdx + 1}
            />
          </div>
        )}

        {(matchStatus === "FINAL_PODIUM" || matchStatus === "ENDED") && (
          <div className="mt-8 space-y-6">
            <Suspense fallback={null}>
              <TrophyPodium podium={top10} />
            </Suspense>
            <AwardsPanel awards={awards} />
            <LeaderboardPanel
              title="Final Top 10"
              top10={top10}
              teamLeaderboard={teamLeaderboard}
              enableTeamMode={enableTeamMode}
              mode="podium"
            />
          </div>
        )}
      </div>
    </main>
  );
}
