import argon2 from "argon2";
import { describe, expect, it } from "vitest";
import { loadEnv } from "../../config/env.js";
import { createLogger } from "../../infra/logger/index.js";
import { buildApp } from "../../app.js";
import type { AuthRepo } from "./auth.repo.js";
import {
  ADMIN_SESSION_COOKIE,
  CSRF_COOKIE,
  createAuthService,
  signAdminToken,
  verifyAdminToken,
} from "./auth.service.js";
import { registerAuthRoutes } from "./auth.routes.js";

describe("auth service & routes", () => {
  const secret = "test-session-secret-with-at-least-32-chars";

  it("signs and verifies valid admin token, rejecting tampered or expired tokens", () => {
    const token = signAdminToken(
      { sub: "admin-1", email: "admin@iplquiz.local", exp: Math.floor(Date.now() / 1000) + 60 },
      secret,
    );
    const verified = verifyAdminToken(token, secret);
    expect(verified).toMatchObject({ sub: "admin-1", email: "admin@iplquiz.local" });

    expect(verifyAdminToken(`${token}tampered`, secret)).toBeNull();

    const expired = signAdminToken(
      { sub: "admin-1", email: "admin@iplquiz.local", exp: Math.floor(Date.now() / 1000) - 10 },
      secret,
    );
    expect(verifyAdminToken(expired, secret)).toBeNull();
  });

  it("logs in admin, sets httpOnly + csrf cookies, and enforces CSRF on logout", async () => {
    const passwordHash = await argon2.hash("SecretPass123!");
    const repo: AuthRepo = {
      async findByEmail(email) {
        if (email === "admin@iplquiz.local") {
          return { id: "admin-1", email: "admin@iplquiz.local", passwordHash };
        }
        return null;
      },
      async findById(id) {
        return id === "admin-1" ? { id: "admin-1", email: "admin@iplquiz.local" } : null;
      },
      async syncEnvAdmin(email) {
        return { id: "admin-1", email };
      },
    };

    const env = loadEnv({
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      SESSION_SECRET: secret,
    });
    const app = await buildApp({
      env,
      logger: createLogger("silent"),
      checkReady: async () => ({ db: true, redis: true }),
    });
    registerAuthRoutes(app, { authService: createAuthService(repo, secret), env });

    // Bad password -> 401
    const badLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "admin@iplquiz.local", password: "WrongPassword1" },
    });
    expect(badLogin.statusCode).toBe(401);

    // Valid login -> 200 + cookies
    const okLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "admin@iplquiz.local", password: "SecretPass123!" },
    });
    expect(okLogin.statusCode).toBe(200);
    const sessionCookie = okLogin.cookies.find((c) => c.name === ADMIN_SESSION_COOKIE);
    const csrfCookie = okLogin.cookies.find((c) => c.name === CSRF_COOKIE);
    expect(sessionCookie?.httpOnly).toBe(true);
    expect(csrfCookie?.value).toBeTruthy();

    // GET /api/auth/me works with session cookie
    const meRes = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      cookies: { [ADMIN_SESSION_COOKIE]: sessionCookie!.value },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json()).toMatchObject({ admin: { email: "admin@iplquiz.local" } });

    // POST /api/auth/logout without CSRF header fails with 403
    const logoutNoCsrf = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      cookies: {
        [ADMIN_SESSION_COOKIE]: sessionCookie!.value,
        [CSRF_COOKIE]: csrfCookie!.value,
      },
    });
    expect(logoutNoCsrf.statusCode).toBe(403);

    // POST /api/auth/logout with matching CSRF header succeeds
    const logoutOk = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      cookies: {
        [ADMIN_SESSION_COOKIE]: sessionCookie!.value,
        [CSRF_COOKIE]: csrfCookie!.value,
      },
      headers: {
        "x-csrf-token": csrfCookie!.value,
      },
    });
    expect(logoutOk.statusCode).toBe(200);

    await app.close();
  });
});
