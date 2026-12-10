import type Redis from "ioredis";
import type {
  MatchSettings,
  MatchStatus,
  PlayerAnswerValue,
  PlayerSnapshot,
  PowerUpType,
  QuestionDto,
} from "@ipl-quiz/shared";
import type { MatchStateSnapshot, PausableStatus } from "./match-state-machine.js";

export interface RedisQuizCache {
  quizId: string;
  quizTitle: string;
  matchCode: string;
  questions: QuestionDto[];
}

export interface RedisPlayerRecord extends PlayerSnapshot {
  sessionVersion: number;
  kicked: boolean;
  totalResponseMs: number;
  lastQuestionTimeMs: number | null;
  questionsElapsed: number;
  bestStreak: number;
}

export interface RedisTeamRecord {
  id: string;
  matchId: string;
  name: string;
  normalizedName: string;
  joinCode: string;
  badgeId: string;
  memberCount: number;
}

export interface RedisTakeoverRequest {
  requestId: string;
  matchId: string;
  playerId: string;
  rollNumber: string;
  college: string;
  existingName: string;
  requestedAtMs: number;
  status: "PENDING" | "APPROVED" | "REJECTED";
  rejoinToken?: string;
}

export interface RecordedAnswerEntry {
  playerId: string;
  questionId: string;
  questionIdx: number;
  answer: PlayerAnswerValue;
  bidAmount: number;
  attemptNumber: number;
  answeredAtMs: number;
  responseTimeMs: number;
}

export interface StoredRevealOutcome {
  submittedAnswer: PlayerAnswerValue | null;
  isCorrect: boolean;
  pointsEarned: number;
  newTotalScore: number;
  currentStreak: number;
  purseRemaining: number;
}

export interface PlayerQuestionPowerUpState {
  rtmUnlocked: boolean;
  powerUpUsed: PowerUpType | null;
}

export interface AwardAnswerSummary {
  playerId: string;
  questionId: string;
  isCorrect: boolean;
  pointsAwarded: number;
  responseTimeMs: number;
}

const RECORD_ANSWER_LUA = `
local ansKey = KEYS[1]
local distKey = KEYS[2]
local playerKey = ARGV[1]
local answerJson = ARGV[2]
local bucketKey = ARGV[3]

if redis.call("HEXISTS", ansKey, playerKey) == 1 then
  return 0
end

redis.call("HSET", ansKey, playerKey, answerJson)
redis.call("HINCRBY", distKey, bucketKey, 1)
return 1
`;

const JOIN_TEAM_SLOT_LUA = `
local teamsKey = KEYS[1]
local teamId = ARGV[1]
local maxSize = tonumber(ARGV[2])

local raw = redis.call("HGET", teamsKey, teamId)
if not raw then
  return -1
end

local team = cjson.decode(raw)
if team.memberCount >= maxSize then
  return 0
end

team.memberCount = team.memberCount + 1
redis.call("HSET", teamsKey, teamId, cjson.encode(team))
return 1
`;

const STATE_TTL_SEC = 24 * 60 * 60;

export function answerBucketKey(answer: PlayerAnswerValue): string {
  if (answer.kind === "OPTION_INDEX") {
    return String.fromCharCode(65 + answer.index);
  }
  if (answer.kind === "BOOLEAN") {
    return answer.value ? "True" : "False";
  }
  return `Price:${Math.round(answer.value)}`;
}

