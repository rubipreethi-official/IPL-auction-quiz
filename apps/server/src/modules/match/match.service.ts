import crypto from "node:crypto";
import QRCode from "qrcode";
import {
  FICTIONAL_TEAMS,
  SCORING_CONSTANTS,
  matchSettingsSchema,
  type AdminAnswerStatsPayload,
  type CreateMatchInput,
  type LeaderboardEntry,
  type MatchFinalPodiumPayload,
  type MatchLeaderboardPayload,
  type MatchPhaseChangedPayload,
  type MatchResultsDto,
  type MatchRevealPayload,
  type MatchSettings,
  type MatchStateSyncPayload,
  type MatchTransitionAction,
  type PowerUpResultPayload,
  type PublicMatchInfoDto,
  type QuestionAnalyticsDto,
  type QuestionDto,
  type SanitizedQuestion,
  type SubmitAnswerInput,
  type TeamLeaderboardEntry,
  type UsePowerUpInput,
} from "@ipl-quiz/shared";
import { AppError } from "../../infra/errors/app-error.js";
import type { AppLogger } from "../../infra/logger/index.js";
import type {
  AnswerPersistenceQueue,
  PersistAnswerRecord,
} from "../../infra/queue/answer-stream.js";
import type { LeaderboardRedisStore } from "../leaderboard/leaderboard.redis.js";
import type { PlayerRepo } from "../player/player.repo.js";
import { buildRollKey } from "../player/player.service.js";
import type { QuizRepo } from "../quiz/quiz.repo.js";
import { computeMatchAwards } from "../scoring/awards.service.js";
import {
  calculateQuestionScore,
  evaluateAnswerCorrectness,
} from "../scoring/scoring.service.js";
import { transitionMatchState } from "./match-state-machine.js";
import {
  defaultRemainingPowerUps,
  type AwardAnswerSummary,
  type MatchRedisStore,
  type RedisPlayerRecord,
  type RedisQuizCache,
  type StoredRevealOutcome,
} from "./match.redis.js";
import type { MatchRepo } from "./match.repo.js";

export interface MatchBroadcaster {
  emitPhaseChanged(matchId: string, payload: MatchPhaseChangedPayload): void;
  emitReveal(
    matchId: string,
    payload: MatchRevealPayload,
    playerOutcomes?: Map<string, StoredRevealOutcome>,
  ): void;
  emitLeaderboard(
    matchId: string,
    payload: MatchLeaderboardPayload,
    perPlayerRanks?: Map<string, LeaderboardEntry>,
  ): void;
  emitFinalPodium(
    matchId: string,
    payload: MatchFinalPodiumPayload,
    perPlayerRanks?: Map<string, LeaderboardEntry>,
  ): void;
  emitAdminAnswerStats(matchId: string, payload: AdminAnswerStatsPayload): void;
  emitStateSyncToMatch(
    matchId: string,
    payload: Omit<MatchStateSyncPayload, "yourPlayer" | "yourRank">,
  ): void;
}

