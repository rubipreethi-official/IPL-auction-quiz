import type {
  LeaderboardEntry,
  MatchAward,
  MatchSettings,
  MatchStatus,
  PowerUpType,
  SanitizedQuestion,
  TeamLeaderboardEntry,
} from "./types.js";
import type {
  ApproveTakeoverInput,
  KickPlayerInput,
  LobbyLockInput,
  MatchTransitionInput,
  PlayerAnswerValue,
  ResyncMatchInput,
  SubmitAnswerInput,
  UsePowerUpInput,
} from "./schemas/match.schema.js";
import type { QuestionCorrectAnswer } from "./schemas/quiz.schema.js";
import type { ApiErrorPayload } from "./schemas/error.schema.js";

export const SOCKET_EVENTS = {
  // Client -> Server
  MATCH_RESYNC: "match:resync",
  ADMIN_LOBBY_LOCK: "admin:lobby_lock",
  ADMIN_KICK_PLAYER: "admin:kick_player",
  ADMIN_APPROVE_TAKEOVER: "admin:approve_takeover",
  ADMIN_MATCH_TRANSITION: "admin:match_transition",
  PLAYER_SUBMIT_ANSWER: "player:submit_answer",
  PLAYER_USE_POWERUP: "player:use_powerup",

  // Server -> Client
  MATCH_STATE_SYNC: "match:state_sync",
  LOBBY_PLAYER_JOINED: "lobby:player_joined",
  ADMIN_TAKEOVER_REQUEST: "admin:takeover_request",
  MATCH_PHASE_CHANGED: "match:phase_changed",
  ANSWER_ACK: "answer:ack",
  ANSWER_POWERUP_RESULT: "answer:powerup_result",
  ADMIN_ANSWER_STATS: "admin:answer_stats",
  MATCH_REVEAL: "match:reveal",
  MATCH_LEADERBOARD: "match:leaderboard",
  MATCH_FINAL_PODIUM: "match:final_podium",
  PLAYER_KICKED: "player:kicked",
  ERROR: "app:error",
} as const;

export interface PlayerSnapshot {
  readonly id: string;
  readonly name: string;
  readonly rollNumber: string;
  readonly college: string;
  readonly teamId: string;
  readonly teamDbId: string | null;
  readonly teamName: string;
  readonly teamJoinCode: string;
  readonly teamMembers?: readonly string[];
  readonly avatarId: string;
  readonly purseRemaining: number;
  readonly powerUpsRemaining: readonly PowerUpType[];
  readonly totalScore: number;
  readonly currentStreak: number;
}

export interface MatchStateSyncPayload {
  readonly matchId: string;
  readonly matchCode: string;
  readonly quizTitle?: string;
  readonly playerCount?: number;
  readonly status: MatchStatus;
  readonly questionIdx: number;
  readonly totalQuestions: number;
  readonly serverTimeMs: number;
  readonly phaseEndsAtMs: number | null;
  readonly settings: MatchSettings;
  readonly question: SanitizedQuestion | null;
  readonly yourPlayer: PlayerSnapshot | null;
  readonly leaderboardTop10: readonly LeaderboardEntry[];
  readonly teamLeaderboard: readonly TeamLeaderboardEntry[];
  readonly yourRank: LeaderboardEntry | null;
}

export interface MatchPhaseChangedPayload {
  readonly matchId: string;
  readonly status: MatchStatus;
  readonly questionIdx: number;
  readonly totalQuestions: number;
  readonly serverTimeMs: number;
  readonly phaseEndsAtMs: number | null;
  readonly question: SanitizedQuestion | null;
}

export interface LobbyPlayerJoinedPayload {
  readonly matchId: string;
  readonly playerCount: number;
  readonly players: readonly PlayerSnapshot[];
}

export interface TakeoverRequestPayload {
  readonly requestId: string;
  readonly matchId: string;
  readonly rollNumber: string;
  readonly college: string;
  readonly existingName: string;
  readonly requestedAtMs: number;
}

export interface AnswerAckPayload {
  readonly questionIdx: number;
  readonly accepted: boolean;
  readonly duplicate: boolean;
  readonly purseRemaining: number;
}

