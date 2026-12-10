import { describe, expect, it, vi } from "vitest";
import { FICTIONAL_TEAMS } from "@ipl-quiz/shared";
import type {
  MatchRedisStore,
  RedisPlayerRecord,
  RedisTakeoverRequest,
  RedisTeamRecord,
} from "../match/match.redis.js";
import type { MatchRepo } from "../match/match.repo.js";
import { verifyPlayerToken } from "./player-token.js";
import type { PlayerRepo, TeamDbRecord } from "./player.repo.js";
import { createPlayerService } from "./player.service.js";
import { isOffensiveName } from "./profanity-filter.js";

describe("profanity filter", () => {
  it("blocks offensive names including basic leetspeak", () => {
    expect(isOffensiveName("Aarav Sharma")).toBe(false);
    expect(isOffensiveName("f*ck1ng_bot")).toBe(true);
    expect(isOffensiveName("a55h0le")).toBe(true);
  });
});

describe("player join, custom teams (max 4), and takeover approval", () => {
  const secret = "test-player-token-secret-32-chars-min";
  const matchId = "11111111-1111-4111-8111-111111111111";

  function makeStores() {
    const players = new Map<string, RedisPlayerRecord>();
    const rolls = new Map<string, string>();
    const takeovers = new Map<string, RedisTakeoverRequest>();
    const teamsById = new Map<string, RedisTeamRecord>();
    const teamsByNormName = new Map<string, string>();
    const teamsByCode = new Map<string, string>();
    let playerSeq = 1;
    let teamSeq = 1;

    const matchRedis: MatchRedisStore = {
      saveMatchSnapshot: async () => {},
      getQuizCache: async () => ({
        quizId: "q1",
        quizTitle: "Demo Quiz",
        matchCode: "482910",
        questions: [],
      }),
      getMatchIdByCode: async (code) => (code === "482910" ? matchId : null),
      getLiveState: async () => ({
        status: "LOBBY",
        prevStatus: null,
        questionIdx: 0,
        phaseEndsAtMs: null,
        pausedRemainingMs: null,
        phaseStartedAtMs: Date.now(),
        phaseVersion: 1,
        settings: {
          enablePurse: true,
          startingPurse: 1000,
          enablePowerUps: true,
          enablePowerplay: true,
          enableHammer: true,
          enableTeamMode: true,
          autoAdvance: true,
          maxTeamSize: 1,
          lobbyLocked: false,
        },
      }),
      saveLiveState: async () => 2,
      updateSettings: async () => {},
      upsertPlayer: async (_m, p) => {
        players.set(p.id, p);
      },
      getPlayer: async (_m, id) => players.get(id) ?? null,
      getAllPlayers: async () => Array.from(players.values()),
      getPlayerIdByRollKey: async (_m, k) => rolls.get(k) ?? null,
      setRollKey: async (_m, k, id) => {
        rolls.set(k, id);
      },
      saveTeam: async (_m, t) => {
        teamsById.set(t.id, t);
        teamsByNormName.set(t.normalizedName, t.id);
        teamsByCode.set(t.joinCode, t.id);
      },
      getTeamByNormalizedName: async (_m, norm) => {
        const id = teamsByNormName.get(norm);
        return id ? (teamsById.get(id) ?? null) : null;
      },
      getTeamByJoinCode: async (_m, code) => {
        const id = teamsByCode.get(code);
        return id ? (teamsById.get(id) ?? null) : null;
      },
      tryReserveTeamSlot: async (_m, tId, maxSize) => {
        const t = teamsById.get(tId);
        if (!t) return "NOT_FOUND";
        if (t.memberCount >= maxSize) return "FULL";
        t.memberCount += 1;
        return "OK";
      },
      releaseTeamSlot: async (_m, tId) => {
        const t = teamsById.get(tId);
        if (t) t.memberCount = Math.max(0, t.memberCount - 1);
      },
      recordAnswerAtomic: async () => true,
      getAnswerStats: async () => ({
        answeredCount: 0,
        totalPlayers: players.size,
        distribution: {},
      }),
      getPlayerAnswer: async () => null,
      getAllAnswersForQuestion: async () => new Map(),
      markQuestionScored: async () => true,
      saveRevealOutcomes: async () => {},
      getRevealOutcome: async () => null,
      savePowerUpState: async () => {},
      getPowerUpState: async () => null,
      appendAwardAnswerSummaries: async () => {},
      getAwardAnswerSummaries: async () => [],
      saveTakeoverRequest: async (req) => {
        takeovers.set(req.requestId, req);
      },
      getTakeoverRequest: async (_m, id) => takeovers.get(id) ?? null,
      deleteMatchKeys: async () => {},
      checkBadCodeRateLimit: async () => true,
    };

    const dbTeams = new Map<string, TeamDbRecord>();
    const playerRepo: PlayerRepo = {
      findByRoll: async () => null,
      findById: async () => null,
      listByMatch: async () => [],
      listTeamsByMatch: async () => Array.from(dbTeams.values()),
      findTeamByNormalizedName: async (_m, norm) =>
        Array.from(dbTeams.values()).find((t) => t.normalizedName === norm) ?? null,
      findTeamByJoinCode: async (_m, code) =>
        Array.from(dbTeams.values()).find((t) => t.joinCode === code) ?? null,
      createTeam: async (input) => {
        const t: TeamDbRecord = {
          id: `team-${teamSeq++}`,
          matchId: input.matchId,
          name: input.name,
          normalizedName: input.normalizedName,
          joinCode: input.joinCode,
          badgeId: input.badgeId,
          memberCount: 0,
        };
        dbTeams.set(t.id, t);
        return t;
      },
      createPlayer: async (input) => ({
        id: `player-${playerSeq++}`,
        matchId: input.matchId,
        teamDbId: input.teamDbId,
        rollNumber: input.rollNumber,
        college: input.college,
        name: input.name,
        teamId: input.teamId,
        teamName: input.teamName,
        teamMembers: input.teamMembers,
        teamJoinCode: input.teamJoinCode,
        avatarId: input.avatarId,
        purseRemaining: input.purseRemaining,
        powerUpsUsed: [],
        totalScore: 0,
        totalResponseMs: 0,
        currentStreak: 0,
        bestStreak: 0,
        sessionVersion: 1,
        kicked: false,
      }),
      incrementSessionVersion: async () => 2,
      markKicked: async () => {},
    };

    const matchRepo: MatchRepo = {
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
    };

    return { matchRedis, playerRepo, matchRepo };
  }

  it("blocks duplicate team names in the same match and enforces 1 player per team", async () => {
    const { matchRedis, playerRepo, matchRepo } = makeStores();
    const svc = createPlayerService({
      playerRepo,
      matchRepo,
      matchRedis,
      playerTokenSecret: secret,
      notifier: {
        notifyLobbyUpdated: vi.fn(),
        notifyTakeoverRequest: vi.fn(),
        notifyPlayerKicked: vi.fn(),
      },
    });

    // 1 device creates "PSG Blasters" with 3 team members
    const p1 = await svc.joinMatch(
      {
        matchCode: "482910",
        name: "Aarav",
        rollNumber: "101",
        college: "PSG",
        teamAction: "CREATE",
        teamName: "PSG Blasters",
        teamMembers: ["Aarav", "Diya", "Karthik"],
        teamId: FICTIONAL_TEAMS[0]!.id,
        avatarId: "slugger",
      },
      "fp1",
    );
    expect(p1.status).toBe("JOINED");
    if (p1.status !== "JOINED") throw new Error("Expected JOINED");
    expect(p1.teamName).toBe("PSG Blasters");
    expect(p1.teamMembers).toEqual(["Aarav", "Diya", "Karthik"]);
    expect(p1.teamJoinCode).toHaveLength(4);

    // Another student tries to create "psg  blasters" -> TEAM_NAME_TAKEN
    await expect(
      svc.joinMatch(
        {
          matchCode: "482910",
          name: "Rival",
          rollNumber: "201",
          college: "CIT",
          teamAction: "CREATE",
          teamName: "psg  blasters",
          teamId: FICTIONAL_TEAMS[1]!.id,
          avatarId: "yorker",
        },
        "fp2",
      ),
    ).rejects.toMatchObject({ code: "TEAM_NAME_TAKEN", statusCode: 409 });

    // 2nd member trying to join same team when maxTeamSize=1 -> TEAM_FULL
    await expect(
      svc.joinMatch(
        {
          matchCode: "482910",
          name: "Member 2",
          rollNumber: "102",
          college: "PSG",
          teamAction: "JOIN",
          teamJoinCode: p1.teamJoinCode,
          avatarId: "slugger",
        },
        "fp-2",
      ),
    ).rejects.toMatchObject({ code: "TEAM_FULL", statusCode: 409 });
  });

  it("blocks second device takeover for same roll until host approves", async () => {
    const { matchRedis, playerRepo, matchRepo } = makeStores();
    const notifyLobbyUpdated = vi.fn();
    const notifyTakeoverRequest = vi.fn();
    const notifyPlayerKicked = vi.fn();

    const svc = createPlayerService({
      playerRepo,
      matchRepo,
      matchRedis,
      playerTokenSecret: secret,
      notifier: { notifyLobbyUpdated, notifyTakeoverRequest, notifyPlayerKicked },
    });

    const first = await svc.joinMatch(
      {
        matchCode: "482910",
        name: "Riya Verma",
        rollNumber: "21CS007",
        college: "NIT",
        teamAction: "CREATE",
        teamName: "NIT Titans",
        teamId: FICTIONAL_TEAMS[0]!.id,
        avatarId: "slugger",
      },
      "fp1",
    );

    expect(first.status).toBe("JOINED");
    if (first.status !== "JOINED") throw new Error("Expected JOINED");
    const parsed = verifyPlayerToken(first.rejoinToken, secret);
    expect(parsed?.playerId).toBe(first.playerId);
    expect(parsed?.sessionVersion).toBe(1);

    const second = await svc.joinMatch(
      {
        matchCode: "482910",
        name: "Riya Verma",
        rollNumber: "21CS007",
        college: "NIT",
        teamAction: "CREATE",
        teamName: "NIT Titans 2",
        teamId: FICTIONAL_TEAMS[0]!.id,
        avatarId: "slugger",
      },
      "fp2",
    );
    expect(second.status).toBe("TAKEOVER_PENDING");
    if (second.status !== "TAKEOVER_PENDING") throw new Error("Expected TAKEOVER_PENDING");

    await svc.resolveTakeover(matchId, second.requestId, true);
    expect(notifyPlayerKicked).toHaveBeenCalledTimes(1);
    const status = await svc.getTakeoverStatus(matchId, second.requestId);
    expect(status.status).toBe("APPROVED");
    if (status.status !== "APPROVED") throw new Error("Expected APPROVED");
    expect(verifyPlayerToken(status.rejoinToken, secret)?.sessionVersion).toBe(2);
  });
});