export function sanitizeQuestion(q: QuestionDto): SanitizedQuestion {
  return {
    id: q.id,
    orderIndex: q.orderIndex,
    type: q.type,
    prompt: q.prompt,
    imageUrl: q.imageUrl,
    options: q.options,
    durationSec: q.durationSec,
    basePoints: q.basePoints,
    isPowerplay: q.isPowerplay,
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export interface MatchServiceDeps {
  matchRepo: MatchRepo;
  quizRepo: QuizRepo;
  playerRepo: PlayerRepo;
  matchRedis: MatchRedisStore;
  leaderboardRedis: LeaderboardRedisStore;
  answerQueue: AnswerPersistenceQueue;
  broadcaster: MatchBroadcaster;
  logger: AppLogger;
}

export function createMatchService(deps: MatchServiceDeps) {
  const {
    matchRepo,
    quizRepo,
    playerRepo,
    matchRedis,
    leaderboardRedis,
    answerQueue,
    broadcaster,
    logger,
  } = deps;

  const activeTimers = new Map<string, NodeJS.Timeout>();
  const statsThrottleTimers = new Map<string, NodeJS.Timeout>();

  function clearPhaseTimer(matchId: string) {
    const existing = activeTimers.get(matchId);
    if (existing) {
      clearTimeout(existing);
      activeTimers.delete(matchId);
    }
  }

  function schedulePhaseAutoAdvance(
    matchId: string,
    phaseEndsAtMs: number | null,
    expectedVersion: number,
  ) {
    clearPhaseTimer(matchId);
    if (phaseEndsAtMs === null) return;

    const delayMs = Math.max(50, phaseEndsAtMs - Date.now());
    const timer = setTimeout(() => {
      activeTimers.delete(matchId);
      void handlePhaseTimeout(matchId, expectedVersion);
    }, delayMs);
    activeTimers.set(matchId, timer);
  }

  async function handlePhaseTimeout(matchId: string, expectedVersion: number) {
    try {
      const live = await matchRedis.getLiveState(matchId);
      if (!live || live.phaseVersion !== expectedVersion) {
        return;
      }
      if (live.status === "QUESTION_COUNTDOWN" || live.status === "ANSWERING") {
        await transitionMatch(matchId, "SKIP");
      } else if (live.settings.autoAdvance && live.status === "LOCKED") {
        await transitionMatch(matchId, "REVEAL");
      } else if (
        live.settings.autoAdvance &&
        (live.status === "REVEAL" || live.status === "LEADERBOARD")
      ) {
        await transitionMatch(matchId, "NEXT");
      }
    } catch (err) {
      logger.warn({ err, matchId }, "Auto-advance timer skipped");
    }
  }

  function scheduleThrottledStats(matchId: string, questionIdx: number) {
    const throttleKey = `${matchId}:${questionIdx}`;
    if (statsThrottleTimers.has(throttleKey)) return;

    const timer = setTimeout(() => {
      statsThrottleTimers.delete(throttleKey);
      void (async () => {
        const stats = await matchRedis.getAnswerStats(matchId, questionIdx);
        broadcaster.emitAdminAnswerStats(matchId, {
          questionIdx,
          answeredCount: stats.answeredCount,
          totalPlayers: stats.totalPlayers,
          distribution: stats.distribution,
        });
      })().catch((err) => logger.warn({ err, matchId }, "Failed emitting answer stats"));
    }, 450);

    statsThrottleTimers.set(throttleKey, timer);
  }

  async function ensureHydrated(matchId: string): Promise<{
    quiz: RedisQuizCache;
    live: NonNullable<Awaited<ReturnType<MatchRedisStore["getLiveState"]>>>;
  }> {
    const [cachedQuiz, liveState] = await Promise.all([
      matchRedis.getQuizCache(matchId),
      matchRedis.getLiveState(matchId),
    ]);
    if (cachedQuiz && liveState) {
      return { quiz: cachedQuiz, live: liveState };
    }

    const dbMatch = await matchRepo.findMatchById(matchId);
    if (!dbMatch) {
      throw new AppError("NOT_FOUND", "Match not found.", 404);
    }

    const quizCache: RedisQuizCache = {
      quizId: dbMatch.quizId,
      quizTitle: dbMatch.quizTitle,
      matchCode: dbMatch.code,
      questions: dbMatch.questions,
    };

    const snapshot = {
      status: dbMatch.status,
      prevStatus: null,
      questionIdx: dbMatch.currentQuestionIdx,
      phaseEndsAtMs: null,
      pausedRemainingMs: null,
    };

    await matchRedis.saveMatchSnapshot(matchId, quizCache, snapshot, dbMatch.settings);

    // Hydrate teams, players, and leaderboard sorted sets cleanly after a cold restart
    const [dbTeams, dbPlayers] = await Promise.all([
      playerRepo.listTeamsByMatch(matchId),
      playerRepo.listByMatch(matchId),
    ]);
    for (const t of dbTeams) {
      await matchRedis.saveTeam(matchId, t);
    }

    const redisPlayers: RedisPlayerRecord[] = [];
    for (const p of dbPlayers) {
      const remaining = defaultRemainingPowerUps(dbMatch.settings).filter(
        (pu) => !p.powerUpsUsed.includes(pu),
      );
      const record: RedisPlayerRecord = {
        id: p.id,
        name: p.name,
        rollNumber: p.rollNumber,
        college: p.college,
        teamId: p.teamId,
        teamDbId: p.teamDbId,
        teamName: p.teamName,
        teamMembers: p.teamMembers,
        teamJoinCode: p.teamJoinCode,
        avatarId: p.avatarId,
        purseRemaining: p.purseRemaining,
        powerUpsRemaining: remaining,
        totalScore: p.totalScore,
        currentStreak: p.currentStreak,
        sessionVersion: p.sessionVersion,
        kicked: p.kicked,
        totalResponseMs: p.totalResponseMs,
        lastQuestionTimeMs: null,
        questionsElapsed: dbMatch.currentQuestionIdx,
        bestStreak: p.bestStreak,
      };
      redisPlayers.push(record);
      await Promise.all([
        matchRedis.upsertPlayer(matchId, record),
        matchRedis.setRollKey(matchId, buildRollKey(p.rollNumber, p.college), p.id),
      ]);
    }
    await leaderboardRedis.syncAllScores(matchId, redisPlayers);

    const reloaded = await matchRedis.getLiveState(matchId);
    if (!reloaded) {
      throw new AppError("INTERNAL_ERROR", "Unable to hydrate match state.", 500);
    }
    return { quiz: quizCache, live: reloaded };
  }

  async function generateUniqueSixDigitCode(): Promise<string> {
    for (let attempt = 0; attempt < 15; attempt++) {
      const code = String(crypto.randomInt(100_000, 1_000_000));
      const exists = await matchRepo.findActiveCodeExists(code);
      if (!exists) return code;
    }
    throw new AppError("INTERNAL_ERROR", "Unable to allocate a unique 6-digit match code.", 500);
  }

  async function scoreQuestionReveal(
    matchId: string,
    questionIdx: number,
    question: QuestionDto,
    settings: MatchSettings,
  ): Promise<Map<string, StoredRevealOutcome>> {
    const canScore = await matchRedis.markQuestionScored(matchId, questionIdx);
    const allPlayers = (await matchRedis.getAllPlayers(matchId)).filter((p) => !p.kicked);
    const outcomes = new Map<string, StoredRevealOutcome>();

    if (!canScore) {
      for (const p of allPlayers) {
        const saved = await matchRedis.getRevealOutcome(matchId, questionIdx, p.id);
        if (saved) outcomes.set(p.id, saved);
      }
      return outcomes;
    }

    const answersMap = await matchRedis.getAllAnswersForQuestion(matchId, questionIdx);
    const baseDurationMs = question.durationSec * 1000;
    const updatedPlayers: RedisPlayerRecord[] = [];
    const batchRecords: PersistAnswerRecord[] = [];
    const awardSummaries: AwardAnswerSummary[] = [];

    for (const player of allPlayers) {
      const puState = await matchRedis.getPowerUpState(matchId, questionIdx, player.id);
      const effectiveDurationMs = baseDurationMs;
      const retryAns = answersMap.get(`${player.id}:2`) ?? null;
      const firstAns = answersMap.get(player.id) ?? null;
      const submitted = retryAns ?? firstAns;
      const usedRtmSecondAttempt = retryAns !== null;

      const calc = calculateQuestionScore({
        question,
        submittedAnswer: submitted?.answer ?? null,
        responseTimeMs: submitted?.responseTimeMs ?? effectiveDurationMs,
        effectiveDurationMs,
        previousStreak: player.currentStreak,
        isPowerplayEnabled: settings.enablePowerplay,
        bidAmount: firstAns?.bidAmount ?? 0,
        usedRtmSecondAttempt,
      });

      const nextScore = player.totalScore + calc.pointsEarned;
      const nextResponseMs =
        player.totalResponseMs + (submitted ? submitted.responseTimeMs : effectiveDurationMs);
      const nextBestStreak = Math.max(player.bestStreak, calc.newStreak);
      const nextPurse = player.purseRemaining + calc.purseDelta;

      const updated: RedisPlayerRecord = {
        ...player,
        totalScore: nextScore,
        totalResponseMs: nextResponseMs,
        lastQuestionTimeMs: submitted ? submitted.responseTimeMs : null,
        questionsElapsed: player.questionsElapsed + 1,
        currentStreak: calc.newStreak,
        bestStreak: nextBestStreak,
        purseRemaining: nextPurse,
      };

      updatedPlayers.push(updated);
      await matchRedis.upsertPlayer(matchId, updated);

      const outcome: StoredRevealOutcome = {
        submittedAnswer: submitted?.answer ?? null,
        isCorrect: calc.isCorrect,
        pointsEarned: calc.pointsEarned,
        newTotalScore: nextScore,
        currentStreak: calc.newStreak,
        purseRemaining: nextPurse,
      };
      outcomes.set(player.id, outcome);

      if (submitted) {
        awardSummaries.push({
          playerId: player.id,
          questionId: question.id,
          isCorrect: calc.isCorrect,
          pointsAwarded: calc.pointsEarned,
          responseTimeMs: submitted.responseTimeMs,
        });

        const allPossible = defaultRemainingPowerUps(settings);
        const powerUpsUsed = allPossible.filter((pu) => !player.powerUpsRemaining.includes(pu));
        batchRecords.push({
          matchId,
          playerId: player.id,
          questionId: question.id,
          selectedAnswer: submitted.answer,
          attemptNumber: submitted.attemptNumber,
          bidAmount: firstAns?.bidAmount ?? 0,
          powerUpUsed: puState?.powerUpUsed ?? null,
          isCorrect: calc.isCorrect,
          pointsAwarded: calc.pointsEarned,
          responseTimeMs: submitted.responseTimeMs,
          answeredAtIso: new Date(submitted.answeredAtMs).toISOString(),
          playerTotals: {
            totalScore: nextScore,
            totalResponseMs: nextResponseMs,
            currentStreak: calc.newStreak,
            bestStreak: nextBestStreak,
            purseRemaining: nextPurse,
            powerUpsUsed,
          },
        });
      }
    }

    await Promise.all([
      matchRedis.saveRevealOutcomes(matchId, questionIdx, outcomes),
      matchRedis.appendAwardAnswerSummaries(matchId, awardSummaries),
      leaderboardRedis.syncAllScores(matchId, updatedPlayers),
      answerQueue.enqueueBatch(batchRecords),
    ]);

    return outcomes;
  }

  async function buildRankingsSnapshot(matchId: string) {
    const players = (await matchRedis.getAllPlayers(matchId)).filter((p) => !p.kicked);
    const playersById = new Map(players.map((p) => [p.id, p]));
    const [ordered, teamLeaderboard] = await Promise.all([
      leaderboardRedis.getAllRankedEntries(matchId, playersById),
      leaderboardRedis.getTeamLeaderboard(matchId, players),
    ]);

    const top10 = ordered.slice(0, SCORING_CONSTANTS.LEADERBOARD_TOP_LIMIT);
    const perPlayerRanks = new Map<string, LeaderboardEntry>();
    for (const entry of ordered) {
      perPlayerRanks.set(entry.playerId, entry);
    }

    return { top10, teamLeaderboard, perPlayerRanks, ordered };
  }

  async function transitionMatch(matchId: string, action: MatchTransitionAction) {
    const { quiz, live } = await ensureHydrated(matchId);
    const currentQ = quiz.questions[live.questionIdx];
    const nowMs = Date.now();

    const next = transitionMatchState(
      {
        status: live.status,
        prevStatus: live.prevStatus,
        questionIdx: live.questionIdx,
        phaseEndsAtMs: live.phaseEndsAtMs,
        pausedRemainingMs: live.pausedRemainingMs,
      },
      action,
      {
        totalQuestions: quiz.questions.length,
        currentQuestionDurationSec: currentQ?.durationSec ?? 20,
        nowMs,
      },
    );

    const nextVersion = await matchRedis.saveLiveState(matchId, next, live.settings, nowMs);

    await matchRepo.updateMatchProgress(matchId, {
      status: next.status,
      currentQuestionIdx: next.questionIdx,
      ...(action === "START" ? { startedAt: new Date(nowMs) } : {}),
      ...(next.status === "ENDED" ? { endedAt: new Date(nowMs) } : {}),
    });

    if (next.status === "QUESTION_COUNTDOWN" || next.status === "ANSWERING") {
      schedulePhaseAutoAdvance(matchId, next.phaseEndsAtMs, nextVersion);
    } else if (live.settings.autoAdvance && next.status === "LOCKED") {
      schedulePhaseAutoAdvance(
        matchId,
        nowMs + SCORING_CONSTANTS.LOCK_TO_REVEAL_DELAY_MS,
        nextVersion,
      );
    } else if (live.settings.autoAdvance && next.status === "REVEAL") {
      schedulePhaseAutoAdvance(
        matchId,
        nowMs + SCORING_CONSTANTS.REVEAL_DISPLAY_MS,
        nextVersion,
      );
    } else if (live.settings.autoAdvance && next.status === "LEADERBOARD") {
      schedulePhaseAutoAdvance(
        matchId,
        nowMs + SCORING_CONSTANTS.LEADERBOARD_DISPLAY_MS,
        nextVersion,
      );
    } else {
      clearPhaseTimer(matchId);
    }

    const activeQuestion = quiz.questions[next.questionIdx] ?? null;
    const shouldIncludeQuestion =
      activeQuestion !== null &&
      (next.status === "QUESTION_COUNTDOWN" ||
        next.status === "ANSWERING" ||
        next.status === "LOCKED" ||
        next.status === "REVEAL");

    const phasePayload: MatchPhaseChangedPayload = {
      matchId,
      status: next.status,
      questionIdx: next.questionIdx,
      totalQuestions: quiz.questions.length,
      serverTimeMs: nowMs,
      phaseEndsAtMs: next.phaseEndsAtMs,
      question: shouldIncludeQuestion && activeQuestion ? sanitizeQuestion(activeQuestion) : null,
    };

    broadcaster.emitPhaseChanged(matchId, phasePayload);

    if (next.status === "REVEAL" && activeQuestion) {
      const [stats, outcomes] = await Promise.all([
        matchRedis.getAnswerStats(matchId, next.questionIdx),
        scoreQuestionReveal(matchId, next.questionIdx, activeQuestion, live.settings),
      ]);
      broadcaster.emitReveal(
        matchId,
        {
          questionIdx: next.questionIdx,
          correctAnswer: activeQuestion.correctAnswer,
          explanation: activeQuestion.explanation,
          distribution: stats.distribution,
        },
        outcomes,
      );
    } else if (next.status === "LEADERBOARD") {
      const rankings = await buildRankingsSnapshot(matchId);
      broadcaster.emitLeaderboard(
        matchId,
        {
          questionIdx: next.questionIdx,
          top10: rankings.top10,
          teamLeaderboard: rankings.teamLeaderboard,
          yourRank: null,
        },
        rankings.perPlayerRanks,
      );
    } else if (next.status === "FINAL_PODIUM") {
      const [rankings, allPlayers, awardAnswers] = await Promise.all([
        buildRankingsSnapshot(matchId),
        matchRedis.getAllPlayers(matchId),
        matchRedis.getAwardAnswerSummaries(matchId),
      ]);
      const awards = computeMatchAwards(
        allPlayers.filter((p) => !p.kicked),
        awardAnswers,
        quiz.questions,
      );
      broadcaster.emitFinalPodium(
        matchId,
        {
          matchId,
          podium: rankings.top10,
          teamLeaderboard: rankings.teamLeaderboard,
          awards,
          yourRank: null,
        },
        rankings.perPlayerRanks,
      );
    }

    return {
      matchId,
      status: next.status,
      questionIdx: next.questionIdx,
      phaseEndsAtMs: next.phaseEndsAtMs,
    };
  }

  return {
    transitionMatch,

    async createMatch(input: CreateMatchInput) {
      const quiz = await quizRepo.findQuizDetail(input.quizId);
      if (!quiz) {
        throw new AppError("NOT_FOUND", "Quiz not found.", 404);
      }
      if (quiz.questions.length === 0) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Add at least one question before hosting a live match.",
          400,
        );
      }

      const settings: MatchSettings = matchSettingsSchema.parse(input.settings ?? {});
      const code = await generateUniqueSixDigitCode();
      const created = await matchRepo.createMatch({
        quizId: quiz.id,
        code,
        settings,
      });

      await matchRedis.saveMatchSnapshot(
        created.id,
        {
          quizId: quiz.id,
          quizTitle: quiz.title,
          matchCode: created.code,
          questions: created.questions,
        },
        {
          status: "LOBBY",
          prevStatus: null,
          questionIdx: 0,
          phaseEndsAtMs: null,
          pausedRemainingMs: null,
        },
        settings,
      );

      return created;
    },

    async listMatches() {
      return matchRepo.listMatches();
    },

    async getMatchDetail(matchId: string) {
      const dbMatch = await matchRepo.findMatchById(matchId);
      if (!dbMatch) {
        throw new AppError("NOT_FOUND", "Match not found.", 404);
      }
      const { live } = await ensureHydrated(matchId);
      const players = (await matchRedis.getAllPlayers(matchId)).filter((p) => !p.kicked);
      return {
        ...dbMatch,
        status: live.status,
        currentQuestionIdx: live.questionIdx,
        settings: live.settings,
        phaseEndsAtMs: live.phaseEndsAtMs,
        players,
      };
    },

    async getPublicMatchByCode(code: string): Promise<PublicMatchInfoDto> {
      const cachedId = await matchRedis.getMatchIdByCode(code);
      if (cachedId) {
        const [quiz, live, players] = await Promise.all([
          matchRedis.getQuizCache(cachedId),
          matchRedis.getLiveState(cachedId),
          matchRedis.getAllPlayers(cachedId),
        ]);
        if (quiz && live) {
          return {
            matchId: cachedId,
            code: quiz.matchCode,
            quizTitle: quiz.quizTitle,
            status: live.status,
            lobbyLocked: live.settings.lobbyLocked,
            enableTeamMode: live.settings.enableTeamMode,
            playerCount: players.filter((p) => !p.kicked).length,
          };
        }
      }

      const dbMatch = await matchRepo.findActiveMatchByCode(code);
      if (!dbMatch) {
        throw new AppError("NOT_FOUND", "No active match found for that 6-digit code.", 404);
      }

      const { live } = await ensureHydrated(dbMatch.id);
      const players = await matchRedis.getAllPlayers(dbMatch.id);
      return {
        matchId: dbMatch.id,
        code: dbMatch.code,
        quizTitle: dbMatch.quizTitle,
        status: live.status,
        lobbyLocked: live.settings.lobbyLocked,
        enableTeamMode: live.settings.enableTeamMode,
        playerCount: players.filter((p) => !p.kicked).length,
      };
    },

    async generateMatchQr(matchId: string, joinUrl: string) {
      const dbMatch = await matchRepo.findMatchById(matchId);
      if (!dbMatch) {
        throw new AppError("NOT_FOUND", "Match not found.", 404);
      }
      const dataUrl = await QRCode.toDataURL(joinUrl, {
        width: 320,
        margin: 1,
        color: {
          dark: "#0f172a",
          light: "#ffffff",
        },
      });
      return { code: dbMatch.code, joinUrl, qrDataUrl: dataUrl };
    },

    async setLobbyLocked(matchId: string, locked: boolean) {
      const { quiz, live } = await ensureHydrated(matchId);
      const nextSettings: MatchSettings = { ...live.settings, lobbyLocked: locked };
      await Promise.all([
        matchRedis.updateSettings(matchId, nextSettings),
        matchRepo.updateMatchSettings(matchId, nextSettings),
      ]);

      const players = (await matchRedis.getAllPlayers(matchId)).filter((p) => !p.kicked);
      const playersById = new Map(players.map((p) => [p.id, p]));
      const [{ top10 }, teamLeaderboard] = await Promise.all([
        leaderboardRedis.getTopAndPlayerRank(matchId, playersById),
        leaderboardRedis.getTeamLeaderboard(matchId, players),
      ]);
      const activeQ = quiz.questions[live.questionIdx] ?? null;

      broadcaster.emitStateSyncToMatch(matchId, {
        matchId,
        matchCode: quiz.matchCode,
        quizTitle: quiz.quizTitle,
        playerCount: players.length,
        status: live.status,
        questionIdx: live.questionIdx,
        totalQuestions: quiz.questions.length,
        serverTimeMs: Date.now(),
        phaseEndsAtMs: live.phaseEndsAtMs,
        settings: nextSettings,
        question:
          activeQ &&
          (live.status === "QUESTION_COUNTDOWN" ||
            live.status === "ANSWERING" ||
            live.status === "LOCKED" ||
            live.status === "REVEAL")
            ? sanitizeQuestion(activeQ)
            : null,
        leaderboardTop10: top10,
        teamLeaderboard,
      });
    },

    async deleteMatch(matchId: string) {
      clearPhaseTimer(matchId);
      const existing = await matchRepo.findMatchById(matchId);
      if (!existing) {
        throw new AppError("NOT_FOUND", "Match not found.", 404);
      }
      await Promise.all([
        matchRedis.deleteMatchKeys(matchId, existing.code, existing.questions.length),
        leaderboardRedis.deleteLeaderboardKeys(matchId),
      ]);
      await matchRepo.deleteMatch(matchId);
    },

    async buildStateSync(matchId: string, playerId?: string): Promise<MatchStateSyncPayload> {
      const { quiz, live } = await ensureHydrated(matchId);
      const players = (await matchRedis.getAllPlayers(matchId)).filter((p) => !p.kicked);
      const playersById = new Map(players.map((p) => [p.id, p]));
      const player = playerId ? (playersById.get(playerId) ?? null) : null;

      const [{ top10, yourRank }, teamLeaderboard] = await Promise.all([
        leaderboardRedis.getTopAndPlayerRank(matchId, playersById, playerId),
        leaderboardRedis.getTeamLeaderboard(matchId, players),
      ]);

      const activeQ = quiz.questions[live.questionIdx] ?? null;
      const showQuestion =
        activeQ !== null &&
        (live.status === "QUESTION_COUNTDOWN" ||
          live.status === "ANSWERING" ||
          live.status === "LOCKED" ||
          live.status === "REVEAL");

      return {
        matchId,
        matchCode: quiz.matchCode,
        quizTitle: quiz.quizTitle,
        playerCount: players.length,
        status: live.status,
        questionIdx: live.questionIdx,
        totalQuestions: quiz.questions.length,
        serverTimeMs: Date.now(),
        phaseEndsAtMs: live.phaseEndsAtMs,
        settings: live.settings,
        question: showQuestion && activeQ ? sanitizeQuestion(activeQ) : null,
        yourPlayer: player
          ? {
              id: player.id,
              name: player.name,
              rollNumber: player.rollNumber,
              college: player.college,
              teamId: player.teamId,
              teamDbId: player.teamDbId,
              teamName: player.teamName,
              teamJoinCode: player.teamJoinCode,
              avatarId: player.avatarId,
              purseRemaining: player.purseRemaining,
              powerUpsRemaining: player.powerUpsRemaining,
              totalScore: player.totalScore,
              currentStreak: player.currentStreak,
            }
          : null,
        leaderboardTop10: top10,
        teamLeaderboard,
        yourRank,
      };
    },

    async getRevealSnapshotForPlayer(
      matchId: string,
      questionIdx: number,
      playerId?: string,
    ): Promise<MatchRevealPayload | null> {
      const quiz = await matchRedis.getQuizCache(matchId);
      const q = quiz?.questions[questionIdx];
      if (!q) return null;

      const [stats, outcome] = await Promise.all([
        matchRedis.getAnswerStats(matchId, questionIdx),
        playerId ? matchRedis.getRevealOutcome(matchId, questionIdx, playerId) : null,
      ]);

      return {
        questionIdx,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        distribution: stats.distribution,
        ...(outcome ? { playerOutcome: outcome } : {}),
      };
    },

    async getPodiumSnapshotForPlayer(
      matchId: string,
      playerId?: string,
    ): Promise<MatchFinalPodiumPayload> {
      const [quiz, rankings, allPlayers, awardAnswers] = await Promise.all([
        matchRedis.getQuizCache(matchId),
        buildRankingsSnapshot(matchId),
        matchRedis.getAllPlayers(matchId),
        matchRedis.getAwardAnswerSummaries(matchId),
      ]);
      const awards = computeMatchAwards(
        allPlayers.filter((p) => !p.kicked),
        awardAnswers,
        quiz?.questions ?? [],
      );
      return {
        matchId,
        podium: rankings.top10,
        teamLeaderboard: rankings.teamLeaderboard,
        awards,
        yourRank: playerId ? (rankings.perPlayerRanks.get(playerId) ?? null) : null,
      };
    },

    async usePowerUp(
      matchId: string,
      playerId: string,
      input: UsePowerUpInput,
    ): Promise<PowerUpResultPayload> {
      const { quiz, live } = await ensureHydrated(matchId);

      if (!live.settings.enablePowerUps) {
        throw new AppError("POWERUP_UNAVAILABLE", "Power-ups are disabled for this match.", 409);
      }
      if (live.status !== "ANSWERING" || live.questionIdx !== input.questionIdx) {
        throw new AppError(
          "POWERUP_UNAVAILABLE",
          "Power-ups can only be activated while answering the current question.",
          409,
        );
      }

      const player = await matchRedis.getPlayer(matchId, playerId);
      if (!player || player.kicked) {
        throw new AppError("UNAUTHORIZED", "Player session is not active in this match.", 401);
      }
      if (!player.powerUpsRemaining.includes(input.powerUp)) {
        throw new AppError(
          "POWERUP_UNAVAILABLE",
          `${input.powerUp} has already been used in this match.`,
          409,
        );
      }

      const question = quiz.questions[input.questionIdx];
      if (!question) {
        throw new AppError("NOT_FOUND", "Question not found.", 404);
      }

      const existingState = (await matchRedis.getPowerUpState(
        matchId,
        input.questionIdx,
        playerId,
      )) ?? {
        rtmUnlocked: false,
        powerUpUsed: null,
      };

      const existingAttempt1 = await matchRedis.getPlayerAnswer(
        matchId,
        input.questionIdx,
        playerId,
      );

      // RIGHT_TO_MATCH: accidental-tap safety net after 1st answer (50% points on 2nd attempt)
      if (!existingAttempt1) {
        throw new AppError(
          "POWERUP_UNAVAILABLE",
          "Tap an answer first before activating Right to Match.",
          409,
        );
      }

      const nextRemaining = player.powerUpsRemaining.filter((p) => p !== "RIGHT_TO_MATCH");
      const firstEval = evaluateAnswerCorrectness(
        question.correctAnswer,
        existingAttempt1.answer,
      );

      if (firstEval.isCorrect) {
        await Promise.all([
          matchRedis.upsertPlayer(matchId, { ...player, powerUpsRemaining: nextRemaining }),
          matchRedis.savePowerUpState(matchId, input.questionIdx, playerId, {
            ...existingState,
            rtmUnlocked: false,
            powerUpUsed: "RIGHT_TO_MATCH",
          }),
        ]);
        return {
          questionIdx: input.questionIdx,
          powerUp: "RIGHT_TO_MATCH",
          rtmUnlocked: false,
          alreadyCorrectSafe: true,
          remainingPowerUps: nextRemaining,
        };
      }

      const wrongIdx =
        existingAttempt1.answer.kind === "OPTION_INDEX" ? [existingAttempt1.answer.index] : [];
      await Promise.all([
        matchRedis.upsertPlayer(matchId, { ...player, powerUpsRemaining: nextRemaining }),
        matchRedis.savePowerUpState(matchId, input.questionIdx, playerId, {
          ...existingState,
          rtmUnlocked: true,
          powerUpUsed: "RIGHT_TO_MATCH",
        }),
      ]);

      // Give this team time within the active question clock to submit their 2nd attempt
      if (live.settings.autoAdvance && live.phaseEndsAtMs !== null) {
        schedulePhaseAutoAdvance(matchId, live.phaseEndsAtMs, live.phaseVersion);
      }

      return {
        questionIdx: input.questionIdx,
        powerUp: "RIGHT_TO_MATCH",
        rtmUnlocked: true,
        alreadyCorrectSafe: false,
        eliminatedIndices: wrongIdx,
        remainingPowerUps: nextRemaining,
      };
    },

    async submitAnswer(matchId: string, playerId: string, input: SubmitAnswerInput) {
      const { quiz, live } = await ensureHydrated(matchId);

      const puState = await matchRedis.getPowerUpState(matchId, input.questionIdx, playerId);
      const windowOpen = live.questionIdx === input.questionIdx && live.status === "ANSWERING";

      if (!windowOpen) {
        throw new AppError("ANSWER_WINDOW_CLOSED", "Answer window is closed.", 409);
      }

      const nowMs = Date.now();
      const effectiveDeadline =
        live.phaseEndsAtMs !== null ? live.phaseEndsAtMs + 300 : Infinity;
      if (nowMs > effectiveDeadline) {
        throw new AppError("ANSWER_WINDOW_CLOSED", "Time expired for this question.", 409);
      }

      const player = await matchRedis.getPlayer(matchId, playerId);
      if (!player || player.kicked) {
        throw new AppError("UNAUTHORIZED", "Player session is not active in this match.", 401);
      }

      const question = quiz.questions[input.questionIdx];
      if (!question) {
        throw new AppError("NOT_FOUND", "Question not found.", 404);
      }

      const responseTimeMs = Math.max(0, nowMs - live.phaseStartedAtMs);

      if (input.isRtmRetry) {
        if (!puState?.rtmUnlocked) {
          throw new AppError(
            "POWERUP_UNAVAILABLE",
            "Activate Right to Match before submitting a second attempt.",
            409,
          );
        }
        const firstAns = await matchRedis.getPlayerAnswer(matchId, input.questionIdx, playerId);
        const insertedRetry = await matchRedis.recordAnswerAtomic(
          matchId,
          input.questionIdx,
          `${playerId}:2`,
          {
            playerId,
            questionId: question.id,
            questionIdx: input.questionIdx,
            answer: input.answer,
            bidAmount: firstAns?.bidAmount ?? 0,
            attemptNumber: 2,
            answeredAtMs: nowMs,
            responseTimeMs,
          },
        );
        await matchRedis.savePowerUpState(matchId, input.questionIdx, playerId, {
          ...puState,
          rtmUnlocked: false,
        });
        if (insertedRetry && live.settings.autoAdvance && live.status === "ANSWERING") {
          const [allAnswers, allPlayers] = await Promise.all([
            matchRedis.getAllAnswersForQuestion(matchId, input.questionIdx),
            matchRedis.getAllPlayers(matchId),
          ]);
          const activePlayers = allPlayers.filter((p) => !p.kicked);
          let uniqueAttempt1Count = 0;
          for (const key of allAnswers.keys()) {
            if (!key.endsWith(":2")) uniqueAttempt1Count += 1;
          }
          if (activePlayers.length > 0 && uniqueAttempt1Count >= activePlayers.length) {
            schedulePhaseAutoAdvance(
              matchId,
              Date.now() + SCORING_CONSTANTS.ALL_ANSWERED_LOCK_DELAY_MS,
              live.phaseVersion,
            );
          }
        }
        return {
          questionIdx: input.questionIdx,
          accepted: true,
          duplicate: !insertedRetry,
          purseRemaining: player.purseRemaining,
        };
      }

      const effectiveBid = live.settings.enablePurse ? input.bidAmount : 0;
      if (effectiveBid > player.purseRemaining) {
        throw new AppError(
          "INSUFFICIENT_PURSE",
          `Bid (${effectiveBid}) exceeds remaining purse (${player.purseRemaining}).`,
          400,
        );
      }

      const inserted = await matchRedis.recordAnswerAtomic(
        matchId,
        input.questionIdx,
        playerId,
        {
          playerId,
          questionId: question.id,
          questionIdx: input.questionIdx,
          answer: input.answer,
          bidAmount: effectiveBid,
          attemptNumber: 1,
          answeredAtMs: nowMs,
          responseTimeMs,
        },
      );

      let nextPurse = player.purseRemaining;
      if (inserted) {
        if (effectiveBid > 0) {
          nextPurse = player.purseRemaining - effectiveBid;
          await matchRedis.upsertPlayer(matchId, { ...player, purseRemaining: nextPurse });
        }
        scheduleThrottledStats(matchId, input.questionIdx);

        // Auto-lock & advance early as soon as every active player has answered
        if (live.settings.autoAdvance && live.status === "ANSWERING") {
          const [allAnswers, allPlayers] = await Promise.all([
            matchRedis.getAllAnswersForQuestion(matchId, input.questionIdx),
            matchRedis.getAllPlayers(matchId),
          ]);
          const activeCount = allPlayers.filter((p) => !p.kicked).length;
          let uniqueAttempt1Count = 0;
          for (const key of allAnswers.keys()) {
            if (!key.endsWith(":2")) uniqueAttempt1Count += 1;
          }
          if (activeCount > 0 && uniqueAttempt1Count >= activeCount) {
            schedulePhaseAutoAdvance(
              matchId,
              Date.now() + SCORING_CONSTANTS.ALL_ANSWERED_LOCK_DELAY_MS,
              live.phaseVersion,
            );
          }
        }
      }

      return {
        questionIdx: input.questionIdx,
        accepted: true,
        duplicate: !inserted,
        purseRemaining: nextPurse,
      };
    },

    async getAnswerStats(matchId: string, questionIdx: number) {
      return matchRedis.getAnswerStats(matchId, questionIdx);
    },

    async getMatchResults(matchId: string): Promise<MatchResultsDto> {
      const raw = await matchRepo.getMatchResultsRaw(matchId);
      if (!raw) {
        throw new AppError("NOT_FOUND", "Match not found.", 404);
      }

      const qCount = Math.max(1, raw.questions.length);
      const leaderboard: LeaderboardEntry[] = raw.players.map((p, idx) => ({
        rank: idx + 1,
        playerId: p.id,
        name: p.name,
        rollNumber: p.rollNumber,
        college: p.college,
        teamId: p.teamId,
        teamName: p.teamName || p.name,
        teamMembers: p.teamMembers,
        avatarId: p.avatarId,
        totalScore: p.totalScore,
        totalResponseMs: p.totalResponseMs,
        lastQuestionTimeMs: null,
        avgResponseMs: Math.round(p.totalResponseMs / qCount),
        currentStreak: p.currentStreak,
        purseRemaining: p.purseRemaining,
      }));

      const teamMap = new Map<
        string,
        { teamName: string; badgeId: string; score: number; count: number }
      >();
      for (const p of raw.players) {
        const groupKey = p.teamDbId ?? p.id;
        const cur = teamMap.get(groupKey) ?? {
          teamName: p.teamName || p.name,
          badgeId: p.teamId,
          score: 0,
          count: 0,
        };
        cur.score += p.totalScore;
        cur.count += 1;
        teamMap.set(groupKey, cur);
      }

      const teamLeaderboard: TeamLeaderboardEntry[] = Array.from(teamMap.entries())
        .sort((a, b) => b[1].score - a[1].score)
        .map(([groupKey, agg], idx) => {
          const meta = FICTIONAL_TEAMS.find((t) => t.id === agg.badgeId);
          return {
            rank: idx + 1,
            teamId: groupKey,
            teamName: agg.teamName,
            shortCode: meta?.shortCode ?? (agg.teamName.slice(0, 3).toUpperCase() || "TM"),
            primaryColor: meta?.primaryColor ?? "#F59E0B",
            totalScore: agg.score,
            memberCount: agg.count,
          };
        });

      const statsByQuestion = new Map<
        string,
        { total: number; correct: number; totalTimeMs: number }
      >();
      for (const ans of raw.answers) {
        const st = statsByQuestion.get(ans.questionId) ?? {
          total: 0,
          correct: 0,
          totalTimeMs: 0,
        };
        st.total += 1;
        if (ans.isCorrect) st.correct += 1;
        st.totalTimeMs += ans.responseTimeMs;
        statsByQuestion.set(ans.questionId, st);
      }

      const hardestQuestions: QuestionAnalyticsDto[] = raw.questions
        .map((q) => {
          const st = statsByQuestion.get(q.id) ?? { total: 0, correct: 0, totalTimeMs: 0 };
          const accuracyPercent = st.total > 0 ? Math.round((st.correct / st.total) * 100) : 0;
          const avgResponseMs = st.total > 0 ? Math.round(st.totalTimeMs / st.total) : 0;
          return {
            questionId: q.id,
            orderIndex: q.orderIndex,
            prompt: q.prompt,
            type: q.type,
            totalAnswers: st.total,
            correctCount: st.correct,
            accuracyPercent,
            avgResponseMs,
          };
        })
        .sort((a, b) => a.accuracyPercent - b.accuracyPercent || b.avgResponseMs - a.avgResponseMs);

      const awards = computeMatchAwards(raw.players, raw.answers, raw.questions);

      return {
        matchId: raw.matchId,
        matchCode: raw.code,
        quizTitle: raw.quizTitle,
        status: raw.status,
        totalPlayers: raw.players.length,
        leaderboard,
        teamLeaderboard,
        hardestQuestions,
        awards,
      };
    },

    async exportMatchCsv(matchId: string): Promise<{ code: string; csv: string }> {
      const results = await this.getMatchResults(matchId);
      const header = [
        "Rank",
        "Team",
        "Members",
        "CaptainName",
        "RollNumber",
        "College",
        "TotalScore",
        "AvgResponseMs",
        "TotalResponseMs",
        "CurrentStreak",
        "PurseRemaining",
      ].join(",");

      const rows = results.leaderboard.map((entry) => {
        const membersText =
          entry.teamMembers && entry.teamMembers.length > 0
            ? entry.teamMembers.join(" | ")
            : entry.name;
        return [
          escapeCsvCell(entry.rank),
          escapeCsvCell(entry.teamName),
          escapeCsvCell(membersText),
          escapeCsvCell(entry.name),
          escapeCsvCell(entry.rollNumber),
          escapeCsvCell(entry.college),
          escapeCsvCell(entry.totalScore),
          escapeCsvCell(entry.avgResponseMs),
          escapeCsvCell(entry.totalResponseMs),
          escapeCsvCell(entry.currentStreak),
          escapeCsvCell(entry.purseRemaining),
        ].join(",");
      });

      return {
        code: results.matchCode,
        csv: [header, ...rows].join("\n"),
      };
    },

    cleanupAllTimers() {
      for (const timer of activeTimers.values()) clearTimeout(timer);
      activeTimers.clear();
      for (const timer of statsThrottleTimers.values()) clearTimeout(timer);
      statsThrottleTimers.clear();
    },
  };
}

export type MatchService = ReturnType<typeof createMatchService>;
