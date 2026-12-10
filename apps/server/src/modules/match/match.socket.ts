import { Server as SocketIOServer, type Socket } from "socket.io";
import { ZodError } from "zod";
import {
  SOCKET_EVENTS,
  approveTakeoverSchema,
  kickPlayerSchema,
  lobbyLockSchema,
  matchTransitionSchema,
  resyncMatchSchema,
  submitAnswerSchema,
  usePowerUpSchema,
  type ClientToServerEvents,
  type LobbyPlayerJoinedPayload,
  type ServerToClientEvents,
  type TakeoverRequestPayload,
} from "@ipl-quiz/shared";
import { AppError } from "../../infra/errors/app-error.js";
import type { AppLogger } from "../../infra/logger/index.js";
import { ADMIN_SESSION_COOKIE, type AuthService } from "../auth/auth.service.js";
import { verifyPlayerToken } from "../player/player-token.js";
import type { PlayerNotifier, PlayerService } from "../player/player.service.js";
import type { MatchRedisStore } from "./match.redis.js";
import type { MatchBroadcaster, MatchService } from "./match.service.js";

type SocketRole = "admin" | "player" | "projector";

interface SocketSessionData {
  role: SocketRole;
  matchId: string;
  adminId?: string;
  playerId?: string;
}

function parseCookiesHeader(rawCookie: string | undefined): Record<string, string> {
  if (!rawCookie) return {};
  const result: Record<string, string> = {};
  for (const part of rawCookie.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      result[key] = decodeURIComponent(val);
    }
  }
  return result;
}

function matchRoom(matchId: string) {
  return `match:${matchId}`;
}
function adminRoom(matchId: string) {
  return `match:${matchId}:admin`;
}
function projectorRoom(matchId: string) {
  return `match:${matchId}:projector`;
}
function playerRoom(playerId: string) {
  return `player:${playerId}`;
}

export function createSocketBroadcaster(
  getIo: () => SocketIOServer<ClientToServerEvents, ServerToClientEvents> | null,
): MatchBroadcaster & PlayerNotifier {
  return {
    emitPhaseChanged(matchId, payload) {
      getIo()?.to(matchRoom(matchId)).emit(SOCKET_EVENTS.MATCH_PHASE_CHANGED, payload);
    },
    emitReveal(matchId, payload, playerOutcomes) {
      const io = getIo();
      if (!io) return;
      io.to(adminRoom(matchId)).to(projectorRoom(matchId)).emit(SOCKET_EVENTS.MATCH_REVEAL, payload);
      if (playerOutcomes) {
        for (const [playerId, playerOutcome] of playerOutcomes.entries()) {
          io.to(playerRoom(playerId)).emit(SOCKET_EVENTS.MATCH_REVEAL, {
            ...payload,
            playerOutcome,
          });
        }
      } else {
        io.to(matchRoom(matchId)).emit(SOCKET_EVENTS.MATCH_REVEAL, payload);
      }
    },
    emitLeaderboard(matchId, payload, perPlayerRanks) {
      const io = getIo();
      if (!io) return;
      io.to(adminRoom(matchId))
        .to(projectorRoom(matchId))
        .emit(SOCKET_EVENTS.MATCH_LEADERBOARD, payload);
      if (perPlayerRanks) {
        for (const [playerId, yourRank] of perPlayerRanks.entries()) {
          io.to(playerRoom(playerId)).emit(SOCKET_EVENTS.MATCH_LEADERBOARD, {
            ...payload,
            yourRank,
          });
        }
      }
    },
    emitFinalPodium(matchId, payload, perPlayerRanks) {
      const io = getIo();
      if (!io) return;
      io.to(adminRoom(matchId))
        .to(projectorRoom(matchId))
        .emit(SOCKET_EVENTS.MATCH_FINAL_PODIUM, payload);
      if (perPlayerRanks) {
        for (const [playerId, yourRank] of perPlayerRanks.entries()) {
          io.to(playerRoom(playerId)).emit(SOCKET_EVENTS.MATCH_FINAL_PODIUM, {
            ...payload,
            yourRank,
          });
        }
      }
    },
    emitAdminAnswerStats(matchId, payload) {
      const io = getIo();
      if (!io) return;
      io.to(adminRoom(matchId)).to(projectorRoom(matchId)).emit(
        SOCKET_EVENTS.ADMIN_ANSWER_STATS,
        payload,
      );
    },
    emitStateSyncToMatch(matchId, payload) {
      getIo()?.to(matchRoom(matchId)).emit(SOCKET_EVENTS.MATCH_STATE_SYNC, {
        ...payload,
        yourPlayer: null,
        yourRank: null,
      });
    },
    notifyLobbyUpdated(matchId: string, payload: LobbyPlayerJoinedPayload) {
      const io = getIo();
      if (!io) return;
      io.to(adminRoom(matchId)).to(projectorRoom(matchId)).emit(
        SOCKET_EVENTS.LOBBY_PLAYER_JOINED,
        payload,
      );
    },
    notifyTakeoverRequest(matchId: string, payload: TakeoverRequestPayload) {
      getIo()?.to(adminRoom(matchId)).emit(SOCKET_EVENTS.ADMIN_TAKEOVER_REQUEST, payload);
    },
    notifyPlayerKicked(playerId: string, reason: string) {
      const io = getIo();
      if (!io) return;
      io.to(playerRoom(playerId)).emit(SOCKET_EVENTS.PLAYER_KICKED, { reason });
      io.in(playerRoom(playerId)).disconnectSockets(true);
    },
  };
}

