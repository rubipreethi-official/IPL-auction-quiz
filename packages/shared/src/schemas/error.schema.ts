import { z } from "zod";

export const ERROR_CODES = [
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "RATE_LIMITED",
  "MATCH_LOCKED",
  "MATCH_NOT_JOINABLE",
  "INVALID_STATE_TRANSITION",
  "DUPLICATE_ROLL_NUMBER",
  "OFFENSIVE_NAME",
  "TEAM_NAME_TAKEN",
  "TEAM_FULL",
  "TEAM_NOT_FOUND",
  "TAKEOVER_PENDING",
  "DUPLICATE_ANSWER",
  "ANSWER_WINDOW_CLOSED",
  "POWERUP_UNAVAILABLE",
  "INSUFFICIENT_PURSE",
  "INTERNAL_ERROR",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const apiErrorSchema = z.object({
  code: z.enum(ERROR_CODES),
  message: z.string(),
  details: z.unknown().optional(),
  requestId: z.string().optional(),
});

export type ApiErrorPayload = z.infer<typeof apiErrorSchema>;
