import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../../infra/logger/index.js";
import type { AnswerPersistenceQueue, PersistAnswerRecord } from "../../infra/queue/answer-stream.js";
import type { LeaderboardRedisStore } from "../leaderboard/leaderboard.redis.js";
import type { PlayerRepo } from "../player/player.repo.js";
import type { QuizRepo } from "../quiz/quiz.repo.js";
import { encodeLeaderboardScore } from "../scoring/scoring.service.js";
import type {
  AwardAnswerSummary,
  MatchRedisStore,
  PlayerQuestionPowerUpState,
  RecordedAnswerEntry,
  RedisPlayerRecord,
  StoredRevealOutcome,
} from "./match.redis.js";
import type { MatchRepo } from "./match.repo.js";
import { createMatchService, sanitizeQuestion } from "./match.service.js";

describe("match service scoring, reconnect, and restart hydration", () => {
  it("strips correctAnswer and explanation from sanitized questions", () => {
    const sanitized = sanitizeQuestion({
      id: "q1",
      quizId: "quiz-1",
      orderIndex: 0,
      type: "MCQ",
      prompt: "Who won?",
      imageUrl: null,
      options: ["A", "B", "C", "D"],
      correctAnswer: { kind: "OPTION_INDEX", index: 2 },
      durationSec: 20,
      basePoints: 500,
      isPowerplay: false,
      explanation: "Secret explanation",
    });

    expect("correctAnswer" in sanitized).toBe(false);
    expect("explanation" in sanitized).toBe(false);
  });

  it("handles full question lifecycle: answer, duplicate, late answer, reveal scoring, leaderboard, and cold restart", async () => {
    const matchId = "11111111-1111-4111-8111-111111111111";
    const playerId = "22222222-2222-4222-8222-222222222222";

    let dbStatus: "LOBBY" | "QUESTION_COUNTDOWN" | "ANSWERING" | "LOCKED" | "REVEAL" | "LEADERBOARD" | "PAUSED" | "FINAL_PODIUM" | "ENDED" = "LOBBY";
    let dbQuestionIdx = 0;

    let cachedQuiz: Awaited<ReturnType<MatchRedisStore["getQuizCache"]>> = null;
    let liveState: Awaited<ReturnType<MatchRedisStore["getLiveState"]>> = null;
    const players = new Map<string, RedisPlayerRecord>();
    const answers = new Map<number, Map<string, RecordedAnswerEntry>>();
    const scoredQuestions = new Set<number>();
    const outcomes = new Map<string, StoredRevealOutcome>();
    const puStates = new Map<string, PlayerQuestionPowerUpState>();
    const awardSummaries: AwardAnswerSummary[] = [];
    const persistedBatches: PersistAnswerRecord[][] = [];
    let syncedRanks: RedisPlayerRecord[] = [];

    const playerRecord: RedisPlayerRecord = {
      id: playerId,
      name: "Dev",
      rollNumber: "101",
      college: "NIT",
      teamId: "deccan-mavericks",
      teamDbId: "team-1",
      teamName: "NIT Blazers",
      teamJoinCode: "K7P2",
      avatarId: "slugger",
      purseRemaining: 1000,
      powerUpsRemaining: [],
      totalScore: 0,
      currentStreak: 0,
      sessionVersion: 1,
      kicked: false,
      totalResponseMs: 0,
      lastQuestionTimeMs: null,
      questionsElapsed: 0,
      bestStreak: 0,
    };

    const matchRedis: MatchRedisStore = {
      saveMatchSnapshot: async (_m, q, s, settings) => {
        cachedQuiz = q;
        liveState = { ...s, settings, phaseVersion: 1, phaseStartedAtMs: Date.now() };
      },
      getQuizCache: async () => cachedQuiz,
      getMatchIdByCode: async () => matchId,
      getLiveState: async () => liveState,
      saveLiveState: async (_m, s, settings, startedAt) => {
        const nextVersion = (liveState?.phaseVersion ?? 0) + 1;
        liveState = { ...s, settings, phaseVersion: nextVersion, phaseStartedAtMs: startedAt };
        return nextVersion;
      },
      updateSettings: async () => {},
      upsertPlayer: async (_m, p) => {
        players.set(p.id, p);
      },
      getPlayer: async (_m, id) => players.get(id) ?? null,
      getAllPlayers: async () => Array.from(players.values()),
      getPlayerIdByRollKey: async () => playerId,
      setRollKey: async () => {},
      saveTeam: async () => {},
      getTeamByNormalizedName: async () => null,
      getTeamByJoinCode: async () => null,
      tryReserveTeamSlot: async () => "NOT_FOUND",
      releaseTeamSlot: async () => {},
      recordAnswerAtomic: async (_m, qIdx, pId, entry) => {
        const map = answers.get(qIdx) ?? new Map<string, RecordedAnswerEntry>();
        if (map.has(pId)) return false;
        map.set(pId, entry);
        answers.set(qIdx, map);
        return true;
      },
      getAnswerStats: async (_m, qIdx) => ({
        answeredCount: answers.get(qIdx)?.size ?? 0,
        totalPlayers: players.size,
        distribution: { B: 1 },
      }),
      getPlayerAnswer: async (_m, qIdx, pId) => answers.get(qIdx)?.get(pId) ?? null,
      getAllAnswersForQuestion: async (_m, qIdx) => answers.get(qIdx) ?? new Map(),
      markQuestionScored: async (_m, qIdx) => {
        if (scoredQuestions.has(qIdx)) return false;
        scoredQuestions.add(qIdx);
        return true;
      },
      saveRevealOutcomes: async (_m, qIdx, map) => {
        for (const [pId, o] of map.entries()) outcomes.set(`${qIdx}:${pId}`, o);
      },
      getRevealOutcome: async (_m, qIdx, pId) => outcomes.get(`${qIdx}:${pId}`) ?? null,
      savePowerUpState: async (_m, qIdx, pId, st) => {
        puStates.set(`${qIdx}:${pId}`, st);
      },
      getPowerUpState: async (_m, qIdx, pId) => puStates.get(`${qIdx}:${pId}`) ?? null,
      appendAwardAnswerSummaries: async (_m, list) => {
        awardSummaries.push(...list);
      },
      getAwardAnswerSummaries: async () => awardSummaries,
      saveTakeoverRequest: async () => {},
      getTakeoverRequest: async () => null,
      deleteMatchKeys: async () => {},
      checkBadCodeRateLimit: async () => true,
    };

    const leaderboardRedis: LeaderboardRedisStore = {
      syncAllScores: async (_m, list) => {
        syncedRanks = [...list].sort(
          (a, b) =>
            encodeLeaderboardScore(b.totalScore, b.totalResponseMs) -
            encodeLeaderboardScore(a.totalScore, a.totalResponseMs),
        );
      },
      getAllRankedEntries: async () =>
        syncedRanks.map((p, idx) => ({
          rank: idx + 1,
          playerId: p.id,
          name: p.name,
          rollNumber: p.rollNumber,
          college: p.college,
          teamId: p.teamId,
          teamName: p.teamName,
          avatarId: p.avatarId,
          totalScore: p.totalScore,
          totalResponseMs: p.totalResponseMs,
          lastQuestionTimeMs: p.lastQuestionTimeMs,
          avgResponseMs: p.questionsElapsed > 0 ? Math.round(p.totalResponseMs / p.questionsElapsed) : 0,
          currentStreak: p.currentStreak,
          purseRemaining: p.purseRemaining,
        })),
      getTopAndPlayerRank: async (_m, _map, pId) => {
        const entries = syncedRanks.map((p, idx) => ({
          rank: idx + 1,
          playerId: p.id,
          name: p.name,
          rollNumber: p.rollNumber,
          college: p.college,
          teamId: p.teamId,
          teamName: p.teamName,
          avatarId: p.avatarId,
          totalScore: p.totalScore,
          totalResponseMs: p.totalResponseMs,
          lastQuestionTimeMs: p.lastQuestionTimeMs,
          avgResponseMs: p.questionsElapsed > 0 ? Math.round(p.totalResponseMs / p.questionsElapsed) : 0,
          currentStreak: p.currentStreak,
          purseRemaining: p.purseRemaining,
        }));
        return {
          top10: entries.slice(0, 10),
          yourRank: pId ? (entries.find((e) => e.playerId === pId) ?? null) : null,
        };
      },
      getTeamLeaderboard: async () => [],
      deleteLeaderboardKeys: async () => {},
    };

    const answerQueue: AnswerPersistenceQueue = {
      enqueueBatch: async (records) => {
        persistedBatches.push(records);
      },
      startWorker: async () => {},
      flushAndStop: async () => {},
    };

    const sampleQuestions = [
      {
        id: "q1",
        quizId: "quiz-1",
        orderIndex: 0,
        type: "MCQ" as const,
        prompt: "Sample?",
        imageUrl: null,
        options: ["A", "B", "C", "D"],
        correctAnswer: { kind: "OPTION_INDEX" as const, index: 1 },
        durationSec: 20,
        basePoints: 500,
        isPowerplay: false,
        explanation: "Option B is right",
      },
    ];

    const matchRepo: MatchRepo = {
      findActiveCodeExists: async () => false,
      createMatch: async () => {
        throw new Error("unused");
      },
      listMatches: async () => [],
      findMatchById: async () => ({
        id: matchId,
        quizId: "quiz-1",
        quizTitle: "Demo",
        code: "123456",
        status: dbStatus,
        settings: {
          enablePurse: true,
          startingPurse: 1000,
          enablePowerUps: true,
          enablePowerplay: true,
          enableHammer: true,
          enableTeamMode: true,
          autoAdvance: false,
          maxTeamSize: 1,
          lobbyLocked: false,
        },
        currentQuestionIdx: dbQuestionIdx,
        createdAt: new Date().toISOString(),
        startedAt: null,
        endedAt: null,
        questions: sampleQuestions,
      }),
      findActiveMatchByCode: async () => null,
      getMatchResultsRaw: async () => null,
      updateMatchProgress: async (_m, data) => {
        dbStatus = data.status;
        dbQuestionIdx = data.currentQuestionIdx;
      },
      updateMatchSettings: async () => {},
      deleteMatch: async () => true,
    };

    const playerRepo: PlayerRepo = {
      findByRoll: async () => null,
      findById: async () => null,
      listTeamsByMatch: async () => [],
      findTeamByNormalizedName: async () => null,
      findTeamByJoinCode: async () => null,
      createTeam: async () => {
        throw new Error("unused");
      },
      listByMatch: async () => [
        {
          ...playerRecord,
          matchId,
          teamMembers: [],
          powerUpsUsed: [],
          totalScore: players.get(playerId)?.totalScore ?? 0,
          totalResponseMs: players.get(playerId)?.totalResponseMs ?? 0,
          currentStreak: players.get(playerId)?.currentStreak ?? 0,
          bestStreak: players.get(playerId)?.bestStreak ?? 0,
        },
      ],
      createPlayer: async () => {
        throw new Error("unused");
      },
      incrementSessionVersion: async () => 2,
      markKicked: async () => {},
    };

    const quizRepo: QuizRepo = {
      listQuizzes: async () => [],
      findQuizDetail: async () => null,
      countQuizMatches: async () => 0,
      createQuiz: async () => {
        throw new Error("unused");
      },
      updateQuiz: async () => null,
      deleteQuiz: async () => true,
      duplicateQuiz: async () => null,
      addQuestion: async () => {
        throw new Error("unused");
      },
      bulkAddQuestions: async () => [],
      findQuestion: async () => null,
      updateQuestion: async () => null,
      deleteQuestion: async () => true,
      reorderQuestions: async () => [],
    };

    const emitReveal = vi.fn();
    const emitLeaderboard = vi.fn();

    const svc = createMatchService({
      matchRepo,
      quizRepo,
      playerRepo,
      matchRedis,
      leaderboardRedis,
      answerQueue,
      broadcaster: {
        emitPhaseChanged: vi.fn(),
        emitReveal,
        emitLeaderboard,
        emitFinalPodium: vi.fn(),
        emitAdminAnswerStats: vi.fn(),
        emitStateSyncToMatch: vi.fn(),
      },
      logger: createLogger("silent"),
    });

    await matchRedis.upsertPlayer(matchId, playerRecord);

    // Start -> Answering
    await svc.transitionMatch(matchId, "START");
    await svc.transitionMatch(matchId, "SKIP");

    // Submit valid + duplicate
    const firstAck = await svc.submitAnswer(matchId, playerId, {
      matchId,
      questionIdx: 0,
      answer: { kind: "OPTION_INDEX", index: 1 },
      bidAmount: 0,
      isRtmRetry: false,
    });
    expect(firstAck.duplicate).toBe(false);

    const retryAck = await svc.submitAnswer(matchId, playerId, {
      matchId,
      questionIdx: 0,
      answer: { kind: "OPTION_INDEX", index: 1 },
      bidAmount: 0,
      isRtmRetry: false,
    });
    expect(retryAck.duplicate).toBe(true);

    // Lock -> late answer rejected
    await svc.transitionMatch(matchId, "SKIP");
    await expect(
      svc.submitAnswer(matchId, playerId, {
        matchId,
        questionIdx: 0,
        answer: { kind: "OPTION_INDEX", index: 1 },
        bidAmount: 0,
        isRtmRetry: false,
      }),
    ).rejects.toMatchObject({ code: "ANSWER_WINDOW_CLOSED" });

    // Reveal -> scores player and enqueues batch to stream
    await svc.transitionMatch(matchId, "REVEAL");
    expect(emitReveal).toHaveBeenCalledTimes(1);
    const updatedPlayer = players.get(playerId);
    expect(updatedPlayer?.totalScore).toBeGreaterThanOrEqual(500);
    expect(updatedPlayer?.currentStreak).toBe(1);
    expect(updatedPlayer?.lastQuestionTimeMs).not.toBeNull();
    expect(persistedBatches.flat()).toHaveLength(1);

    // Leaderboard -> emits top10 + player rank
    await svc.transitionMatch(matchId, "NEXT");
    expect(emitLeaderboard).toHaveBeenCalledTimes(1);

    // Simulate server/Redis cold restart mid-match: wipe Redis cache, call buildStateSync
    cachedQuiz = null;
    liveState = null;
    const resynced = await svc.buildStateSync(matchId, playerId);
    expect(resynced.status).toBe("LEADERBOARD");
    expect(resynced.yourPlayer?.totalScore).toBe(updatedPlayer?.totalScore);
    expect(resynced.yourRank?.rank).toBe(1);
    expect(resynced.yourRank?.avgResponseMs).toBeGreaterThanOrEqual(0);

    svc.cleanupAllTimers();
  });

  it("supports virtual purse bids and Right to Match (50% 2nd chance)", async () => {
    const matchId = "11111111-1111-4111-8111-111111111111";
    const playerId = "22222222-2222-4222-8222-222222222222";
    const players = new Map<string, RedisPlayerRecord>();
    const answers = new Map<number, Map<string, RecordedAnswerEntry>>();
    const puStates = new Map<string, PlayerQuestionPowerUpState>();
    const scored = new Set<number>();

    const player: RedisPlayerRecord = {
      id: playerId,
      name: "Auction Pro",
      rollNumber: "999",
      college: "PSG",
      teamId: "deccan-mavericks",
      teamDbId: "team-1",
      teamName: "PSG Pros",
      teamJoinCode: "ABCD",
      avatarId: "slugger",
      purseRemaining: 1000,
      powerUpsRemaining: ["RIGHT_TO_MATCH"],
      totalScore: 0,
      currentStreak: 0,
      sessionVersion: 1,
      kicked: false,
      totalResponseMs: 0,
      lastQuestionTimeMs: null,
      questionsElapsed: 0,
      bestStreak: 0,
    };
    players.set(playerId, player);

    let liveState: Awaited<ReturnType<MatchRedisStore["getLiveState"]>> = {
      status: "ANSWERING",
      prevStatus: null,
      questionIdx: 0,
      phaseEndsAtMs: Date.now() + 20_000,
      pausedRemainingMs: null,
      phaseStartedAtMs: Date.now() - 1000,
      phaseVersion: 1,
      settings: {
        enablePurse: true,
        startingPurse: 1000,
        enablePowerUps: true,
        enablePowerplay: true,
        enableHammer: true,
        enableTeamMode: true,
        autoAdvance: false,
        maxTeamSize: 1,
        lobbyLocked: false,
      },
    };

    const matchRedis: MatchRedisStore = {
      saveMatchSnapshot: async () => {},
      getQuizCache: async () => ({
        quizId: "quiz-1",
        quizTitle: "Demo",
        matchCode: "123456",
        questions: [
          {
            id: "q1",
            quizId: "quiz-1",
            orderIndex: 0,
            type: "MCQ",
            prompt: "Q1?",
            imageUrl: null,
            options: ["A", "B", "C", "D"],
            correctAnswer: { kind: "OPTION_INDEX", index: 1 },
            durationSec: 20,
            basePoints: 500,
            isPowerplay: false,
            explanation: "",
          },
        ],
      }),
      getMatchIdByCode: async () => matchId,
      getLiveState: async () => liveState,
      saveLiveState: async (_m, s, settings, startedAt) => {
        const v = (liveState?.phaseVersion ?? 0) + 1;
        liveState = { ...s, settings, phaseVersion: v, phaseStartedAtMs: startedAt };
        return v;
      },
      updateSettings: async () => {},
      upsertPlayer: async (_m, p) => {
        players.set(p.id, p);
      },
      getPlayer: async (_m, id) => players.get(id) ?? null,
      getAllPlayers: async () => Array.from(players.values()),
      getPlayerIdByRollKey: async () => playerId,
      setRollKey: async () => {},
      saveTeam: async () => {},
      getTeamByNormalizedName: async () => null,
      getTeamByJoinCode: async () => null,
      tryReserveTeamSlot: async () => "NOT_FOUND",
      releaseTeamSlot: async () => {},
      recordAnswerAtomic: async (_m, qIdx, pKey, entry) => {
        const map = answers.get(qIdx) ?? new Map<string, RecordedAnswerEntry>();
        if (map.has(pKey)) return false;
        map.set(pKey, entry);
        answers.set(qIdx, map);
        return true;
      },
      getAnswerStats: async () => ({ answeredCount: 1, totalPlayers: 1, distribution: {} }),
      getPlayerAnswer: async (_m, qIdx, pKey) => answers.get(qIdx)?.get(pKey) ?? null,
      getAllAnswersForQuestion: async (_m, qIdx) => answers.get(qIdx) ?? new Map(),
      markQuestionScored: async (_m, qIdx) => {
        if (scored.has(qIdx)) return false;
        scored.add(qIdx);
        return true;
      },
      saveRevealOutcomes: async () => {},
      getRevealOutcome: async () => null,
      savePowerUpState: async (_m, qIdx, pId, st) => {
        puStates.set(`${qIdx}:${pId}`, st);
      },
      getPowerUpState: async (_m, qIdx, pId) => puStates.get(`${qIdx}:${pId}`) ?? null,
      appendAwardAnswerSummaries: async () => {},
      getAwardAnswerSummaries: async () => [],
      saveTakeoverRequest: async () => {},
      getTakeoverRequest: async () => null,
      deleteMatchKeys: async () => {},
      checkBadCodeRateLimit: async () => true,
    };

    const svc = createMatchService({
      matchRepo: {
        findActiveCodeExists: async () => false,
        createMatch: async () => {
          throw new Error("unused");
        },
        listMatches: async () => [],
        findMatchById: async () => null,
        findActiveMatchByCode: async () => null,
        getMatchResultsRaw: async () => null,
        updateMatchProgress: async () => {},
        updateMatchSettings: async () => {},
        deleteMatch: async () => true,
      },
      quizRepo: {
        listQuizzes: async () => [],
        findQuizDetail: async () => null,
        countQuizMatches: async () => 0,
        createQuiz: async () => {
          throw new Error("unused");
        },
        updateQuiz: async () => null,
        deleteQuiz: async () => true,
        duplicateQuiz: async () => null,
        addQuestion: async () => {
          throw new Error("unused");
        },
        bulkAddQuestions: async () => [],
        findQuestion: async () => null,
        updateQuestion: async () => null,
        deleteQuestion: async () => true,
        reorderQuestions: async () => [],
      },
      playerRepo: {
        findByRoll: async () => null,
        findById: async () => null,
        listTeamsByMatch: async () => [],
        findTeamByNormalizedName: async () => null,
        findTeamByJoinCode: async () => null,
        createTeam: async () => {
          throw new Error("unused");
        },
        listByMatch: async () => [],
        createPlayer: async () => {
          throw new Error("unused");
        },
        incrementSessionVersion: async () => 2,
        markKicked: async () => {},
      },
      matchRedis,
      leaderboardRedis: {
        syncAllScores: async () => {},
        getAllRankedEntries: async () => [],
        getTopAndPlayerRank: async () => ({ top10: [], yourRank: null }),
        getTeamLeaderboard: async () => [],
        deleteLeaderboardKeys: async () => {},
      },
      answerQueue: {
        enqueueBatch: async () => {},
        startWorker: async () => {},
        flushAndStop: async () => {},
      },
      broadcaster: {
        emitPhaseChanged: vi.fn(),
        emitReveal: vi.fn(),
        emitLeaderboard: vi.fn(),
        emitFinalPodium: vi.fn(),
        emitAdminAnswerStats: vi.fn(),
        emitStateSyncToMatch: vi.fn(),
      },
      logger: createLogger("silent"),
    });

    // 1. Submit wrong 1st attempt with a 250 purse bid
    const firstAck = await svc.submitAnswer(matchId, playerId, {
      matchId,
      questionIdx: 0,
      answer: { kind: "OPTION_INDEX", index: 0 },
      bidAmount: 250,
      isRtmRetry: false,
    });
    expect(firstAck.purseRemaining).toBe(750);

    // 2. Activate RTM during ANSWERING window -> unlocks 2nd attempt
    liveState = { ...liveState, status: "ANSWERING", phaseEndsAtMs: Date.now() + 5000 };
    const rtm = await svc.usePowerUp(matchId, playerId, {
      matchId,
      questionIdx: 0,
      powerUp: "RIGHT_TO_MATCH",
    });
    expect(rtm.rtmUnlocked).toBe(true);
    expect(rtm.eliminatedIndices).toEqual([0]);

    // 3. Submit 2nd attempt with correct option index 1
    await svc.submitAnswer(matchId, playerId, {
      matchId,
      questionIdx: 0,
      answer: { kind: "OPTION_INDEX", index: 1 },
      bidAmount: 0,
      isRtmRetry: true,
    });

    // 4. Reveal -> awards 50% points + 250 bid bonus and returns 250 stake to purse (1000)
    await svc.transitionMatch(matchId, "REVEAL");
    const finalPlayer = players.get(playerId)!;
    expect(finalPlayer.totalScore).toBeGreaterThan(250);
    expect(finalPlayer.purseRemaining).toBe(1000);

    svc.cleanupAllTimers();
  });

  it("auto-locks and reveals early when autoAdvance is enabled and all players have answered", async () => {
    vi.useFakeTimers();
    const matchId = "11111111-1111-4111-8111-111111111111";
    const playerId = "22222222-2222-4222-8222-222222222222";
    const players = new Map<string, RedisPlayerRecord>();
    const answers = new Map<number, Map<string, RecordedAnswerEntry>>();
    const scored = new Set<number>();

    players.set(playerId, {
      id: playerId,
      name: "Speedy",
      rollNumber: "101",
      college: "CIT",
      teamId: "deccan-mavericks",
      teamDbId: "team-1",
      teamName: "Speedy Squad",
      teamJoinCode: "ABCD",
      avatarId: "slugger",
      purseRemaining: 0,
      powerUpsRemaining: [],
      totalScore: 0,
      currentStreak: 0,
      sessionVersion: 1,
      kicked: false,
      totalResponseMs: 0,
      lastQuestionTimeMs: null,
      questionsElapsed: 0,
      bestStreak: 0,
    });

    let liveState: Awaited<ReturnType<MatchRedisStore["getLiveState"]>> = {
      status: "ANSWERING",
      prevStatus: null,
      questionIdx: 0,
      phaseEndsAtMs: Date.now() + 30_000,
      pausedRemainingMs: null,
      phaseStartedAtMs: Date.now(),
      phaseVersion: 1,
      settings: {
        enablePurse: false,
        startingPurse: 1000,
        enablePowerUps: true,
        enablePowerplay: true,
        enableHammer: true,
        enableTeamMode: true,
        autoAdvance: true,
        maxTeamSize: 1,
        lobbyLocked: false,
      },
    };

    const matchRedis: MatchRedisStore = {
      saveMatchSnapshot: async () => {},
      getQuizCache: async () => ({
        quizId: "quiz-1",
        quizTitle: "Auto Quiz",
        matchCode: "654321",
        questions: [
          {
            id: "q1",
            quizId: "quiz-1",
            orderIndex: 0,
            type: "MCQ",
            prompt: "Auto?",
            imageUrl: null,
            options: ["A", "B", "C", "D"],
            correctAnswer: { kind: "OPTION_INDEX", index: 0 },
            durationSec: 30,
            basePoints: 1000,
            isPowerplay: false,
            explanation: "",
          },
        ],
      }),
      getMatchIdByCode: async () => matchId,
      getLiveState: async () => liveState,
      saveLiveState: async (_m, s, settings, startedAt) => {
        const v = (liveState?.phaseVersion ?? 0) + 1;
        liveState = { ...s, settings, phaseVersion: v, phaseStartedAtMs: startedAt };
        return v;
      },
      updateSettings: async () => {},
      upsertPlayer: async (_m, p) => {
        players.set(p.id, p);
      },
      getPlayer: async (_m, id) => players.get(id) ?? null,
      getAllPlayers: async () => Array.from(players.values()),
      getPlayerIdByRollKey: async () => playerId,
      setRollKey: async () => {},
      saveTeam: async () => {},
      getTeamByNormalizedName: async () => null,
      getTeamByJoinCode: async () => null,
      tryReserveTeamSlot: async () => "NOT_FOUND",
      releaseTeamSlot: async () => {},
      recordAnswerAtomic: async (_m, qIdx, pKey, entry) => {
        const map = answers.get(qIdx) ?? new Map<string, RecordedAnswerEntry>();
        if (map.has(pKey)) return false;
        map.set(pKey, entry);
        answers.set(qIdx, map);
        return true;
      },
      getAnswerStats: async () => ({ answeredCount: 1, totalPlayers: 1, distribution: {} }),
      getPlayerAnswer: async (_m, qIdx, pKey) => answers.get(qIdx)?.get(pKey) ?? null,
      getAllAnswersForQuestion: async (_m, qIdx) => answers.get(qIdx) ?? new Map(),
      markQuestionScored: async (_m, qIdx) => {
        if (scored.has(qIdx)) return false;
        scored.add(qIdx);
        return true;
      },
      saveRevealOutcomes: async () => {},
      getRevealOutcome: async () => null,
      savePowerUpState: async () => {},
      getPowerUpState: async () => null,
      appendAwardAnswerSummaries: async () => {},
      getAwardAnswerSummaries: async () => [],
      saveTakeoverRequest: async () => {},
      getTakeoverRequest: async () => null,
      deleteMatchKeys: async () => {},
      checkBadCodeRateLimit: async () => true,
    };

    const emitPhaseChanged = vi.fn();
    const emitReveal = vi.fn();

    const svc = createMatchService({
      matchRepo: {
        findActiveCodeExists: async () => false,
        createMatch: async () => {
          throw new Error("unused");
        },
        listMatches: async () => [],
        findMatchById: async () => null,
        findActiveMatchByCode: async () => null,
        getMatchResultsRaw: async () => null,
        updateMatchProgress: async () => {},
        updateMatchSettings: async () => {},
        deleteMatch: async () => true,
      },
      quizRepo: {
        listQuizzes: async () => [],
        findQuizDetail: async () => null,
        countQuizMatches: async () => 0,
        createQuiz: async () => {
          throw new Error("unused");
        },
        updateQuiz: async () => null,
        deleteQuiz: async () => true,
        duplicateQuiz: async () => null,
        addQuestion: async () => {
          throw new Error("unused");
        },
        bulkAddQuestions: async () => [],
        findQuestion: async () => null,
        updateQuestion: async () => null,
        deleteQuestion: async () => true,
        reorderQuestions: async () => [],
      },
      playerRepo: {
        findByRoll: async () => null,
        findById: async () => null,
        listTeamsByMatch: async () => [],
        findTeamByNormalizedName: async () => null,
        findTeamByJoinCode: async () => null,
        createTeam: async () => {
          throw new Error("unused");
        },
        listByMatch: async () => [],
        createPlayer: async () => {
          throw new Error("unused");
        },
        incrementSessionVersion: async () => 2,
        markKicked: async () => {},
      },
      matchRedis,
      leaderboardRedis: {
        syncAllScores: async () => {},
        getAllRankedEntries: async () => [],
        getTopAndPlayerRank: async () => ({ top10: [], yourRank: null }),
        getTeamLeaderboard: async () => [],
        deleteLeaderboardKeys: async () => {},
      },
      answerQueue: {
        enqueueBatch: async () => {},
        startWorker: async () => {},
        flushAndStop: async () => {},
      },
      broadcaster: {
        emitPhaseChanged,
        emitReveal,
        emitLeaderboard: vi.fn(),
        emitFinalPodium: vi.fn(),
        emitAdminAnswerStats: vi.fn(),
        emitStateSyncToMatch: vi.fn(),
      },
      logger: createLogger("silent"),
    });

    await svc.submitAnswer(matchId, playerId, {
      matchId,
      questionIdx: 0,
      answer: { kind: "OPTION_INDEX", index: 0 },
      bidAmount: 0,
      isRtmRetry: false,
    });

    // Advance 650ms -> auto-locks early; advance another 1050ms -> auto-reveals!
    await vi.advanceTimersByTimeAsync(650);
    expect(liveState?.status).toBe("LOCKED");

    await vi.advanceTimersByTimeAsync(1050);
    expect(liveState?.status).toBe("REVEAL");
    expect(emitReveal).toHaveBeenCalledTimes(1);

    svc.cleanupAllTimers();
    vi.useRealTimers();
  });
});
