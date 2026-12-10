import fs from "node:fs";
import path from "node:path";
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import { ZodError } from "zod";
import type { ApiErrorPayload } from "@ipl-quiz/shared";
import type { AppEnv } from "./config/env.js";
import { AppError } from "./infra/errors/app-error.js";
import type { AppLogger } from "./infra/logger/index.js";

export interface BuildAppDeps {
  env: AppEnv;
  logger: AppLogger;
  checkReady: () => Promise<{ db: boolean; redis: boolean }>;
}

export async function buildApp(deps: BuildAppDeps): Promise<FastifyInstance> {
  const { env, logger, checkReady } = deps;

  const app = Fastify({
    loggerInstance: logger as unknown as FastifyBaseLogger,
    trustProxy: true,
    requestIdHeader: "x-request-id",
  });

  const allowedOrigins = env.CORS_ORIGINS.split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  await app.register(helmet, {
    contentSecurityPolicy:
      env.NODE_ENV === "production"
        ? {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'"],
              styleSrc: ["'self'", "'unsafe-inline'"],
              imgSrc: ["'self'", "data:", "https:"],
              connectSrc: ["'self'", "ws:", "wss:"],
              fontSrc: ["'self'", "data:"],
            },
          }
        : false,
  });

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) {
        cb(null, true);
        return;
      }
      cb(new AppError("FORBIDDEN", "Origin not allowed by CORS.", 403), false);
    },
    credentials: true,
  });

  await app.register(cookie, {
    secret: env.SESSION_SECRET,
  });

  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) => ({
      code: "RATE_LIMITED",
      message: `Too many attempts. Please wait ${Math.ceil(context.ttl / 1000)} seconds and try again.`,
    }),
  });

  await app.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024,
      files: 1,
    },
  });

  app.setErrorHandler((err, request, reply) => {
    const requestId = request.id;

    if (err instanceof AppError) {
      const payload: ApiErrorPayload = {
        code: err.code,
        message: err.message,
        details: err.details,
        requestId,
      };
      return reply.status(err.statusCode).send(payload);
    }

    if (err instanceof ZodError) {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message: "Request validation failed.",
        details: err.issues,
        requestId,
      };
      return reply.status(400).send(payload);
    }

    const errObj = err as { statusCode?: number; message?: string };
    const statusCode = typeof errObj.statusCode === "number" ? errObj.statusCode : 500;
    const message =
      statusCode >= 500
        ? "Internal server error."
        : err instanceof Error
          ? err.message
          : typeof errObj.message === "string"
            ? errObj.message
            : "Request error.";

    request.log.error({ err, requestId }, "Unhandled request error");

    const payload: ApiErrorPayload = {
      code: "INTERNAL_ERROR",
      message,
      requestId,
    };
    return reply.status(statusCode).send(payload);
  });

  app.get("/health", async () => {
    return {
      status: "ok",
      uptimeSec: Math.round(process.uptime()),
      rssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      timestamp: new Date().toISOString(),
    };
  });

  app.get("/ready", async (_request, reply) => {
    try {
      const checks = await checkReady();
      const healthy = checks.db && checks.redis;
      return reply.status(healthy ? 200 : 503).send({
        status: healthy ? "ready" : "degraded",
        checks,
      });
    } catch {
      return reply.status(503).send({
        status: "degraded",
        checks: { db: false, redis: false },
      });
    }
  });

  // Single-service production hosting support (e.g. Render Web Service without Nginx)
  const webDistDir = path.resolve(import.meta.dirname, "../../web/dist");
  const indexHtmlPath = path.join(webDistDir, "index.html");
  if (env.NODE_ENV === "production" && fs.existsSync(indexHtmlPath)) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: "/",
      wildcard: false,
    });

    app.setNotFoundHandler((request, reply) => {
      if (
        request.url.startsWith("/api/") ||
        request.url.startsWith("/socket.io/") ||
        request.url === "/health" ||
        request.url === "/ready"
      ) {
        return reply.status(404).send({
          code: "NOT_FOUND",
          message: "Endpoint not found.",
          requestId: request.id,
        });
      }
      return reply.sendFile("index.html");
    });
  }

  return app;
}
