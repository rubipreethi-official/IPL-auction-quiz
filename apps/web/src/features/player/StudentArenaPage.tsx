import { Suspense, lazy, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { Coins, ShieldCheck, Volume2, VolumeX } from "lucide-react";
import {
  SOCKET_EVENTS,
  type AnswerAckPayload,
  type LeaderboardEntry,
  type MatchAward,
  type MatchFinalPodiumPayload,
  type MatchLeaderboardPayload,
  type MatchPhaseChangedPayload,
  type MatchRevealPayload,
  type MatchStateSyncPayload,
  type MatchStatus,
  type PlayerAnswerValue,
  type PlayerSnapshot,
  type PowerUpResultPayload,
  type PowerUpType,
  type SanitizedQuestion,
  type TeamLeaderboardEntry,
} from "@ipl-quiz/shared";
import { ScoreboardFlipNumber } from "../../animations/ScoreboardFlipNumber.js";
import { AwardsPanel } from "../../components/AwardsPanel.js";
import { LeaderboardPanel } from "../../components/LeaderboardPanel.js";
import { OptionTile } from "../../components/OptionTile.js";
import { useMatchSocket } from "../../hooks/useMatchSocket.js";
import { useSoundEffects } from "../../hooks/useSoundEffects.js";
import { loadStoredPlayerSession } from "./StudentJoinPage.js";

const CricketBallTransition = lazy(() =>
  import("../../animations/CricketAnimations.js").then((m) => ({
    default: m.CricketBallTransition,
  })),
);
const StumpsShatter = lazy(() =>
  import("../../animations/CricketAnimations.js").then((m) => ({ default: m.StumpsShatter })),
);
const SixCelebration = lazy(() =>
  import("../../animations/CricketAnimations.js").then((m) => ({ default: m.SixCelebration })),
);
const GavelSoldBadge = lazy(() =>
  import("../../animations/CricketAnimations.js").then((m) => ({ default: m.GavelSoldBadge })),
);
const TrophyPodium = lazy(() =>
  import("../../animations/CricketAnimations.js").then((m) => ({ default: m.TrophyPodium })),
);

const BID_OPTIONS = [0, 100, 250, 500] as const;

export function StudentArenaPage() {
  const { matchId } = useParams<{ matchId: string }>();

  const auth = useMemo(() => {
    const stored = loadStoredPlayerSession();
    if (!matchId || !stored || stored.matchId !== matchId) return null;
    return {
      role: "player" as const,
      matchId,
      rejoinToken: stored.rejoinToken,
    };
  }, [matchId]);

  const { socket, status: connStatus } = useMatchSocket(auth);
  // Muted by default on student phones
  const sound = useSoundEffects(true);

  const [matchStatus, setMatchStatus] = useState<MatchStatus>("LOBBY");
  const [questionIdx, setQuestionIdx] = useState(0);
  const [totalQuestions, setTotalQuestions] = useState(0);
  const [phaseEndsAtMs, setPhaseEndsAtMs] = useState<number | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowTick, setNowTick] = useState(Date.now());
  const [question, setQuestion] = useState<SanitizedQuestion | null>(null);
  const [player, setPlayer] = useState<PlayerSnapshot | null>(null);
  const [submitted, setSubmitted] = useState<PlayerAnswerValue | null>(null);
  const [pendingSelection, setPendingSelection] = useState<PlayerAnswerValue | null>(null);
  const [confirmTapMode, setConfirmTapMode] = useState(false);
  const [bidAmount, setBidAmount] = useState(0);
  const [eliminatedIndices, setEliminatedIndices] = useState<number[]>([]);
  const [rtmUnlocked, setRtmUnlocked] = useState(false);
  const [rtmNotice, setRtmNotice] = useState<string | null>(null);
  const [priceInput, setPriceInput] = useState("");
  const [reveal, setReveal] = useState<MatchRevealPayload | null>(null);
  const [top10, setTop10] = useState<readonly LeaderboardEntry[]>([]);
  const [teamLeaderboard, setTeamLeaderboard] = useState<readonly TeamLeaderboardEntry[]>([]);
  const [yourRank, setYourRank] = useState<LeaderboardEntry | null>(null);
  const [awards, setAwards] = useState<readonly MatchAward[]>([]);
  const [enableTeamMode, setEnableTeamMode] = useState(true);
  const [enableHammer, setEnableHammer] = useState(true);
  const [enablePurse, setEnablePurse] = useState(true);
  const [enablePowerUps, setEnablePowerUps] = useState(true);
  const [enablePowerplay, setEnablePowerplay] = useState(true);
  const [showBallTransition, setShowBallTransition] = useState(false);
  const [kickedReason, setKickedReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 200);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!socket) return;

    const onSync = (payload: MatchStateSyncPayload) => {
      setMatchStatus(payload.status);
      setQuestionIdx(payload.questionIdx);
      setTotalQuestions(payload.totalQuestions);
      setPhaseEndsAtMs(payload.phaseEndsAtMs);
      setServerOffsetMs(payload.serverTimeMs - Date.now());
      setQuestion(payload.question);
      setEnableTeamMode(payload.settings.enableTeamMode);
      setEnableHammer(payload.settings.enableHammer);
      setEnablePurse(payload.settings.enablePurse);
      setEnablePowerUps(payload.settings.enablePowerUps);
      setEnablePowerplay(payload.settings.enablePowerplay);
      setTop10(payload.leaderboardTop10);
      setTeamLeaderboard(payload.teamLeaderboard);
      setYourRank(payload.yourRank);
      if (payload.yourPlayer) setPlayer(payload.yourPlayer);
    };

    const onPhase = (payload: MatchPhaseChangedPayload) => {
      setMatchStatus(payload.status);
      setQuestionIdx(payload.questionIdx);
      setTotalQuestions(payload.totalQuestions);
      setPhaseEndsAtMs(payload.phaseEndsAtMs);
      setServerOffsetMs(payload.serverTimeMs - Date.now());
      setQuestion(payload.question);
      setError(null);
      if (payload.status === "QUESTION_COUNTDOWN") {
        setSubmitted(null);
        setPendingSelection(null);
        setBidAmount(0);
        setEliminatedIndices([]);
        setRtmUnlocked(false);
        setRtmNotice(null);
        setPriceInput("");
        setReveal(null);
      }
      if (payload.status === "ANSWERING") {
        setShowBallTransition(true);
        sound.playBatHit();
        setTimeout(() => setShowBallTransition(false), 800);
      }
    };

    const onAck = (ack: AnswerAckPayload) => {
      if (ack.questionIdx === questionIdx && ack.accepted) {
        setPlayer((prev) => (prev ? { ...prev, purseRemaining: ack.purseRemaining } : prev));
      }
    };

    const onPowerUpResult = (res: PowerUpResultPayload) => {
      if (res.questionIdx !== questionIdx) return;
      setPlayer((prev) =>
        prev ? { ...prev, powerUpsRemaining: res.remainingPowerUps } : prev,
      );
      if (res.eliminatedIndices && res.eliminatedIndices.length > 0) {
        setEliminatedIndices((prev) => Array.from(new Set([...prev, ...res.eliminatedIndices!])));
      }
      if (res.powerUp === "RIGHT_TO_MATCH") {
        if (res.alreadyCorrectSafe) {
          setRtmUnlocked(false);
          setRtmNotice("Your locked answer is already safe — keeping 100% points!");
        } else if (res.rtmUnlocked) {
          setRtmUnlocked(true);
          setSubmitted(null);
          setPendingSelection(null);
          setRtmNotice("RTM activated! Pick your second attempt (50% points).");
        }
      }
    };

    const onReveal = (payload: MatchRevealPayload) => {
      setReveal(payload);
      setRtmUnlocked(false);
      if (enableHammer) {
        sound.playGavelSold();
      }
      if (payload.playerOutcome) {
        const outcome = payload.playerOutcome;
        if (outcome.isCorrect) {
          sound.playCrowdCheer();
        } else {
          sound.playStumpShatter();
        }
        setPlayer((prev) =>
          prev
            ? {
                ...prev,
                totalScore: outcome.newTotalScore,
                currentStreak: outcome.currentStreak,
                purseRemaining: outcome.purseRemaining,
              }
            : prev,
        );
      }
    };

    const onLeaderboard = (payload: MatchLeaderboardPayload) => {
      setTop10(payload.top10);
      setTeamLeaderboard(payload.teamLeaderboard);
      setYourRank(payload.yourRank);
    };

    const onPodium = (payload: MatchFinalPodiumPayload) => {
      setTop10(payload.podium);
      setTeamLeaderboard(payload.teamLeaderboard);
      setYourRank(payload.yourRank);
      setAwards(payload.awards);
      sound.playCrowdCheer();
    };

    const onKicked = (payload: { reason: string }) => {
      setKickedReason(payload.reason);
    };

    const onErr = (payload: { message: string }) => {
      setError(payload.message);
    };

    socket.on(SOCKET_EVENTS.MATCH_STATE_SYNC, onSync);
    socket.on(SOCKET_EVENTS.MATCH_PHASE_CHANGED, onPhase);
    socket.on(SOCKET_EVENTS.ANSWER_ACK, onAck);
    socket.on(SOCKET_EVENTS.ANSWER_POWERUP_RESULT, onPowerUpResult);
    socket.on(SOCKET_EVENTS.MATCH_REVEAL, onReveal);
    socket.on(SOCKET_EVENTS.MATCH_LEADERBOARD, onLeaderboard);
    socket.on(SOCKET_EVENTS.MATCH_FINAL_PODIUM, onPodium);
    socket.on(SOCKET_EVENTS.PLAYER_KICKED, onKicked);
    socket.on(SOCKET_EVENTS.ERROR, onErr);

    return () => {
      socket.off(SOCKET_EVENTS.MATCH_STATE_SYNC, onSync);
      socket.off(SOCKET_EVENTS.MATCH_PHASE_CHANGED, onPhase);
      socket.off(SOCKET_EVENTS.ANSWER_ACK, onAck);
      socket.off(SOCKET_EVENTS.ANSWER_POWERUP_RESULT, onPowerUpResult);
      socket.off(SOCKET_EVENTS.MATCH_REVEAL, onReveal);
      socket.off(SOCKET_EVENTS.MATCH_LEADERBOARD, onLeaderboard);
      socket.off(SOCKET_EVENTS.MATCH_FINAL_PODIUM, onPodium);
      socket.off(SOCKET_EVENTS.PLAYER_KICKED, onKicked);
      socket.off(SOCKET_EVENTS.ERROR, onErr);
    };
  }, [socket, questionIdx, enableHammer, sound]);

  const remainingSec =
    phaseEndsAtMs !== null
      ? Math.max(0, Math.ceil((phaseEndsAtMs - (nowTick + serverOffsetMs)) / 1000))
      : null;

  const canAnswerNow = matchStatus === "ANSWERING";

  function sendAnswer(val: PlayerAnswerValue) {
    if (!socket || !matchId || submitted || !canAnswerNow) return;
    const isRetry = rtmUnlocked;
    setSubmitted(val);
    setPendingSelection(null);
    setRtmUnlocked(false);
    socket.emit(SOCKET_EVENTS.PLAYER_SUBMIT_ANSWER, {
      matchId,
      questionIdx,
      answer: val,
      bidAmount: isRetry ? 0 : bidAmount,
      isRtmRetry: isRetry,
    });
  }

  function handleOptionClick(val: PlayerAnswerValue) {
    if (submitted || !canAnswerNow) return;
    if (confirmTapMode) {
      setPendingSelection(val);
      return;
    }
    sendAnswer(val);
  }

  function handlePriceSubmit(e: FormEvent) {
    e.preventDefault();
    const num = Number(priceInput);
    if (!Number.isFinite(num) || num < 0) {
      setError("Enter a valid non-negative price.");
      return;
    }
    sendAnswer({ kind: "PRICE", value: num });
  }

  function activatePowerUp(powerUp: PowerUpType) {
    if (!socket || !matchId) return;
    setError(null);
    socket.emit(SOCKET_EVENTS.PLAYER_USE_POWERUP, {
      matchId,
      questionIdx,
      powerUp,
    });
  }

  if (!auth) {
    return (
      <main className="stadium-bg flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <h1 className="text-xl font-bold text-amber-300">Session Not Found</h1>
        <p className="mt-2 text-sm text-slate-400">Join with your 6-digit match code first.</p>
        <Link
          to="/join"
          className="mt-5 rounded-xl bg-amber-500 px-5 py-3 text-sm font-bold text-slate-950"
        >
          Go to Join Screen
        </Link>
      </main>
    );
  }

  if (kickedReason) {
    return (
      <main className="stadium-bg flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <h1 className="text-2xl font-bold text-rose-400">Disconnected</h1>
        <p className="mt-2 max-w-sm text-sm text-slate-300">{kickedReason}</p>
        <Link
          to="/join"
          className="mt-6 rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-200"
        >
          Back to Join
        </Link>
      </main>
    );
  }

  const remainingPowerUps = player?.powerUpsRemaining ?? [];

  return (
    <div className="stadium-bg min-h-screen px-4 py-4 text-slate-100">
      {showBallTransition && (
        <Suspense fallback={null}>
          <CricketBallTransition />
        </Suspense>
      )}

      <header className="mx-auto flex max-w-xl items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/85 px-4 py-3 shadow-lg">
        <div>
          <p className="text-sm font-bold text-white">
            {player?.teamName || player?.name || "Team"}
          </p>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
            <span>Score:</span>
            <ScoreboardFlipNumber
              value={player?.totalScore ?? 0}
              className="font-bold text-emerald-300"
            />
            {enablePurse && (
              <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-300">
                <Coins className="h-3 w-3" /> {player?.purseRemaining ?? 0}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={sound.toggleMute}
            aria-label={sound.muted ? "Unmute sound effects" : "Mute sound effects"}
            className="rounded-xl border border-slate-700 bg-slate-950/70 p-2 text-slate-300 hover:border-amber-400/50"
          >
            {sound.muted ? (
              <VolumeX className="h-4 w-4" />
            ) : (
              <Volume2 className="h-4 w-4 text-amber-300" />
            )}
          </button>

          <div className="text-right">
            {remainingSec !== null && (
              <p className="font-mono text-2xl font-extrabold text-amber-400">{remainingSec}s</p>
            )}
            <p className="text-[10px] text-slate-400">
              {connStatus === "connected" ? "Live" : "Reconnecting..."}
            </p>
          </div>
        </div>
      </header>

      {connStatus !== "connected" && (
        <div className="mx-auto mt-3 max-w-xl rounded-xl border border-amber-400/40 bg-amber-500/10 px-3.5 py-2 text-center text-xs text-amber-200">
          Reconnecting to stadium server — your score and position are safe...
        </div>
      )}

      {error && (
        <div className="mx-auto mt-3 max-w-xl rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-center text-xs text-rose-200">
          {error}
        </div>
      )}

      <main className="mx-auto mt-5 max-w-xl">
        {matchStatus === "LOBBY" && (
          <div className="pitch-stripes rounded-2xl border border-emerald-500/30 bg-slate-900/85 p-8 text-center">
            <p className="text-xs font-bold tracking-wider text-emerald-400 uppercase">
              You&apos;re in the Match!
            </p>
            <h1 className="mt-2 text-2xl font-extrabold text-white">Waiting for Host to Start</h1>
            {player?.teamName && (
              <p className="mt-3 text-sm font-semibold text-amber-300">
                Team: <span className="text-white">{player.teamName}</span>
              </p>
            )}
            {player?.teamMembers && player.teamMembers.length > 0 && (
              <p className="mt-1 text-xs text-slate-300">
                Members: {player.teamMembers.join(", ")}
              </p>
            )}
            <p className="mt-3 text-sm text-slate-400">
              Keep this tab open. Refreshing will automatically reconnect you.
            </p>
          </div>
        )}

        {matchStatus === "QUESTION_COUNTDOWN" && (
          <div className="rounded-2xl border border-amber-400/40 bg-slate-900/90 p-10 text-center">
            <p className="text-sm font-semibold text-amber-300">
              Ball {questionIdx + 1} of {totalQuestions}
            </p>
            <p className="mt-4 font-mono text-6xl font-extrabold text-white">
              {remainingSec ?? 3}
            </p>
            <p className="mt-3 text-xs text-slate-400">Step up to the crease...</p>
          </div>
        )}

        {matchStatus === "PAUSED" && (
          <div className="rounded-2xl border border-amber-500/40 bg-slate-900/80 p-8 text-center">
            <h2 className="text-xl font-bold text-amber-300">Strategic Break — Match Paused</h2>
            <p className="mt-2 text-sm text-slate-400">Waiting for the host to resume...</p>
          </div>
        )}

        {(matchStatus === "ANSWERING" || matchStatus === "LOCKED" || matchStatus === "REVEAL") &&
          question && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/85 p-5">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    Q{questionIdx + 1} / {totalQuestions}
                  </span>
                  {enablePowerplay && question.isPowerplay && (
                    <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 font-bold text-amber-300">
                      POWERPLAY 2X
                    </span>
                  )}
                </div>
                <h2 className="mt-2 text-lg font-bold text-white sm:text-xl">{question.prompt}</h2>
                {question.imageUrl && (
                  <img
                    src={question.imageUrl}
                    alt="Question visual"
                    className="mt-3 max-h-56 w-full rounded-xl object-contain"
                  />
                )}
              </div>

              {/* Confidence Bid + Power-ups bar during ANSWERING */}
              {canAnswerNow && !submitted && !rtmUnlocked && enablePurse && (player?.purseRemaining ?? 0) > 0 && (
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span className="font-semibold text-amber-300">Confidence Bid (optional)</span>
                    <span>Purse: {player?.purseRemaining ?? 0}</span>
                  </div>
                  <div className="mt-2 grid grid-cols-4 gap-2">
                    {BID_OPTIONS.map((amt) => {
                      const disabled = amt > (player?.purseRemaining ?? 0);
                      return (
                        <button
                          key={amt}
                          type="button"
                          disabled={disabled}
                          onClick={() => setBidAmount(amt)}
                          className={`rounded-lg border py-1.5 text-xs font-bold transition ${
                            bidAmount === amt
                              ? "border-amber-400 bg-amber-500/25 text-amber-200"
                              : "border-slate-700 bg-slate-950 text-slate-300 disabled:opacity-30"
                          }`}
                        >
                          {amt === 0 ? "Safe (0)" : `+${amt}`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {enablePowerUps && matchStatus === "ANSWERING" && submitted && !rtmUnlocked && !rtmNotice && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!remainingPowerUps.includes("RIGHT_TO_MATCH")}
                    onClick={() => activatePowerUp("RIGHT_TO_MATCH")}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/20 px-3.5 py-2 text-xs font-bold text-amber-200 disabled:opacity-35"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" /> Use Right to Match (2nd Chance — 50% pts)
                  </button>
                </div>
              )}

              {rtmNotice && (
                <div className="rounded-xl border border-amber-400/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200">
                  {rtmNotice}
                </div>
              )}

              {canAnswerNow && !submitted && question.type !== "GUESS_PRICE" && (
                <label className="flex items-center justify-end gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={confirmTapMode}
                    onChange={(e) => {
                      setConfirmTapMode(e.target.checked);
                      setPendingSelection(null);
                    }}
                  />
                  Confirm tap before locking (slip protection)
                </label>
              )}

              {(question.type === "MCQ" || question.type === "IMAGE") && (
                <div className="grid gap-3">
                  {question.options.map((opt, idx) => {
                    const isEliminated = eliminatedIndices.includes(idx);
                    const isSelected =
                      (submitted?.kind === "OPTION_INDEX" && submitted.index === idx) ||
                      (pendingSelection?.kind === "OPTION_INDEX" && pendingSelection.index === idx);
                    const correctIdx =
                      reveal?.correctAnswer.kind === "OPTION_INDEX"
                        ? reveal.correctAnswer.index
                        : null;
                    return (
                      <OptionTile
                        key={idx}
                        index={idx}
                        label={isEliminated ? `${opt} (Eliminated)` : opt}
                        selected={isSelected}
                        disabled={!canAnswerNow || submitted !== null || isEliminated}
                        isCorrect={matchStatus === "REVEAL" && correctIdx === idx}
                        isWrongSelected={
                          matchStatus === "REVEAL" &&
                          submitted?.kind === "OPTION_INDEX" &&
                          submitted.index === idx &&
                          correctIdx !== idx
                        }
                        onSelect={() => handleOptionClick({ kind: "OPTION_INDEX", index: idx })}
                      />
                    );
                  })}
                </div>
              )}

              {question.type === "TRUE_FALSE" && (
                <div className="grid grid-cols-2 gap-3">
                  {[true, false].map((val, idx) => {
                    const isSelected =
                      (submitted?.kind === "BOOLEAN" && submitted.value === val) ||
                      (pendingSelection?.kind === "BOOLEAN" && pendingSelection.value === val);
                    const correctVal =
                      reveal?.correctAnswer.kind === "BOOLEAN"
                        ? reveal.correctAnswer.value
                        : null;
                    return (
                      <OptionTile
                        key={String(val)}
                        index={idx}
                        label={val ? "True" : "False"}
                        selected={isSelected}
                        disabled={!canAnswerNow || submitted !== null}
                        isCorrect={matchStatus === "REVEAL" && correctVal === val}
                        isWrongSelected={
                          matchStatus === "REVEAL" &&
                          submitted?.kind === "BOOLEAN" &&
                          submitted.value === val &&
                          correctVal !== val
                        }
                        onSelect={() => handleOptionClick({ kind: "BOOLEAN", value: val })}
                      />
                    );
                  })}
                </div>
              )}

              {question.type === "GUESS_PRICE" && (
                <form onSubmit={handlePriceSubmit} className="space-y-3">
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    required
                    disabled={!canAnswerNow || submitted !== null}
                    value={priceInput}
                    onChange={(e) => setPriceInput(e.target.value)}
                    placeholder="Enter your numeric estimate"
                    className="w-full rounded-2xl border border-slate-700 bg-slate-950 px-4 py-4 text-center font-mono text-2xl font-bold text-amber-300"
                  />
                  {canAnswerNow && !submitted && (
                    <button
                      type="submit"
                      className="w-full rounded-2xl bg-amber-500 py-4 text-base font-extrabold text-slate-950"
                    >
                      Submit Answer
                    </button>
                  )}
                </form>
              )}

              {confirmTapMode && pendingSelection && !submitted && canAnswerNow && (
                <button
                  type="button"
                  onClick={() => sendAnswer(pendingSelection)}
                  className="w-full rounded-2xl bg-emerald-500 py-4 text-base font-extrabold text-slate-950 shadow-lg"
                >
                  Confirm & Lock Answer
                </button>
              )}

              {submitted && canAnswerNow && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-center text-sm font-semibold text-emerald-300">
                  Answer locked in! Waiting for reveal...
                </div>
              )}

              {matchStatus === "LOCKED" && !canAnswerNow && (
                <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 text-center text-sm font-semibold text-slate-300">
                  Time&apos;s Up — Revealing Answer!
                </div>
              )}

              {matchStatus === "REVEAL" && reveal && (
                <div
                  className={`rounded-2xl border p-4 ${
                    reveal.playerOutcome?.isCorrect
                      ? "border-emerald-500/50 bg-emerald-500/15"
                      : "border-rose-500/40 bg-rose-500/10"
                  }`}
                >
                  <Suspense fallback={null}>
                    {enableHammer && (
                      <div className="mb-3 flex justify-center">
                        <GavelSoldBadge
                          label={
                            reveal.playerOutcome?.isCorrect
                              ? "BRAVO! RIGHT ANSWER!"
                              : "UMPIRE'S CALL!"
                          }
                        />
                      </div>
                    )}
                    {reveal.playerOutcome?.isCorrect ? (
                      <SixCelebration points={reveal.playerOutcome.pointsEarned} />
                    ) : (
                      reveal.playerOutcome && <StumpsShatter />
                    )}
                  </Suspense>

                  {reveal.playerOutcome ? (
                    <div className="text-center">
                      <p className="text-base font-extrabold text-white">
                        {reveal.playerOutcome.isCorrect
                          ? `Bravo, you hit that right! +${reveal.playerOutcome.pointsEarned} pts`
                          : "Clean Bowled! Better luck on the next ball."}
                      </p>
                      <p className="text-xs text-slate-300">
                        Total: {reveal.playerOutcome.newTotalScore} • Streak:{" "}
                        {reveal.playerOutcome.currentStreak}
                      </p>
                    </div>
                  ) : (
                    <p className="text-center text-sm font-bold text-emerald-300">
                      Answer Revealed!
                    </p>
                  )}
                  {reveal.explanation && (
                    <p className="mt-2 text-center text-sm text-slate-200">{reveal.explanation}</p>
                  )}
                </div>
              )}
            </div>
          )}

        {matchStatus === "LEADERBOARD" && (
          <LeaderboardPanel
            title="Live Standings (Top 10)"
            top10={top10}
            teamLeaderboard={teamLeaderboard}
            yourRank={yourRank}
            enableTeamMode={enableTeamMode}
            mode="live"
            questionNumber={questionIdx + 1}
          />
        )}

        {(matchStatus === "FINAL_PODIUM" || matchStatus === "ENDED") && (
          <div className="space-y-5">
            <div className="rounded-2xl border border-amber-400/40 bg-slate-900/90 p-6 text-center">
              <h2 className="text-2xl font-extrabold text-amber-300">Final Podium!</h2>
              {yourRank && (
                <p className="mt-2 text-base font-bold text-white">
                  You finished #{yourRank.rank} with {yourRank.totalScore} points (Avg{" "}
                  {(yourRank.avgResponseMs / 1000).toFixed(2)}s)!
                </p>
              )}
              <Suspense fallback={null}>
                <TrophyPodium podium={top10} />
              </Suspense>
            </div>
            <AwardsPanel awards={awards} />
            <LeaderboardPanel
              title="Final Top 10"
              top10={top10}
              teamLeaderboard={teamLeaderboard}
              yourRank={yourRank}
              enableTeamMode={enableTeamMode}
              mode="podium"
            />
          </div>
        )}
      </main>
    </div>
  );
}
