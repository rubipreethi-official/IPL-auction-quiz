import { describe, expect, it } from "vitest";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../infra/logger/index.js";
import { buildApp } from "../app.js";

describe("server health & readiness", () => {
  it("returns 200 on /health", async () => {
    const env = loadEnv({ NODE_ENV: "test", LOG_LEVEL: "silent" });
    const logger = createLogger("silent");
    const app = await buildApp({
      env,
      logger,
      checkReady: async () => ({ db: true, redis: true }),
    });

    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "ok" });
    await app.close();
  });

  it("returns 503 on /ready when dependencies fail", async () => {
    const env = loadEnv({ NODE_ENV: "test", LOG_LEVEL: "silent" });
    const logger = createLogger("silent");
    const app = await buildApp({
      env,
      logger,
      checkReady: async () => ({ db: true, redis: false }),
    });

    const res = await app.inject({ method: "GET", url: "/ready" });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({
      status: "degraded",
      checks: { db: true, redis: false },
    });
    await app.close();
  });
});
