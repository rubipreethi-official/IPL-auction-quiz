import crypto from "node:crypto";
import type {
  JoinMatchInput,
  JoinMatchResponse,
  LobbyPlayerJoinedPayload,
  PowerUpType,
  TakeoverRequestPayload,
  TakeoverStatusResponse,
} from "@ipl-quiz/shared";
import { AppError } from "../../infra/errors/app-error.js";
import type { MatchRepo } from "../match/match.repo.js";
import {
  defaultRemainingPowerUps,
  type MatchRedisStore,
  type RedisPlayerRecord,
  type RedisTeamRecord,
} from "../match/match.redis.js";
import { signPlayerToken } from "./player-token.js";
import type { PlayerRepo } from "./player.repo.js";
import { isOffensiveName } from "./profanity-filter.js";

export interface PlayerNotifier {
  notifyLobbyUpdated(matchId: string, payload: LobbyPlayerJoinedPayload): void;
  notifyTakeoverRequest(matchId: string, payload: TakeoverRequestPayload): void;
  notifyPlayerKicked(playerId: string, reason: string): void;
}

export interface PlayerServiceDeps {
  playerRepo: PlayerRepo;
  matchRepo: MatchRepo;
  matchRedis: MatchRedisStore;
  playerTokenSecret: string;
  notifier: PlayerNotifier;
}

export function buildRollKey(rollNumber: string, college: string): string {
  return `${college.trim().toUpperCase()}::${rollNumber.trim().toUpperCase()}`;
}

export function normalizeTeamName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

const TEAM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateTeamJoinCode(): string {
  let out = "";
  for (let i = 0; i < 4; i++) {
    out += TEAM_CODE_ALPHABET[crypto.randomInt(0, TEAM_CODE_ALPHABET.length)];
  }
  return out;
}

