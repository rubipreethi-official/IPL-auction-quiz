import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { createMatchSchema } from "@ipl-quiz/shared";
import { createAdminGuards } from "../auth/auth.guard.js";
import type { AuthService } from "../auth/auth.service.js";
import type { MatchService } from "./match.service.js";

const matchIdParamSchema = z.object({ matchId: z.string().uuid() });
const codeParamSchema = z.object({ code: z.string().regex(/^\d{6}$/) });
const qrQuerySchema = z.object({ origin: z.string().url().optional() });

export interface MatchRoutesDeps {
  matchService: MatchService;
  authService: AuthService;
}

export function registerMatchRoutes(app: FastifyInstance, deps: MatchRoutesDeps) {
  const { matchService, authService } = deps;
  const { requireAdmin, requireCsrf } = createAdminGuards(authService);

  // Public lookup by 6-digit code (used by Student Join & Projector View)
  app.get(
    "/api/matches/code/:code",
    {
      config: {
        rateLimit: {
          max: 60,
          timeWindow: "1 minute",
          keyGenerator: (req) => `code:${req.ip}:${req.headers["user-agent"] ?? ""}`,
        },
      },
    },
    async (request) => {
      const { code } = codeParamSchema.parse(request.params);
      return matchService.getPublicMatchByCode(code);
    },
  );

  app.get(
    "/api/matches/code/:code/qr",
    {
      config: {
        rateLimit: {
          max: 30,
          timeWindow: "1 minute",
          keyGenerator: (req) => `qr:${req.ip}:${req.headers["user-agent"] ?? ""}`,
        },
      },
    },
    async (request) => {
      const { code } = codeParamSchema.parse(request.params);
      const { origin } = qrQuerySchema.parse(request.query);
      const info = await matchService.getPublicMatchByCode(code);
      const baseOrigin =
        origin ??
        (request.headers.origin ||
          `${request.protocol}://${request.headers.host ?? "localhost:5173"}`);
      const joinUrl = `${baseOrigin.replace(/\/$/, "")}/join/${info.code}`;
      return matchService.generateMatchQr(info.matchId, joinUrl);
    },
  );

  app.register(async (scoped) => {
    scoped.addHook("preHandler", requireAdmin);
    scoped.addHook("preHandler", requireCsrf);

    scoped.get("/api/matches", async () => {
      const matches = await matchService.listMatches();
      return { matches };
    });

    scoped.post("/api/matches", async (request, reply) => {
      const input = createMatchSchema.parse(request.body);
      const match = await matchService.createMatch(input);
      return reply.status(201).send({ match });
    });

    scoped.get("/api/matches/:matchId", async (request) => {
      const { matchId } = matchIdParamSchema.parse(request.params);
      const match = await matchService.getMatchDetail(matchId);
      return { match };
    });

    scoped.get("/api/matches/:matchId/qr", async (request) => {
      const { matchId } = matchIdParamSchema.parse(request.params);
      const { origin } = qrQuerySchema.parse(request.query);
      const detail = await matchService.getMatchDetail(matchId);
      const baseOrigin =
        origin ??
        (request.headers.origin ||
          `${request.protocol}://${request.headers.host ?? "localhost:5173"}`);
      const joinUrl = `${baseOrigin.replace(/\/$/, "")}/join/${detail.code}`;
      return matchService.generateMatchQr(matchId, joinUrl);
    });

    scoped.get("/api/matches/:matchId/results", async (request) => {
      const { matchId } = matchIdParamSchema.parse(request.params);
      return matchService.getMatchResults(matchId);
    });

    scoped.get("/api/matches/:matchId/export.csv", async (request, reply) => {
      const { matchId } = matchIdParamSchema.parse(request.params);
      const { code, csv } = await matchService.exportMatchCsv(matchId);
      return reply
        .header("Content-Type", "text/csv; charset=utf-8")
        .header("Content-Disposition", `attachment; filename="match-${code}-results.csv"`)
        .send(csv);
    });

    scoped.delete("/api/matches/:matchId", async (request, reply) => {
      const { matchId } = matchIdParamSchema.parse(request.params);
      await matchService.deleteMatch(matchId);
      return reply.status(204).send();
    });
  });
}
