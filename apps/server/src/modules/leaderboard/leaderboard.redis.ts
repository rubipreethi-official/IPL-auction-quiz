import type Redis from "ioredis";
import {
  FICTIONAL_TEAMS,
  SCORING_CONSTANTS,
  type LeaderboardEntry,
  type TeamLeaderboardEntry,
} from "@ipl-quiz/shared";
import type { RedisPlayerRecord } from "../match/match.redis.js";
import { encodeLeaderboardScore } from "../scoring/scoring.service.js";

const TTL_SEC = 24 * 60 * 60;

function lbKey(matchId: string) {
  return `match:${matchId}:lb`;
}

function teamLbKey(matchId: string) {
  return `match:${matchId}:team_lb`;
}

export interface LeaderboardRedisStore {
  syncAllScores(matchId: string, players: readonly RedisPlayerRecord[]): Promise<void>;
  getAllRankedEntries(
    matchId: string,
    playersById: ReadonlyMap<string, RedisPlayerRecord>,
  ): Promise<LeaderboardEntry[]>;
  getTopAndPlayerRank(
    matchId: string,
    playersById: ReadonlyMap<string, RedisPlayerRecord>,
    playerId?: string,
    limit?: number,
  ): Promise<{ top10: LeaderboardEntry[]; yourRank: LeaderboardEntry | null }>;
  getTeamLeaderboard(
    matchId: string,
    players: readonly RedisPlayerRecord[],
  ): Promise<TeamLeaderboardEntry[]>;
  deleteLeaderboardKeys(matchId: string): Promise<void>;
}

function toEntry(rank: number, p: RedisPlayerRecord): LeaderboardEntry {
  const avgResponseMs =
    p.questionsElapsed > 0 ? Math.round(p.totalResponseMs / p.questionsElapsed) : 0;

  return {
    rank,
    playerId: p.id,
    name: p.name,
    rollNumber: p.rollNumber,
    college: p.college,
    teamId: p.teamId,
    teamName: p.teamName || p.name,
    teamMembers: p.teamMembers ?? [p.name],
    avatarId: p.avatarId,
    totalScore: p.totalScore,
    totalResponseMs: p.totalResponseMs,
    lastQuestionTimeMs: p.lastQuestionTimeMs,
    avgResponseMs,
    currentStreak: p.currentStreak,
    purseRemaining: p.purseRemaining,
  };
}

export function createLeaderboardRedisStore(redis: Redis): LeaderboardRedisStore {
  return {
    async syncAllScores(matchId, players) {
      const active = players.filter((p) => !p.kicked);
      const pipeline = redis.pipeline();
      pipeline.del(lbKey(matchId));
      pipeline.del(teamLbKey(matchId));

      const teamTotals = new Map<string, number>();
      for (const p of active) {
        pipeline.zadd(
          lbKey(matchId),
          encodeLeaderboardScore(p.totalScore, p.totalResponseMs),
          p.id,
        );
        const groupKey = p.teamDbId ?? p.id;
        teamTotals.set(groupKey, (teamTotals.get(groupKey) ?? 0) + p.totalScore);
      }

      for (const [groupKey, score] of teamTotals.entries()) {
        pipeline.zadd(teamLbKey(matchId), score, groupKey);
      }

      pipeline.expire(lbKey(matchId), TTL_SEC);
      pipeline.expire(teamLbKey(matchId), TTL_SEC);
      await pipeline.exec();
    },

    async getAllRankedEntries(matchId, playersById) {
      const ids = await redis.zrevrange(lbKey(matchId), 0, -1);
      const entries: LeaderboardEntry[] = [];
      for (const id of ids) {
        const player = playersById.get(id);
        if (player) {
          entries.push(toEntry(entries.length + 1, player));
        }
      }
      return entries;
    },

    async getTopAndPlayerRank(
      matchId,
      playersById,
      playerId,
      limit = SCORING_CONSTANTS.LEADERBOARD_TOP_LIMIT,
    ) {
      const topIds = await redis.zrevrange(lbKey(matchId), 0, limit - 1);
      const top10: LeaderboardEntry[] = [];
      for (let i = 0; i < topIds.length; i++) {
        const id = topIds[i];
        if (!id) continue;
        const player = playersById.get(id);
        if (player) {
          top10.push(toEntry(i + 1, player));
        }
      }

      let yourRank: LeaderboardEntry | null = null;
      if (playerId) {
        const zeroRank = await redis.zrevrank(lbKey(matchId), playerId);
        const player = playersById.get(playerId);
        if (zeroRank !== null && player) {
          yourRank = toEntry(zeroRank + 1, player);
        }
      }

      return { top10, yourRank };
    },

    async getTeamLeaderboard(matchId, players) {
      const active = players.filter((p) => !p.kicked);
      const teamMeta = new Map<
        string,
        { teamName: string; badgeId: string; memberCount: number }
      >();

      for (const p of active) {
        const groupKey = p.teamDbId ?? p.id;
        const existing = teamMeta.get(groupKey);
        if (existing) {
          existing.memberCount += 1;
        } else {
          teamMeta.set(groupKey, {
            teamName: p.teamName || p.name,
            badgeId: p.teamId,
            memberCount: 1,
          });
        }
      }

      const raw = await redis.zrevrange(teamLbKey(matchId), 0, -1, "WITHSCORES");
      const entries: TeamLeaderboardEntry[] = [];
      for (let i = 0; i < raw.length; i += 2) {
        const groupKey = raw[i];
        const scoreStr = raw[i + 1];
        if (!groupKey || !scoreStr) continue;
        const meta = teamMeta.get(groupKey);
        const badge = FICTIONAL_TEAMS.find((t) => t.id === meta?.badgeId);
        entries.push({
          rank: entries.length + 1,
          teamId: groupKey,
          teamName: meta?.teamName ?? groupKey,
          shortCode: badge?.shortCode ?? (meta?.teamName.slice(0, 3).toUpperCase() || "TM"),
          primaryColor: badge?.primaryColor ?? "#F59E0B",
          totalScore: Math.round(Number(scoreStr)),
          memberCount: meta?.memberCount ?? 0,
        });
      }
      return entries;
    },

    async deleteLeaderboardKeys(matchId) {
      await redis.del(lbKey(matchId), teamLbKey(matchId));
    },
  };
}
