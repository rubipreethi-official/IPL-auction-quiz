import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { joinMatchSchema } from "@ipl-quiz/shared";
import type { PlayerService } from "./player.service.js";

const takeoverParamSchema = z.object({
  matchId: z.string().uuid(),
  requestId: z.string().uuid(),
});

function buildClientFingerprint(ip: string, ua: string | undefined): string {
  return crypto
    .createHash("sha256")
    .update(`${ip}:${ua ?? ""}`)
    .digest("hex")
    .slice(0, 16);
}

export function registerPlayerRoutes(app: FastifyInstance, playerService: PlayerService) {
  app.post(
    "/api/matches/join",
    {
      config: {
        rateLimit: {
          max: 15,
          timeWindow: "1 minute",
          keyGenerator: (req) => {
            const body = req.body as { rollNumber?: unknown } | undefined;
            const roll = typeof body?.rollNumber === "string" ? body.rollNumber.trim().toUpperCase() : "";
            const ua = req.headers["user-agent"] ?? "";
            return `join:${buildClientFingerprint(req.ip, ua)}:${roll}`;
          },
        },
      },
    },
    async (request, reply) => {
      const input = joinMatchSchema.parse(request.body);
      const fingerprint = buildClientFingerprint(request.ip, request.headers["user-agent"]);
      const result = await playerService.joinMatch(input, fingerprint);
      const status = result.status === "TAKEOVER_PENDING" ? 202 : 200;
      return reply.status(status).send(result);
    },
  );

  app.get("/api/matches/:matchId/takeover/:requestId", async (request) => {
    const { matchId, requestId } = takeoverParamSchema.parse(request.params);
    return playerService.getTakeoverStatus(matchId, requestId);
  });
}
