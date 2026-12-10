export const MATCH_STATUSES = [
  "LOBBY",
  "QUESTION_COUNTDOWN",
  "ANSWERING",
  "LOCKED",
  "REVEAL",
  "LEADERBOARD",
  "PAUSED",
  "FINAL_PODIUM",
  "ENDED",
] as const;

export type MatchStatus = (typeof MATCH_STATUSES)[number];

export const MATCH_TRANSITION_ACTIONS = [
  "START",
  "PAUSE",
  "RESUME",
  "SKIP",
  "REVEAL",
  "NEXT",
  "END",
] as const;

export type MatchTransitionAction = (typeof MATCH_TRANSITION_ACTIONS)[number];

export const QUESTION_TYPES = [
  "MCQ",
  "TRUE_FALSE",
  "GUESS_PRICE",
  "IMAGE",
] as const;

export type QuestionType = (typeof QUESTION_TYPES)[number];

export const POWER_UP_TYPES = ["RIGHT_TO_MATCH"] as const;

export type PowerUpType = (typeof POWER_UP_TYPES)[number];

export const AWARD_TYPES = [
  "ORANGE_CAP",
  "PURPLE_CAP",
  "FASTEST_FINGER",
  "BEST_COMEBACK",
] as const;

export type AwardType = (typeof AWARD_TYPES)[number];

export interface FictionalTeam {
  readonly id: string;
  readonly name: string;
  readonly shortCode: string;
  readonly primaryColor: string;
  readonly accentColor: string;
  readonly emblem: string;
}

/**
 * Original fictional franchises only (no real IPL team names or trademarks).
 */
export const FICTIONAL_TEAMS: readonly FictionalTeam[] = [
  {
    id: "deccan-mavericks",
    name: "Deccan Mavericks",
    shortCode: "DMV",
    primaryColor: "#F59E0B",
    accentColor: "#1E3A8A",
    emblem: "falcon",
  },
  {
    id: "coastal-strikers",
    name: "Coastal Strikers",
    shortCode: "CST",
    primaryColor: "#0EA5E9",
    accentColor: "#0F172A",
    emblem: "wave",
  },
  {
    id: "aravalli-royals",
    name: "Aravalli Royals",
    shortCode: "ARV",
    primaryColor: "#EC4899",
    accentColor: "#312E81",
    emblem: "crown",
  },
  {
    id: "vindhya-titans",
    name: "Vindhya Titans",
    shortCode: "VDT",
    primaryColor: "#10B981",
    accentColor: "#064E3B",
    emblem: "shield",
  },
  {
    id: "konkan-chargers",
    name: "Konkan Chargers",
    shortCode: "KKC",
    primaryColor: "#EF4444",
    accentColor: "#450A0A",
    emblem: "bolt",
  },
  {
    id: "kaveri-kings",
    name: "Kaveri Kings",
    shortCode: "KVK",
    primaryColor: "#EAB308",
    accentColor: "#422006",
    emblem: "lion",
  },
  {
    id: "himalayan-hawks",
    name: "Himalayan Hawks",
    shortCode: "HMH",
    primaryColor: "#8B5CF6",
    accentColor: "#1E1B4B",
    emblem: "wing",
  },
  {
    id: "brahmaputra-blasters",
    name: "Brahmaputra Blasters",
    shortCode: "BMB",
    primaryColor: "#F97316",
    accentColor: "#172554",
    emblem: "flame",
  },
] as const;

export interface PlayerAvatar {
  readonly id: string;
  readonly label: string;
  readonly iconKey: string;
}

export const PLAYER_AVATARS: readonly PlayerAvatar[] = [
  { id: "slugger", label: "Power Hitter", iconKey: "bat" },
  { id: "yorker", label: "Yorker Ace", iconKey: "ball" },
  { id: "keeper", label: "Sharp Keeper", iconKey: "gloves" },
  { id: "captain", label: "Skipper", iconKey: "cap" },
  { id: "spinner", label: "Mystery Spinner", iconKey: "vortex" },
  { id: "auctioneer", label: "Hammer Boss", iconKey: "gavel" },
  { id: "allrounder", label: "All-Rounder", iconKey: "star" },
  { id: "finisher", label: "Death Finisher", iconKey: "trophy" },
] as const;

export interface SanitizedQuestion {
  readonly id: string;
  readonly orderIndex: number;
  readonly type: QuestionType;
  readonly prompt: string;
  readonly imageUrl: string | null;
  readonly options: readonly string[];
  readonly durationSec: number;
  readonly basePoints: number;
  readonly isPowerplay: boolean;
}

export interface MatchSettings {
  readonly enablePurse: boolean;
  readonly startingPurse: number;
  readonly enablePowerUps: boolean;
  readonly enablePowerplay: boolean;
  readonly enableHammer: boolean;
  readonly enableTeamMode: boolean;
  readonly autoAdvance: boolean;
  readonly maxTeamSize: number;
  readonly lobbyLocked: boolean;
}