export interface MatchRedisStore {
  saveMatchSnapshot(
    matchId: string,
    quiz: RedisQuizCache,
    state: MatchStateSnapshot,
    settings: MatchSettings,
  ): Promise<void>;
  getQuizCache(matchId: string): Promise<RedisQuizCache | null>;
  getMatchIdByCode(code: string): Promise<string | null>;
  getLiveState(
    matchId: string,
  ): Promise<(MatchStateSnapshot & { settings: MatchSettings; phaseVersion: number; phaseStartedAtMs: number }) | null>;
  saveLiveState(
    matchId: string,
    state: MatchStateSnapshot,
    settings: MatchSettings,
    phaseStartedAtMs: number,
  ): Promise<number>;
  updateSettings(matchId: string, settings: MatchSettings): Promise<void>;
  upsertPlayer(matchId: string, player: RedisPlayerRecord): Promise<void>;
  getPlayer(matchId: string, playerId: string): Promise<RedisPlayerRecord | null>;
  getAllPlayers(matchId: string): Promise<RedisPlayerRecord[]>;
  getPlayerIdByRollKey(matchId: string, rollKey: string): Promise<string | null>;
  setRollKey(matchId: string, rollKey: string, playerId: string): Promise<void>;
  saveTeam(matchId: string, team: RedisTeamRecord): Promise<void>;
  getTeamByNormalizedName(matchId: string, normalizedName: string): Promise<RedisTeamRecord | null>;
  getTeamByJoinCode(matchId: string, joinCode: string): Promise<RedisTeamRecord | null>;
  tryReserveTeamSlot(matchId: string, teamId: string, maxSize: number): Promise<"OK" | "FULL" | "NOT_FOUND">;
  releaseTeamSlot(matchId: string, teamId: string): Promise<void>;
  recordAnswerAtomic(
    matchId: string,
    questionIdx: number,
    playerKey: string,
    entry: RecordedAnswerEntry,
  ): Promise<boolean>;
  getAnswerStats(
    matchId: string,
    questionIdx: number,
  ): Promise<{ answeredCount: number; totalPlayers: number; distribution: Record<string, number> }>;
  getPlayerAnswer(
    matchId: string,
    questionIdx: number,
    playerKey: string,
  ): Promise<RecordedAnswerEntry | null>;
  getAllAnswersForQuestion(
    matchId: string,
    questionIdx: number,
  ): Promise<Map<string, RecordedAnswerEntry>>;
  markQuestionScored(matchId: string, questionIdx: number): Promise<boolean>;
  saveRevealOutcomes(
    matchId: string,
    questionIdx: number,
    outcomes: Map<string, StoredRevealOutcome>,
  ): Promise<void>;
  getRevealOutcome(
    matchId: string,
    questionIdx: number,
    playerId: string,
  ): Promise<StoredRevealOutcome | null>;
  savePowerUpState(
    matchId: string,
    questionIdx: number,
    playerId: string,
    state: PlayerQuestionPowerUpState,
  ): Promise<void>;
  getPowerUpState(
    matchId: string,
    questionIdx: number,
    playerId: string,
  ): Promise<PlayerQuestionPowerUpState | null>;
  appendAwardAnswerSummaries(matchId: string, summaries: AwardAnswerSummary[]): Promise<void>;
  getAwardAnswerSummaries(matchId: string): Promise<AwardAnswerSummary[]>;
  saveTakeoverRequest(req: RedisTakeoverRequest): Promise<void>;
  getTakeoverRequest(matchId: string, requestId: string): Promise<RedisTakeoverRequest | null>;
  deleteMatchKeys(matchId: string, code: string, questionCount: number): Promise<void>;
  checkBadCodeRateLimit(fingerprint: string): Promise<boolean>;
}

function stateKey(matchId: string) {
  return `match:${matchId}:state`;
}
function quizKey(matchId: string) {
  return `match:${matchId}:quiz`;
}
function codeKey(code: string) {
  return `match:code:${code}`;
}
function playersKey(matchId: string) {
  return `match:${matchId}:players`;
}
function rollsKey(matchId: string) {
  return `match:${matchId}:rolls`;
}
function answersKey(matchId: string, qIdx: number) {
  return `match:${matchId}:ans:${qIdx}`;
}
function distKey(matchId: string, qIdx: number) {
  return `match:${matchId}:dist:${qIdx}`;
}
function takeoverKey(matchId: string, requestId: string) {
  return `match:${matchId}:takeover:${requestId}`;
}
function scoredKey(matchId: string, qIdx: number) {
  return `match:${matchId}:scored:${qIdx}`;
}
function outcomesKey(matchId: string, qIdx: number) {
  return `match:${matchId}:outcomes:${qIdx}`;
}
function teamsKey(matchId: string) {
  return `match:${matchId}:teams`;
}
function teamNamesKey(matchId: string) {
  return `match:${matchId}:team_names`;
}
function teamCodesKey(matchId: string) {
  return `match:${matchId}:team_codes`;
}
function powerUpStateKey(matchId: string, qIdx: number) {
  return `match:${matchId}:powerups:${qIdx}`;
}
function awardAnswersKey(matchId: string) {
  return `match:${matchId}:award_answers`;
}