export interface PowerUpResultPayload {
  readonly questionIdx: number;
  readonly powerUp: PowerUpType;
  readonly eliminatedIndices?: readonly number[];
  readonly rtmUnlocked?: boolean;
  readonly alreadyCorrectSafe?: boolean;
  readonly remainingPowerUps: readonly PowerUpType[];
}

export interface AdminAnswerStatsPayload {
  readonly questionIdx: number;
  readonly answeredCount: number;
  readonly totalPlayers: number;
  readonly distribution: Record<string, number>;
}

export interface MatchRevealPayload {
  readonly questionIdx: number;
  readonly correctAnswer: QuestionCorrectAnswer;
  readonly explanation: string;
  readonly distribution: Record<string, number>;
  readonly playerOutcome?: {
    readonly submittedAnswer: PlayerAnswerValue | null;
    readonly isCorrect: boolean;
    readonly pointsEarned: number;
    readonly newTotalScore: number;
    readonly currentStreak: number;
    readonly purseRemaining: number;
  };
}

export interface MatchLeaderboardPayload {
  readonly questionIdx: number;
  readonly top10: readonly LeaderboardEntry[];
  readonly teamLeaderboard: readonly TeamLeaderboardEntry[];
  readonly yourRank: LeaderboardEntry | null;
}

export interface MatchFinalPodiumPayload {
  readonly matchId: string;
  readonly podium: readonly LeaderboardEntry[];
  readonly teamLeaderboard: readonly TeamLeaderboardEntry[];
  readonly awards: readonly MatchAward[];
  readonly yourRank: LeaderboardEntry | null;
}

export interface ClientToServerEvents {
  [SOCKET_EVENTS.MATCH_RESYNC]: (payload: ResyncMatchInput) => void;
  [SOCKET_EVENTS.ADMIN_LOBBY_LOCK]: (payload: LobbyLockInput) => void;
  [SOCKET_EVENTS.ADMIN_KICK_PLAYER]: (payload: KickPlayerInput) => void;
  [SOCKET_EVENTS.ADMIN_APPROVE_TAKEOVER]: (payload: ApproveTakeoverInput) => void;
  [SOCKET_EVENTS.ADMIN_MATCH_TRANSITION]: (payload: MatchTransitionInput) => void;
  [SOCKET_EVENTS.PLAYER_SUBMIT_ANSWER]: (payload: SubmitAnswerInput) => void;
  [SOCKET_EVENTS.PLAYER_USE_POWERUP]: (payload: UsePowerUpInput) => void;
}

export interface ServerToClientEvents {
  [SOCKET_EVENTS.MATCH_STATE_SYNC]: (payload: MatchStateSyncPayload) => void;
  [SOCKET_EVENTS.LOBBY_PLAYER_JOINED]: (payload: LobbyPlayerJoinedPayload) => void;
  [SOCKET_EVENTS.ADMIN_TAKEOVER_REQUEST]: (payload: TakeoverRequestPayload) => void;
  [SOCKET_EVENTS.MATCH_PHASE_CHANGED]: (payload: MatchPhaseChangedPayload) => void;
  [SOCKET_EVENTS.ANSWER_ACK]: (payload: AnswerAckPayload) => void;
  [SOCKET_EVENTS.ANSWER_POWERUP_RESULT]: (payload: PowerUpResultPayload) => void;
  [SOCKET_EVENTS.ADMIN_ANSWER_STATS]: (payload: AdminAnswerStatsPayload) => void;
  [SOCKET_EVENTS.MATCH_REVEAL]: (payload: MatchRevealPayload) => void;
  [SOCKET_EVENTS.MATCH_LEADERBOARD]: (payload: MatchLeaderboardPayload) => void;
  [SOCKET_EVENTS.MATCH_FINAL_PODIUM]: (payload: MatchFinalPodiumPayload) => void;
  [SOCKET_EVENTS.PLAYER_KICKED]: (payload: { readonly reason: string }) => void;
  [SOCKET_EVENTS.ERROR]: (payload: ApiErrorPayload) => void;
}