export function createPlayerService(deps: PlayerServiceDeps) {
  const { playerRepo, matchRepo, matchRedis, playerTokenSecret, notifier } = deps;

  async function ensureMatchLoadedByCode(code: string) {
    const cachedId = await matchRedis.getMatchIdByCode(code);
    if (cachedId) {
      const state = await matchRedis.getLiveState(cachedId);
      const quiz = await matchRedis.getQuizCache(cachedId);
      if (state && quiz) {
        return { matchId: cachedId, state, quiz };
      }
    }

    const dbMatch = await matchRepo.findActiveMatchByCode(code);
    if (!dbMatch) return null;

    await matchRedis.saveMatchSnapshot(
      dbMatch.id,
      {
        quizId: dbMatch.quizId,
        quizTitle: dbMatch.quizTitle,
        matchCode: dbMatch.code,
        questions: dbMatch.questions,
      },
      {
        status: dbMatch.status,
        prevStatus: null,
        questionIdx: dbMatch.currentQuestionIdx,
        phaseEndsAtMs: null,
        pausedRemainingMs: null,
      },
      dbMatch.settings,
    );

    const [existingTeams, existingPlayers] = await Promise.all([
      playerRepo.listTeamsByMatch(dbMatch.id),
      playerRepo.listByMatch(dbMatch.id),
    ]);

    for (const t of existingTeams) {
      await matchRedis.saveTeam(dbMatch.id, t);
    }

    for (const p of existingPlayers) {
      const remaining = defaultRemainingPowerUps(dbMatch.settings).filter(
        (pu) => !p.powerUpsUsed.includes(pu),
      );
      await matchRedis.upsertPlayer(dbMatch.id, {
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
      });
      await matchRedis.setRollKey(dbMatch.id, buildRollKey(p.rollNumber, p.college), p.id);
    }

    const state = await matchRedis.getLiveState(dbMatch.id);
    const quiz = await matchRedis.getQuizCache(dbMatch.id);
    if (!state || !quiz) return null;
    return { matchId: dbMatch.id, state, quiz };
  }

  async function broadcastLobbySnapshot(matchId: string) {
    const players = await matchRedis.getAllPlayers(matchId);
    const activePlayers = players.filter((p) => !p.kicked);
    notifier.notifyLobbyUpdated(matchId, {
      matchId,
      playerCount: activePlayers.length,
      players: activePlayers.map((p) => ({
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
        powerUpsRemaining: p.powerUpsRemaining,
        totalScore: p.totalScore,
        currentStreak: p.currentStreak,
      })),
    });
  }

  async function allocateUniqueTeamJoinCode(matchId: string): Promise<string> {
    for (let i = 0; i < 15; i++) {
      const code = generateTeamJoinCode();
      const cached = await matchRedis.getTeamByJoinCode(matchId, code);
      if (cached) continue;
      const inDb = await playerRepo.findTeamByJoinCode(matchId, code);
      if (!inDb) return code;
    }
    throw new AppError("INTERNAL_ERROR", "Unable to generate unique team code.", 500);
  }

  return {
    async joinMatch(input: JoinMatchInput, fingerprint: string): Promise<JoinMatchResponse> {
      if (isOffensiveName(input.name) || isOffensiveName(input.college)) {
        throw new AppError(
          "OFFENSIVE_NAME",
          "Please choose a respectful display name and college tag.",
          400,
        );
      }
      if (input.teamAction === "CREATE") {
        if (isOffensiveName(input.teamName)) {
          throw new AppError(
            "OFFENSIVE_NAME",
            "Please choose a respectful team name.",
            400,
          );
        }
        for (const member of input.teamMembers ?? []) {
          if (isOffensiveName(member)) {
            throw new AppError(
              "OFFENSIVE_NAME",
              "Please choose respectful team member names.",
              400,
            );
          }
        }
      }

      const loaded = await ensureMatchLoadedByCode(input.matchCode);
      if (!loaded) {
        const allowed = await matchRedis.checkBadCodeRateLimit(fingerprint);
        if (!allowed) {
          throw new AppError(
            "RATE_LIMITED",
            "Too many invalid match code attempts. Wait a few minutes.",
            429,
          );
        }
        throw new AppError("NOT_FOUND", "No active match found for that 6-digit code.", 404);
      }

      const { matchId, state, quiz } = loaded;
      const normRoll = input.rollNumber.trim().toUpperCase();
      const normCollege = input.college.trim().toUpperCase();
      const rollKey = buildRollKey(normRoll, normCollege);

      // Check if roll number already exists (possible 2nd device takeover attempt)
      let existingPlayerId = await matchRedis.getPlayerIdByRollKey(matchId, rollKey);
      if (!existingPlayerId) {
        const dbExisting = await playerRepo.findByRoll(matchId, normRoll, normCollege);
        if (dbExisting) {
          existingPlayerId = dbExisting.id;
        }
      }

      if (existingPlayerId) {
        let existing = await matchRedis.getPlayer(matchId, existingPlayerId);
        if (!existing) {
          const dbExisting = await playerRepo.findById(existingPlayerId);
          if (dbExisting) {
            existing = {
              id: dbExisting.id,
              name: dbExisting.name,
              rollNumber: dbExisting.rollNumber,
              college: dbExisting.college,
              teamId: dbExisting.teamId,
              teamDbId: dbExisting.teamDbId,
              teamName: dbExisting.teamName,
              teamMembers: dbExisting.teamMembers,
              teamJoinCode: dbExisting.teamJoinCode,
              avatarId: dbExisting.avatarId,
              purseRemaining: dbExisting.purseRemaining,
              powerUpsRemaining: defaultRemainingPowerUps(state.settings).filter(
                (pu) => !dbExisting.powerUpsUsed.includes(pu),
              ),
              totalScore: dbExisting.totalScore,
              currentStreak: dbExisting.currentStreak,
              sessionVersion: dbExisting.sessionVersion,
              kicked: dbExisting.kicked,
              totalResponseMs: dbExisting.totalResponseMs,
              lastQuestionTimeMs: null,
              questionsElapsed: state.questionIdx,
              bestStreak: dbExisting.bestStreak,
            };
            await matchRedis.upsertPlayer(matchId, existing);
          }
        }

        if (existing?.kicked) {
          throw new AppError("FORBIDDEN", "You have been removed from this match by the host.", 403);
        }

        if (existing) {
          const requestId = crypto.randomUUID();
          const requestedAtMs = Date.now();
          await matchRedis.saveTakeoverRequest({
            requestId,
            matchId,
            playerId: existing.id,
            rollNumber: existing.rollNumber,
            college: existing.college,
            existingName: existing.name,
            requestedAtMs,
            status: "PENDING",
          });

          notifier.notifyTakeoverRequest(matchId, {
            requestId,
            matchId,
            rollNumber: existing.rollNumber,
            college: existing.college,
            existingName: existing.name,
            requestedAtMs,
          });

          return {
            status: "TAKEOVER_PENDING",
            matchId,
            requestId,
            message:
              "This roll number is already active on another device. Waiting for host approval.",
          };
        }
      }

      if (state.settings.lobbyLocked) {
        throw new AppError("MATCH_LOCKED", "The host has locked the lobby.", 403);
      }
      if (state.status !== "LOBBY") {
        throw new AppError(
          "MATCH_NOT_JOINABLE",
          "This match has already started and is no longer accepting new players.",
          409,
        );
      }

      const resolvedTeamMembers =
        input.teamAction === "CREATE" && input.teamMembers && input.teamMembers.length > 0
          ? input.teamMembers.map((m) => m.trim().replace(/\s+/g, " "))
          : [input.name.trim()];

      const maxTeamSize = 1; // Strictly 1 device per team; team holds 1-4 member names
      let resolvedTeamDbId: string | null = null;
      let resolvedTeamId = "deccan-mavericks";
      let resolvedTeamName = "";
      let resolvedTeamJoinCode = "";
      let reservedTeamSlotId: string | null = null;

      if (input.teamAction === "CREATE") {
        const cleanTeamName = input.teamName.trim().replace(/\s+/g, " ");
        const normName = normalizeTeamName(cleanTeamName);

        const existingRedis = await matchRedis.getTeamByNormalizedName(matchId, normName);
        if (existingRedis) {
          throw new AppError(
            "TEAM_NAME_TAKEN",
            `Team name "${existingRedis.name}" already exists in this match. Pick a different name or join it using its Team Code.`,
            409,
          );
        }
        const existingDb = await playerRepo.findTeamByNormalizedName(matchId, normName);
        if (existingDb) {
          await matchRedis.saveTeam(matchId, existingDb);
          throw new AppError(
            "TEAM_NAME_TAKEN",
            `Team name "${existingDb.name}" already exists in this match. Pick a different name or join it using its Team Code.`,
            409,
          );
        }

        const joinCode = await allocateUniqueTeamJoinCode(matchId);
        let createdTeam: RedisTeamRecord;
        try {
          const dbTeam = await playerRepo.createTeam({
            matchId,
            name: cleanTeamName,
            normalizedName: normName,
            joinCode,
            badgeId: input.teamId,
          });
          createdTeam = { ...dbTeam, memberCount: 1 };
        } catch (err) {
          const code = (err as { code?: string }).code;
          if (code === "P2002") {
            throw new AppError(
              "TEAM_NAME_TAKEN",
              `Team name "${cleanTeamName}" already exists in this match.`,
              409,
            );
          }
          throw err;
        }

        await matchRedis.saveTeam(matchId, createdTeam);
        resolvedTeamDbId = createdTeam.id;
        resolvedTeamId = createdTeam.badgeId;
        resolvedTeamName = createdTeam.name;
        resolvedTeamJoinCode = createdTeam.joinCode;
      } else if (input.teamAction === "JOIN") {
        const cleanCode = input.teamJoinCode.trim().toUpperCase();
        let team = await matchRedis.getTeamByJoinCode(matchId, cleanCode);
        if (!team) {
          const dbTeam = await playerRepo.findTeamByJoinCode(matchId, cleanCode);
          if (dbTeam) {
            await matchRedis.saveTeam(matchId, dbTeam);
            team = dbTeam;
          }
        }
        if (!team) {
          throw new AppError(
            "TEAM_NOT_FOUND",
            `No team with code "${cleanCode}" exists in this match.`,
            404,
          );
        }

        const slotStatus = await matchRedis.tryReserveTeamSlot(matchId, team.id, maxTeamSize);
        if (slotStatus === "FULL") {
          throw new AppError(
            "TEAM_FULL",
            `Team "${team.name}" already has the maximum of ${maxTeamSize} members.`,
            409,
          );
        }
        if (slotStatus === "NOT_FOUND") {
          throw new AppError("TEAM_NOT_FOUND", "Team not found in this match.", 404);
        }

        reservedTeamSlotId = team.id;
        resolvedTeamDbId = team.id;
        resolvedTeamId = team.badgeId;
        resolvedTeamName = team.name;
        resolvedTeamJoinCode = team.joinCode;
      } else {
        // SOLO mode (only allowed when enableTeamMode is disabled)
        if (state.settings.enableTeamMode) {
          throw new AppError(
            "VALIDATION_ERROR",
            "Team Mode is active: please create a team or join an existing team with its code.",
            400,
          );
        }
        resolvedTeamId = input.teamId;
        resolvedTeamName = input.name.trim();
      }

      const startingPurse = state.settings.enablePurse ? state.settings.startingPurse : 0;
      let created;
      try {
        created = await playerRepo.createPlayer({
          matchId,
          teamDbId: resolvedTeamDbId,
          rollNumber: normRoll,
          college: normCollege,
          name: input.name.trim(),
          teamId: resolvedTeamId,
          teamName: resolvedTeamName,
          teamMembers: resolvedTeamMembers,
          teamJoinCode: resolvedTeamJoinCode,
          avatarId: input.avatarId,
          purseRemaining: startingPurse,
        });
      } catch (err) {
        if (reservedTeamSlotId) {
          await matchRedis.releaseTeamSlot(matchId, reservedTeamSlotId);
        }
        throw err;
      }

      const powerUpsRemaining: PowerUpType[] = defaultRemainingPowerUps(state.settings);
      const redisRecord: RedisPlayerRecord = {
        id: created.id,
        name: created.name,
        rollNumber: created.rollNumber,
        college: created.college,
        teamId: created.teamId,
        teamDbId: created.teamDbId,
        teamName: created.teamName,
        teamMembers: created.teamMembers,
        teamJoinCode: created.teamJoinCode,
        avatarId: created.avatarId,
        purseRemaining: created.purseRemaining,
        powerUpsRemaining,
        totalScore: 0,
        currentStreak: 0,
        sessionVersion: created.sessionVersion,
        kicked: false,
        totalResponseMs: 0,
        lastQuestionTimeMs: null,
        questionsElapsed: 0,
        bestStreak: 0,
      };

      await Promise.all([
        matchRedis.upsertPlayer(matchId, redisRecord),
        matchRedis.setRollKey(matchId, rollKey, created.id),
      ]);

      await broadcastLobbySnapshot(matchId);

      const rejoinToken = signPlayerToken(
        {
          playerId: created.id,
          matchId,
          sessionVersion: created.sessionVersion,
        },
        playerTokenSecret,
      );

      return {
        status: "JOINED",
        matchId,
        matchCode: quiz.matchCode,
        rejoinToken,
        playerId: created.id,
        teamName: created.teamName,
        teamJoinCode: created.teamJoinCode,
        teamMembers: created.teamMembers,
      };
    },

    async getTakeoverStatus(matchId: string, requestId: string): Promise<TakeoverStatusResponse> {
      const req = await matchRedis.getTakeoverRequest(matchId, requestId);
      if (!req) return { status: "EXPIRED" };
      if (req.status === "PENDING") return { status: "PENDING" };
      if (req.status === "REJECTED") return { status: "REJECTED" };

      const quiz = await matchRedis.getQuizCache(matchId);
      return {
        status: "APPROVED",
        matchId,
        matchCode: quiz?.matchCode ?? "",
        rejoinToken: req.rejoinToken ?? "",
        playerId: req.playerId,
      };
    },

    async resolveTakeover(matchId: string, requestId: string, approve: boolean) {
      const req = await matchRedis.getTakeoverRequest(matchId, requestId);
      if (!req) {
        throw new AppError("NOT_FOUND", "Takeover request expired or not found.", 404);
      }

      if (!approve) {
        await matchRedis.saveTakeoverRequest({ ...req, status: "REJECTED" });
        return;
      }

      const newVersion = await playerRepo.incrementSessionVersion(req.playerId);
      const existing = await matchRedis.getPlayer(matchId, req.playerId);
      if (existing) {
        await matchRedis.upsertPlayer(matchId, { ...existing, sessionVersion: newVersion });
      }

      notifier.notifyPlayerKicked(
        req.playerId,
        "Your session was transferred to a new device by the host.",
      );

      const rejoinToken = signPlayerToken(
        {
          playerId: req.playerId,
          matchId,
          sessionVersion: newVersion,
        },
        playerTokenSecret,
      );

      await matchRedis.saveTakeoverRequest({
        ...req,
        status: "APPROVED",
        rejoinToken,
      });
    },

    async kickPlayer(matchId: string, playerId: string) {
      await playerRepo.markKicked(playerId, true);
      const existing = await matchRedis.getPlayer(matchId, playerId);
      if (existing) {
        await matchRedis.upsertPlayer(matchId, { ...existing, kicked: true });
        if (existing.teamDbId) {
          await matchRedis.releaseTeamSlot(matchId, existing.teamDbId);
        }
      }
      notifier.notifyPlayerKicked(playerId, "You were removed from the match by the host.");
      await broadcastLobbySnapshot(matchId);
    },

    async broadcastLobbySnapshot(matchId: string) {
      await broadcastLobbySnapshot(matchId);
    },
  };
}

export type PlayerService = ReturnType<typeof createPlayerService>;