export interface RegisterMatchSocketDeps {
  io: SocketIOServer<ClientToServerEvents, ServerToClientEvents>;
  authService: AuthService;
  playerTokenSecret: string;
  matchRedis: MatchRedisStore;
  matchService: MatchService;
  playerService: PlayerService;
  logger: AppLogger;
}

export function registerMatchSocketHandlers(deps: RegisterMatchSocketDeps) {
  const { io, authService, playerTokenSecret, matchRedis, matchService, playerService, logger } =
    deps;

  function emitSocketError(
    socket: Socket<ClientToServerEvents, ServerToClientEvents>,
    err: unknown,
  ) {
    if (err instanceof AppError) {
      socket.emit(SOCKET_EVENTS.ERROR, { code: err.code, message: err.message, details: err.details });
      return;
    }
    if (err instanceof ZodError) {
      socket.emit(SOCKET_EVENTS.ERROR, {
        code: "VALIDATION_ERROR",
        message: "Invalid socket payload.",
        details: err.issues,
      });
      return;
    }
    logger.error({ err, socketId: socket.id }, "Unhandled socket error");
    socket.emit(SOCKET_EVENTS.ERROR, {
      code: "INTERNAL_ERROR",
      message: "Unexpected realtime error.",
    });
  }

  io.use(async (socket, next) => {
    try {
      const auth = socket.handshake.auth as {
        role?: string;
        matchId?: string;
        matchCode?: string;
        rejoinToken?: string;
      };
      const role = auth?.role;

      if (role === "admin") {
        if (!auth.matchId) {
          next(new Error("UNAUTHORIZED"));
          return;
        }
        const cookies = parseCookiesHeader(socket.handshake.headers.cookie);
        const admin = await authService.verifySession(cookies[ADMIN_SESSION_COOKIE]);
        if (!admin) {
          next(new Error("UNAUTHORIZED"));
          return;
        }
        (socket.data as SocketSessionData) = {
          role: "admin",
          matchId: auth.matchId,
          adminId: admin.id,
        };
        next();
        return;
      }

      if (role === "player") {
        if (!auth.rejoinToken) {
          next(new Error("UNAUTHORIZED"));
          return;
        }
        const tokenData = verifyPlayerToken(auth.rejoinToken, playerTokenSecret);
        if (!tokenData) {
          next(new Error("UNAUTHORIZED"));
          return;
        }
        const player = await matchRedis.getPlayer(tokenData.matchId, tokenData.playerId);
        if (player && (player.kicked || player.sessionVersion !== tokenData.sessionVersion)) {
          next(new Error("SESSION_REPLACED"));
          return;
        }
        (socket.data as SocketSessionData) = {
          role: "player",
          matchId: tokenData.matchId,
          playerId: tokenData.playerId,
        };
        next();
        return;
      }

      if (role === "projector" && auth.matchCode && /^\d{6}$/.test(auth.matchCode)) {
        const publicInfo = await matchService.getPublicMatchByCode(auth.matchCode);
        (socket.data as SocketSessionData) = {
          role: "projector",
          matchId: publicInfo.matchId,
        };
        next();
        return;
      }

      next(new Error("UNAUTHORIZED"));
    } catch {
      next(new Error("UNAUTHORIZED"));
    }
  });

  io.on("connection", async (socket) => {
    const session = socket.data as SocketSessionData;
    const { role, matchId, playerId } = session;
    const sockLog = logger.child({ matchId, playerId: playerId ?? null, role, socketId: socket.id });

    // Per-socket sliding burst limiter (blocks spam loops without affecting shared-IP students)
    let eventCount = 0;
    let windowStart = Date.now();
    const checkSocketBurst = (): boolean => {
      const now = Date.now();
      if (now - windowStart > 5000) {
        windowStart = now;
        eventCount = 0;
      }
      eventCount += 1;
      if (eventCount > 25) {
        sockLog.warn("Socket event burst rate limit exceeded");
        socket.emit(SOCKET_EVENTS.ERROR, {
          code: "RATE_LIMITED",
          message: "Slow down — too many actions in a short time.",
        });
        return false;
      }
      return true;
    };

    await socket.join(matchRoom(matchId));
    if (role === "admin") {
      await socket.join(adminRoom(matchId));
    } else if (role === "projector") {
      await socket.join(projectorRoom(matchId));
    } else if (role === "player" && playerId) {
      await socket.join(playerRoom(playerId));
    }

    try {
      const sync = await matchService.buildStateSync(matchId, playerId);
      socket.emit(SOCKET_EVENTS.MATCH_STATE_SYNC, sync);
      if (sync.status === "REVEAL") {
        const revealPayload = await matchService.getRevealSnapshotForPlayer(
          matchId,
          sync.questionIdx,
          playerId,
        );
        if (revealPayload) {
          socket.emit(SOCKET_EVENTS.MATCH_REVEAL, revealPayload);
        }
      } else if (sync.status === "FINAL_PODIUM") {
        const podiumPayload = await matchService.getPodiumSnapshotForPlayer(matchId, playerId);
        socket.emit(SOCKET_EVENTS.MATCH_FINAL_PODIUM, podiumPayload);
      }
      if (role === "admin" || role === "projector") {
        await playerService.broadcastLobbySnapshot(matchId);
        const stats = await matchService.getAnswerStats(matchId, sync.questionIdx);
        socket.emit(SOCKET_EVENTS.ADMIN_ANSWER_STATS, {
          questionIdx: sync.questionIdx,
          answeredCount: stats.answeredCount,
          totalPlayers: stats.totalPlayers,
          distribution: stats.distribution,
        });
      }
    } catch (err) {
      emitSocketError(socket, err);
    }

    socket.on(SOCKET_EVENTS.MATCH_RESYNC, async (rawPayload) => {
      if (!checkSocketBurst()) return;
      try {
        const payload = resyncMatchSchema.parse(rawPayload);
        if (payload.matchId !== matchId) {
          throw new AppError("FORBIDDEN", "Match mismatch on resync.", 403);
        }
        const sync = await matchService.buildStateSync(matchId, playerId);
        socket.emit(SOCKET_EVENTS.MATCH_STATE_SYNC, sync);
        if (sync.status === "REVEAL") {
          const revealPayload = await matchService.getRevealSnapshotForPlayer(
            matchId,
            sync.questionIdx,
            playerId,
          );
          if (revealPayload) {
            socket.emit(SOCKET_EVENTS.MATCH_REVEAL, revealPayload);
          }
        }
      } catch (err) {
        emitSocketError(socket, err);
      }
    });

    socket.on(SOCKET_EVENTS.ADMIN_MATCH_TRANSITION, async (rawPayload) => {
      try {
        if (role !== "admin") {
          throw new AppError("FORBIDDEN", "Admin privileges required.", 403);
        }
        const payload = matchTransitionSchema.parse(rawPayload);
        if (payload.matchId !== matchId) {
          throw new AppError("FORBIDDEN", "Match mismatch.", 403);
        }
        await matchService.transitionMatch(matchId, payload.action);
      } catch (err) {
        emitSocketError(socket, err);
      }
    });

    socket.on(SOCKET_EVENTS.ADMIN_LOBBY_LOCK, async (rawPayload) => {
      try {
        if (role !== "admin") {
          throw new AppError("FORBIDDEN", "Admin privileges required.", 403);
        }
        const payload = lobbyLockSchema.parse(rawPayload);
        if (payload.matchId !== matchId) {
          throw new AppError("FORBIDDEN", "Match mismatch.", 403);
        }
        await matchService.setLobbyLocked(matchId, payload.locked);
      } catch (err) {
        emitSocketError(socket, err);
      }
    });

    socket.on(SOCKET_EVENTS.ADMIN_KICK_PLAYER, async (rawPayload) => {
      try {
        if (role !== "admin") {
          throw new AppError("FORBIDDEN", "Admin privileges required.", 403);
        }
        const payload = kickPlayerSchema.parse(rawPayload);
        if (payload.matchId !== matchId) {
          throw new AppError("FORBIDDEN", "Match mismatch.", 403);
        }
        await playerService.kickPlayer(matchId, payload.playerId);
      } catch (err) {
        emitSocketError(socket, err);
      }
    });

    socket.on(SOCKET_EVENTS.ADMIN_APPROVE_TAKEOVER, async (rawPayload) => {
      try {
        if (role !== "admin") {
          throw new AppError("FORBIDDEN", "Admin privileges required.", 403);
        }
        const payload = approveTakeoverSchema.parse(rawPayload);
        if (payload.matchId !== matchId) {
          throw new AppError("FORBIDDEN", "Match mismatch.", 403);
        }
        await playerService.resolveTakeover(matchId, payload.requestId, payload.approve);
      } catch (err) {
        emitSocketError(socket, err);
      }
    });

    socket.on(SOCKET_EVENTS.PLAYER_USE_POWERUP, async (rawPayload) => {
      if (!checkSocketBurst()) return;
      try {
        if (role !== "player" || !playerId) {
          throw new AppError("FORBIDDEN", "Only joined players can activate power-ups.", 403);
        }
        const payload = usePowerUpSchema.parse(rawPayload);
        if (payload.matchId !== matchId) {
          throw new AppError("FORBIDDEN", "Match mismatch.", 403);
        }
        const result = await matchService.usePowerUp(matchId, playerId, payload);
        socket.emit(SOCKET_EVENTS.ANSWER_POWERUP_RESULT, result);
      } catch (err) {
        emitSocketError(socket, err);
      }
    });

    socket.on(SOCKET_EVENTS.PLAYER_SUBMIT_ANSWER, async (rawPayload) => {
      if (!checkSocketBurst()) return;
      try {
        if (role !== "player" || !playerId) {
          throw new AppError("FORBIDDEN", "Only joined players can submit answers.", 403);
        }
        const payload = submitAnswerSchema.parse(rawPayload);
        if (payload.matchId !== matchId) {
          throw new AppError("FORBIDDEN", "Match mismatch.", 403);
        }
        const ack = await matchService.submitAnswer(matchId, playerId, payload);
        socket.emit(SOCKET_EVENTS.ANSWER_ACK, ack);
      } catch (err) {
        emitSocketError(socket, err);
      }
    });
  });
}
