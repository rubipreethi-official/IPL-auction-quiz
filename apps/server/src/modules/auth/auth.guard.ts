import type { FastifyReply, FastifyRequest } from "fastify";
import type { AdminUserDto } from "@ipl-quiz/shared";
import { AppError } from "../../infra/errors/app-error.js";
import {
  ADMIN_SESSION_COOKIE,
  CSRF_COOKIE,
  tokensMatch,
  type AuthService,
} from "./auth.service.js";

declare module "fastify" {
  interface FastifyRequest {
    admin?: AdminUserDto;
  }
}

export function createAdminGuards(authService: AuthService) {
  async function requireAdmin(request: FastifyRequest, _reply: FastifyReply) {
    const token = request.cookies[ADMIN_SESSION_COOKIE];
    const admin = await authService.verifySession(token);
    if (!admin) {
      throw new AppError("UNAUTHORIZED", "Admin authentication required.", 401);
    }
    request.admin = admin;
  }

  async function requireCsrf(request: FastifyRequest, _reply: FastifyReply) {
    const method = request.method.toUpperCase();
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
      return;
    }
    const cookieToken = request.cookies[CSRF_COOKIE];
    const headerRaw = request.headers["x-csrf-token"];
    const headerToken = typeof headerRaw === "string" ? headerRaw : undefined;

    if (!tokensMatch(cookieToken, headerToken)) {
      throw new AppError("FORBIDDEN", "Invalid or missing CSRF token.", 403);
    }
  }

  return { requireAdmin, requireCsrf };
}