export interface LeaderboardEntry {
  readonly rank: number;
  readonly playerId: string;
  readonly name: string;
  readonly rollNumber: string;
  readonly college: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly teamMembers?: readonly string[];
  readonly avatarId: string;
  readonly totalScore: number;
  readonly totalResponseMs: number;
  readonly lastQuestionTimeMs: number | null;
  readonly avgResponseMs: number;
  readonly currentStreak: number;
  readonly purseRemaining: number;
}

export interface TeamLeaderboardEntry {
  readonly rank: number;
  readonly teamId: string;
  readonly teamName: string;
  readonly shortCode: string;
  readonly primaryColor: string;
  readonly totalScore: number;
  readonly memberCount: number;
}

export interface MatchAward {
  readonly type: AwardType;
  readonly title: string;
  readonly description: string;
  readonly winnerPlayerId: string;
  readonly winnerName: string;
  readonly winnerTeamId: string;
  readonly metricLabel: string;
}

export interface QuizSummaryDto {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly questionCount: number;
  readonly matchCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface QuestionDto {
  readonly id: string;
  readonly quizId: string;
  readonly orderIndex: number;
  readonly type: QuestionType;
  readonly prompt: string;
  readonly imageUrl: string | null;
  readonly options: readonly string[];
  readonly correctAnswer:
    | { readonly kind: "OPTION_INDEX"; readonly index: number }
    | { readonly kind: "BOOLEAN"; readonly value: boolean }
    | {
        readonly kind: "PRICE";
        readonly target: number;
        readonly unit: string;
        readonly toleranceRatio: number;
      };
  readonly durationSec: number;
  readonly basePoints: number;
  readonly isPowerplay: boolean;
  readonly explanation: string;
}

export interface QuizDetailDto {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly questions: readonly QuestionDto[];
}

export interface CsvImportRowError {
  readonly row: number;
  readonly field?: string;
  readonly message: string;
}

export interface ExtractedQuestionDraft {
  readonly type: QuestionType;
  readonly prompt: string;
  readonly imageUrl: string | null;
  readonly options: readonly string[];
  readonly correctAnswer:
    | { readonly kind: "OPTION_INDEX"; readonly index: number }
    | { readonly kind: "BOOLEAN"; readonly value: boolean }
    | {
        readonly kind: "PRICE";
        readonly target: number;
        readonly unit: string;
        readonly toleranceRatio: number;
      };
  readonly durationSec: number;
  readonly basePoints: number;
  readonly isPowerplay: boolean;
  readonly explanation: string;
}

export interface DocumentExtractResponse {
  readonly method: "gemini" | "pattern";
  readonly questions: readonly ExtractedQuestionDraft[];
  readonly warnings: readonly string[];
}

export interface AdminUserDto {
  readonly id: string;
  readonly email: string;
}

export interface MatchSummaryDto {
  readonly id: string;
  readonly quizId: string;
  readonly quizTitle: string;
  readonly code: string;
  readonly status: MatchStatus;
  readonly settings: MatchSettings;
  readonly currentQuestionIdx: number;
  readonly questionCount: number;
  readonly playerCount: number;
  readonly createdAt: string;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
}

export interface PublicMatchInfoDto {
  readonly matchId: string;
  readonly code: string;
  readonly quizTitle: string;
  readonly status: MatchStatus;
  readonly lobbyLocked: boolean;
  readonly enableTeamMode: boolean;
  readonly playerCount: number;
}

export type JoinMatchResponse =
  | {
      readonly status: "JOINED";
      readonly matchId: string;
      readonly matchCode: string;
      readonly rejoinToken: string;
      readonly playerId: string;
      readonly teamName: string;
      readonly teamJoinCode: string;
      readonly teamMembers?: readonly string[];
    }
  | {
      readonly status: "TAKEOVER_PENDING";
      readonly matchId: string;
      readonly requestId: string;
      readonly message: string;
    };

export type TakeoverStatusResponse =
  | { readonly status: "PENDING" }
  | { readonly status: "REJECTED" }
  | { readonly status: "EXPIRED" }
  | {
      readonly status: "APPROVED";
      readonly matchId: string;
      readonly matchCode: string;
      readonly rejoinToken: string;
      readonly playerId: string;
    };

export interface QuestionAnalyticsDto {
  readonly questionId: string;
  readonly orderIndex: number;
  readonly prompt: string;
  readonly type: QuestionType;
  readonly totalAnswers: number;
  readonly correctCount: number;
  readonly accuracyPercent: number;
  readonly avgResponseMs: number;
}

export interface MatchResultsDto {
  readonly matchId: string;
  readonly matchCode: string;
  readonly quizTitle: string;
  readonly status: MatchStatus;
  readonly totalPlayers: number;
  readonly leaderboard: readonly LeaderboardEntry[];
  readonly teamLeaderboard: readonly TeamLeaderboardEntry[];
  readonly hardestQuestions: readonly QuestionAnalyticsDto[];
  readonly awards: readonly MatchAward[];
}



