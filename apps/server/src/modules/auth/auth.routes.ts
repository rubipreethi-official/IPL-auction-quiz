import type { FastifyInstance } from "fastify";
import { adminLoginSchema } from "@ipl-quiz/shared";
import type { AppEnv } from "../../config/env.js";
import {
  ADMIN_SESSION_COOKIE,
  CSRF_COOKIE,
  SESSION_TTL_SEC,
  generateCsrfToken,
  type AuthService,
} from "./auth.service.js";
import { createAdminGuards } from "./auth.guard.js";

export interface AuthRoutesDeps {
  authService: AuthService;
  env: AppEnv;
}

export function registerAuthRoutes(app: FastifyInstance, deps: AuthRoutesDeps) {
  const { authService, env } = deps;
  const { requireAdmin, requireCsrf } = createAdminGuards(authService);

  app.post(
    "/api/auth/login",
    {
      config: {
        rateLimit: {
          max: 8,
          timeWindow: "5 minutes",
          keyGenerator: (req) => {
            const body = req.body as { email?: unknown } | undefined;
            const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
            return `login:${req.ip}:${email}`;
          },
        },
      },
    },
    async (request, reply) => {
      const input = adminLoginSchema.parse(request.body);
      const { admin, token, csrfToken } = await authService.login(input.email, input.password);

      reply.setCookie(ADMIN_SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: env.COOKIE_SECURE,
        path: "/",
        maxAge: SESSION_TTL_SEC,
      });

      reply.setCookie(CSRF_COOKIE, csrfToken, {
        httpOnly: false,
        sameSite: "lax",
        secure: env.COOKIE_SECURE,
        path: "/",
        maxAge: SESSION_TTL_SEC,
      });

      return reply.send({ admin, csrfToken });
    },
  );

  app.post(
    "/api/auth/logout",
    { preHandler: [requireAdmin, requireCsrf] },
    async (_request, reply) => {
      reply.clearCookie(ADMIN_SESSION_COOKIE, { path: "/" });
      reply.clearCookie(CSRF_COOKIE, { path: "/" });
      return reply.send({ ok: true });
    },
  );

  app.get(
    "/api/auth/me",
    { preHandler: [requireAdmin] },
    async (request, reply) => {
      let csrfToken = request.cookies[CSRF_COOKIE];
      if (!csrfToken) {
        csrfToken = generateCsrfToken();
        reply.setCookie(CSRF_COOKIE, csrfToken, {
          httpOnly: false,
          sameSite: "lax",
          secure: env.COOKIE_SECURE,
          path: "/",
          maxAge: SESSION_TTL_SEC,
        });
      }
      return reply.send({ admin: request.admin, csrfToken });
    },
  );
}