export function createMatchRedisStore(redis: Redis): MatchRedisStore {
  return {
    async saveMatchSnapshot(matchId, quiz, state, settings) {
      const pipeline = redis.pipeline();
      pipeline.set(quizKey(matchId), JSON.stringify(quiz), "EX", STATE_TTL_SEC);
      pipeline.set(codeKey(quiz.matchCode), matchId, "EX", STATE_TTL_SEC);
      pipeline.hset(stateKey(matchId), {
        status: state.status,
        prevStatus: state.prevStatus ?? "",
        questionIdx: String(state.questionIdx),
        phaseEndsAtMs: state.phaseEndsAtMs !== null ? String(state.phaseEndsAtMs) : "",
        pausedRemainingMs:
          state.pausedRemainingMs !== null ? String(state.pausedRemainingMs) : "",
        phaseStartedAtMs: String(Date.now()),
        phaseVersion: "1",
        settingsJson: JSON.stringify(settings),
      });
      pipeline.expire(stateKey(matchId), STATE_TTL_SEC);
      await pipeline.exec();
    },

    async getQuizCache(matchId) {
      const raw = await redis.get(quizKey(matchId));
      if (!raw) return null;
      return JSON.parse(raw) as RedisQuizCache;
    },

    async getMatchIdByCode(code) {
      return redis.get(codeKey(code));
    },

    async getLiveState(matchId) {
      const raw = await redis.hgetall(stateKey(matchId));
      if (!raw.status || !raw.settingsJson) return null;

      return {
        status: raw.status as MatchStatus,
        prevStatus: raw.prevStatus ? (raw.prevStatus as PausableStatus) : null,
        questionIdx: Number(raw.questionIdx ?? "0"),
        phaseEndsAtMs: raw.phaseEndsAtMs ? Number(raw.phaseEndsAtMs) : null,
        pausedRemainingMs: raw.pausedRemainingMs ? Number(raw.pausedRemainingMs) : null,
        phaseStartedAtMs: raw.phaseStartedAtMs ? Number(raw.phaseStartedAtMs) : Date.now(),
        phaseVersion: Number(raw.phaseVersion ?? "1"),
        settings: JSON.parse(raw.settingsJson) as MatchSettings,
      };
    },

    async saveLiveState(matchId, state, settings, phaseStartedAtMs) {
      const nextVersion = await redis.hincrby(stateKey(matchId), "phaseVersion", 1);
      await redis.hset(stateKey(matchId), {
        status: state.status,
        prevStatus: state.prevStatus ?? "",
        questionIdx: String(state.questionIdx),
        phaseEndsAtMs: state.phaseEndsAtMs !== null ? String(state.phaseEndsAtMs) : "",
        pausedRemainingMs:
          state.pausedRemainingMs !== null ? String(state.pausedRemainingMs) : "",
        phaseStartedAtMs: String(phaseStartedAtMs),
        settingsJson: JSON.stringify(settings),
      });
      await redis.expire(stateKey(matchId), STATE_TTL_SEC);
      return nextVersion;
    },

    async updateSettings(matchId, settings) {
      await redis.hset(stateKey(matchId), "settingsJson", JSON.stringify(settings));
    },

    async upsertPlayer(matchId, player) {
      await redis.hset(playersKey(matchId), player.id, JSON.stringify(player));
      await redis.expire(playersKey(matchId), STATE_TTL_SEC);
    },

    async getPlayer(matchId, playerId) {
      const raw = await redis.hget(playersKey(matchId), playerId);
      return raw ? (JSON.parse(raw) as RedisPlayerRecord) : null;
    },

    async getAllPlayers(matchId) {
      const map = await redis.hgetall(playersKey(matchId));
      return Object.values(map).map((v) => JSON.parse(v) as RedisPlayerRecord);
    },

    async getPlayerIdByRollKey(matchId, rollKey) {
      return redis.hget(rollsKey(matchId), rollKey);
    },

    async setRollKey(matchId, rollKey, playerId) {
      await redis.hset(rollsKey(matchId), rollKey, playerId);
      await redis.expire(rollsKey(matchId), STATE_TTL_SEC);
    },

    async saveTeam(matchId, team) {
      const pipeline = redis.pipeline();
      pipeline.hset(teamsKey(matchId), team.id, JSON.stringify(team));
      pipeline.hset(teamNamesKey(matchId), team.normalizedName, team.id);
      pipeline.hset(teamCodesKey(matchId), team.joinCode, team.id);
      pipeline.expire(teamsKey(matchId), STATE_TTL_SEC);
      pipeline.expire(teamNamesKey(matchId), STATE_TTL_SEC);
      pipeline.expire(teamCodesKey(matchId), STATE_TTL_SEC);
      await pipeline.exec();
    },

    async getTeamByNormalizedName(matchId, normalizedName) {
      const teamId = await redis.hget(teamNamesKey(matchId), normalizedName);
      if (!teamId) return null;
      const raw = await redis.hget(teamsKey(matchId), teamId);
      return raw ? (JSON.parse(raw) as RedisTeamRecord) : null;
    },

    async getTeamByJoinCode(matchId, joinCode) {
      const teamId = await redis.hget(teamCodesKey(matchId), joinCode);
      if (!teamId) return null;
      const raw = await redis.hget(teamsKey(matchId), teamId);
      return raw ? (JSON.parse(raw) as RedisTeamRecord) : null;
    },

    async tryReserveTeamSlot(matchId, teamId, maxSize) {
      const res = Number(
        await redis.eval(JOIN_TEAM_SLOT_LUA, 1, teamsKey(matchId), teamId, String(maxSize)),
      );
      if (res === 1) return "OK";
      if (res === 0) return "FULL";
      return "NOT_FOUND";
    },

    async releaseTeamSlot(matchId, teamId) {
      const raw = await redis.hget(teamsKey(matchId), teamId);
      if (!raw) return;
      const team = JSON.parse(raw) as RedisTeamRecord;
      team.memberCount = Math.max(0, team.memberCount - 1);
      await redis.hset(teamsKey(matchId), teamId, JSON.stringify(team));
    },

    async recordAnswerAtomic(matchId, questionIdx, playerKey, entry) {
      const bucket = answerBucketKey(entry.answer);
      const res = await redis.eval(
        RECORD_ANSWER_LUA,
        2,
        answersKey(matchId, questionIdx),
        distKey(matchId, questionIdx),
        playerKey,
        JSON.stringify(entry),
        bucket,
      );
      await Promise.all([
        redis.expire(answersKey(matchId, questionIdx), STATE_TTL_SEC),
        redis.expire(distKey(matchId, questionIdx), STATE_TTL_SEC),
      ]);
      return Number(res) === 1;
    },

    async getAnswerStats(matchId, questionIdx) {
      const [answeredCount, totalPlayers, distRaw] = await Promise.all([
        redis.hlen(answersKey(matchId, questionIdx)),
        redis.hlen(playersKey(matchId)),
        redis.hgetall(distKey(matchId, questionIdx)),
      ]);
      const distribution: Record<string, number> = {};
      for (const [k, v] of Object.entries(distRaw)) {
        distribution[k] = Number(v);
      }
      return { answeredCount, totalPlayers, distribution };
    },

    async getPlayerAnswer(matchId, questionIdx, playerKey) {
      const raw = await redis.hget(answersKey(matchId, questionIdx), playerKey);
      return raw ? (JSON.parse(raw) as RecordedAnswerEntry) : null;
    },

    async getAllAnswersForQuestion(matchId, questionIdx) {
      const raw = await redis.hgetall(answersKey(matchId, questionIdx));
      const map = new Map<string, RecordedAnswerEntry>();
      for (const [k, v] of Object.entries(raw)) {
        map.set(k, JSON.parse(v) as RecordedAnswerEntry);
      }
      return map;
    },

    async markQuestionScored(matchId, questionIdx) {
      const key = scoredKey(matchId, questionIdx);
      const res = await redis.set(key, "1", "EX", STATE_TTL_SEC, "NX");
      return res === "OK";
    },

    async saveRevealOutcomes(matchId, questionIdx, outcomes) {
      if (outcomes.size === 0) return;
      const key = outcomesKey(matchId, questionIdx);
      const flat: Record<string, string> = {};
      for (const [playerId, outcome] of outcomes.entries()) {
        flat[playerId] = JSON.stringify(outcome);
      }
      await redis.hset(key, flat);
      await redis.expire(key, STATE_TTL_SEC);
    },

    async getRevealOutcome(matchId, questionIdx, playerId) {
      const raw = await redis.hget(outcomesKey(matchId, questionIdx), playerId);
      return raw ? (JSON.parse(raw) as StoredRevealOutcome) : null;
    },

    async savePowerUpState(matchId, questionIdx, playerId, state) {
      const key = powerUpStateKey(matchId, questionIdx);
      await redis.hset(key, playerId, JSON.stringify(state));
      await redis.expire(key, STATE_TTL_SEC);
    },

    async getPowerUpState(matchId, questionIdx, playerId) {
      const raw = await redis.hget(powerUpStateKey(matchId, questionIdx), playerId);
      return raw ? (JSON.parse(raw) as PlayerQuestionPowerUpState) : null;
    },

    async appendAwardAnswerSummaries(matchId, summaries) {
      if (summaries.length === 0) return;
      const key = awardAnswersKey(matchId);
      await redis.rpush(key, ...summaries.map((s) => JSON.stringify(s)));
      await redis.expire(key, STATE_TTL_SEC);
    },

    async getAwardAnswerSummaries(matchId) {
      const raw = await redis.lrange(awardAnswersKey(matchId), 0, -1);
      return raw.map((item) => JSON.parse(item) as AwardAnswerSummary);
    },

    async saveTakeoverRequest(req) {
      await redis.set(takeoverKey(req.matchId, req.requestId), JSON.stringify(req), "EX", 180);
    },

    async getTakeoverRequest(matchId, requestId) {
      const raw = await redis.get(takeoverKey(matchId, requestId));
      return raw ? (JSON.parse(raw) as RedisTakeoverRequest) : null;
    },

    async deleteMatchKeys(matchId, code, questionCount) {
      const keys = [
        stateKey(matchId),
        quizKey(matchId),
        codeKey(code),
        playersKey(matchId),
        rollsKey(matchId),
        teamsKey(matchId),
        teamNamesKey(matchId),
        teamCodesKey(matchId),
        awardAnswersKey(matchId),
      ];
      for (let i = 0; i < questionCount; i++) {
        keys.push(
          answersKey(matchId, i),
          distKey(matchId, i),
          scoredKey(matchId, i),
          outcomesKey(matchId, i),
          powerUpStateKey(matchId, i),
        );
      }
      if (keys.length > 0) {
        await redis.del(...keys);
      }
    },

    async checkBadCodeRateLimit(fingerprint) {
      const key = `ratelimit:badcode:${fingerprint}`;
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, 300);
      }
      return count <= 10;
    },
  };
}

export function defaultRemainingPowerUps(settings: MatchSettings): PowerUpType[] {
  if (!settings.enablePowerUps) return [];
  return ["RIGHT_TO_MATCH"];
}
