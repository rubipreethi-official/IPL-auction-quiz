import { Server as SocketIOServer } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import type { ClientToServerEvents, ServerToClientEvents } from "@ipl-quiz/shared";
import { loadEnv } from "./config/env.js";
import { createLogger } from "./infra/logger/index.js";
import { createDbContext } from "./infra/db/prisma.js";
import { createRedisContext } from "./infra/redis/client.js";
import { createAnswerStreamQueue } from "./infra/queue/answer-stream.js";
import { createAuthRepo } from "./modules/auth/auth.repo.js";
import { createAuthService } from "./modules/auth/auth.service.js";
import { registerAuthRoutes } from "./modules/auth/auth.routes.js";
import { createQuizRepo } from "./modules/quiz/quiz.repo.js";
import { createQuizService } from "./modules/quiz/quiz.service.js";
import { registerQuizRoutes } from "./modules/quiz/quiz.routes.js";
import { createLeaderboardRedisStore } from "./modules/leaderboard/leaderboard.redis.js";
import { createMatchRepo } from "./modules/match/match.repo.js";
import { createMatchRedisStore } from "./modules/match/match.redis.js";
import { createMatchService } from "./modules/match/match.service.js";
import { registerMatchRoutes } from "./modules/match/match.routes.js";
import {
  createSocketBroadcaster,
  registerMatchSocketHandlers,
} from "./modules/match/match.socket.js";
import { createPlayerRepo } from "./modules/player/player.repo.js";
import { createPlayerService } from "./modules/player/player.service.js";
import { registerPlayerRoutes } from "./modules/player/player.routes.js";
import { buildApp } from "./app.js";

async function start() {
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);
  const db = createDbContext(env.DATABASE_URL);
  const redis = createRedisContext(env.REDIS_URL);

  const authService = createAuthService(createAuthRepo(db.prisma), env.SESSION_SECRET);
  await authService.syncEnvAdmin(env.SEED_ADMIN_EMAIL, env.SEED_ADMIN_PASSWORD);
  logger.info({ email: env.SEED_ADMIN_EMAIL.toLowerCase() }, "Host admin credentials synced from environment");
  const quizRepo = createQuizRepo(db.prisma);
  const quizService = createQuizService(quizRepo, {
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL,
  });
  const matchRepo = createMatchRepo(db.prisma);
  const matchRedis = createMatchRedisStore(redis.client);
  const leaderboardRedis = createLeaderboardRedisStore(redis.client);
  const playerRepo = createPlayerRepo(db.prisma);
  const answerQueue = createAnswerStreamQueue(redis.client, db.prisma, logger);

  await answerQueue.startWorker();

  let ioInstance: SocketIOServer<ClientToServerEvents, ServerToClientEvents> | null = null;
  const broadcaster = createSocketBroadcaster(() => ioInstance);

  const matchService = createMatchService({
    matchRepo,
    quizRepo,
    playerRepo,
    matchRedis,
    leaderboardRedis,
    answerQueue,
    broadcaster,
    logger,
  });

  const playerService = createPlayerService({
    playerRepo,
    matchRepo,
    matchRedis,
    playerTokenSecret: env.PLAYER_TOKEN_SECRET,
    notifier: broadcaster,
  });

  const app = await buildApp({
    env,
    logger,
    checkReady: async () => {
      const [dbOk, redisOk] = await Promise.all([
        db.checkHealth().catch(() => false),
        redis.checkHealth().catch(() => false),
      ]);
      return { db: dbOk, redis: redisOk };
    },
  });

  registerAuthRoutes(app, { authService, env });
  registerQuizRoutes(app, { quizService, authService });
  registerMatchRoutes(app, { matchService, authService });
  registerPlayerRoutes(app, playerService);

  const allowedOrigins = env.CORS_ORIGINS.split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  await app.listen({ port: env.PORT, host: env.HOST });

  ioInstance = new SocketIOServer<ClientToServerEvents, ServerToClientEvents>(app.server, {
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
    transports: ["websocket", "polling"],
  });

  ioInstance.adapter(createAdapter(redis.pubClient, redis.subClient));

  registerMatchSocketHandlers({
    io: ioInstance,
    authService,
    playerTokenSecret: env.PLAYER_TOKEN_SECRET,
    matchRedis,
    matchService,
    playerService,
    logger,
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Graceful shutdown initiated");
    matchService.cleanupAllTimers();
    await ioInstance?.close();
    await app.close();
    await answerQueue.flushAndStop();
    await Promise.allSettled([redis.close(), db.close()]);
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

start().catch((err) => {
  console.error("Fatal startup error:", err);
  process.exit(1);
});
