import { z } from "zod";
import {
  FICTIONAL_TEAMS,
  MATCH_TRANSITION_ACTIONS,
  PLAYER_AVATARS,
  POWER_UP_TYPES,
} from "../types.js";
import { SCORING_CONSTANTS } from "../scoring-constants.js";

const validTeamIds = FICTIONAL_TEAMS.map((t) => t.id) as [string, ...string[]];
const validAvatarIds = PLAYER_AVATARS.map((a) => a.id) as [string, ...string[]];

export const matchSettingsSchema = z.strictObject({
  enablePurse: z.boolean().default(false),
  startingPurse: z
    .number()
    .int()
    .min(100)
    .max(10_000)
    .default(SCORING_CONSTANTS.DEFAULT_STARTING_PURSE),
  enablePowerUps: z.boolean().default(true),
  enablePowerplay: z.boolean().default(true),
  enableHammer: z.boolean().default(true),
  enableTeamMode: z.boolean().default(true),
  autoAdvance: z.boolean().default(true),
  maxTeamSize: z.number().int().min(1).max(10).default(1),
  lobbyLocked: z.boolean().default(false),
});

export type MatchSettingsInput = z.infer<typeof matchSettingsSchema>;

export const createMatchSchema = z.strictObject({
  quizId: z.string().uuid(),
  settings: matchSettingsSchema.optional(),
});

export type CreateMatchInput = z.infer<typeof createMatchSchema>;

export const joinMatchSchema = z.discriminatedUnion("teamAction", [
  z.strictObject({
    matchCode: z
      .string()
      .trim()
      .regex(/^\d{6}$/, "Match code must be a 6-digit number."),
    name: z.string().trim().min(2).max(40),
    rollNumber: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .regex(/^[A-Za-z0-9\-_./]+$/, "Roll number may contain letters, numbers, -, _, ., /"),
    college: z.string().trim().max(64).default(""),
    avatarId: z.enum(validAvatarIds).default("slugger"),
    teamAction: z.literal("CREATE"),
    teamName: z.string().trim().min(2).max(40),
    teamMembers: z
      .array(z.string().trim().min(2, "Member name must be at least 2 characters.").max(40))
      .min(1)
      .max(4)
      .optional(),
    teamId: z.enum(validTeamIds).default("deccan-mavericks"),
  }),
  z.strictObject({
    matchCode: z
      .string()
      .trim()
      .regex(/^\d{6}$/, "Match code must be a 6-digit number."),
    name: z.string().trim().min(2).max(40),
    rollNumber: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .regex(/^[A-Za-z0-9\-_./]+$/, "Roll number may contain letters, numbers, -, _, ., /"),
    college: z.string().trim().max(64).default(""),
    avatarId: z.enum(validAvatarIds).default("slugger"),
    teamAction: z.literal("JOIN"),
    teamJoinCode: z
      .string()
      .trim()
      .min(4)
      .max(8)
      .regex(/^[A-Za-z0-9]+$/, "Team code must be alphanumeric."),
  }),
  z.strictObject({
    matchCode: z
      .string()
      .trim()
      .regex(/^\d{6}$/, "Match code must be a 6-digit number."),
    name: z.string().trim().min(2).max(40),
    rollNumber: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .regex(/^[A-Za-z0-9\-_./]+$/, "Roll number may contain letters, numbers, -, _, ., /"),
    college: z.string().trim().max(64).default(""),
    avatarId: z.enum(validAvatarIds).default("slugger"),
    teamAction: z.literal("SOLO"),
    teamId: z.enum(validTeamIds).default("deccan-mavericks"),
  }),
]);

export type JoinMatchInput = z.infer<typeof joinMatchSchema>;

export const playerAnswerValueSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("OPTION_INDEX"),
    index: z.number().int().min(0).max(3),
  }),
  z.strictObject({
    kind: z.literal("BOOLEAN"),
    value: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("PRICE"),
    value: z.number().nonnegative().max(1_000_000),
  }),
]);

export type PlayerAnswerValue = z.infer<typeof playerAnswerValueSchema>;

export const submitAnswerSchema = z.strictObject({
  matchId: z.string().uuid(),
  questionIdx: z.number().int().min(0),
  answer: playerAnswerValueSchema,
  bidAmount: z
    .number()
    .int()
    .min(0)
    .max(SCORING_CONSTANTS.MAX_BID_PER_QUESTION)
    .default(0),
  isRtmRetry: z.boolean().default(false),
});

export type SubmitAnswerInput = z.infer<typeof submitAnswerSchema>;

export const usePowerUpSchema = z.strictObject({
  matchId: z.string().uuid(),
  questionIdx: z.number().int().min(0),
  powerUp: z.enum(POWER_UP_TYPES),
});

export type UsePowerUpInput = z.infer<typeof usePowerUpSchema>;

export const matchTransitionSchema = z.strictObject({
  matchId: z.string().uuid(),
  action: z.enum(MATCH_TRANSITION_ACTIONS),
});

export type MatchTransitionInput = z.infer<typeof matchTransitionSchema>;

export const lobbyLockSchema = z.strictObject({
  matchId: z.string().uuid(),
  locked: z.boolean(),
});

export type LobbyLockInput = z.infer<typeof lobbyLockSchema>;

export const kickPlayerSchema = z.strictObject({
  matchId: z.string().uuid(),
  playerId: z.string().uuid(),
});

export type KickPlayerInput = z.infer<typeof kickPlayerSchema>;

export const approveTakeoverSchema = z.strictObject({
  matchId: z.string().uuid(),
  requestId: z.string().uuid(),
  approve: z.boolean(),
});

export type ApproveTakeoverInput = z.infer<typeof approveTakeoverSchema>;

export const resyncMatchSchema = z.strictObject({
  matchId: z.string().uuid(),
});

export type ResyncMatchInput = z.infer<typeof resyncMatchSchema>;
