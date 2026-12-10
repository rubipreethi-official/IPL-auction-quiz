import type { Prisma, PrismaClient } from "../../generated/client/index.js";

export interface TeamDbRecord {
  id: string;
  matchId: string;
  name: string;
  normalizedName: string;
  joinCode: string;
  badgeId: string;
  memberCount: number;
}

export interface PlayerDbRecord {
  id: string;
  matchId: string;
  teamDbId: string | null;
  rollNumber: string;
  college: string;
  name: string;
  teamId: string;
  teamName: string;
  teamMembers: string[];
  teamJoinCode: string;
  avatarId: string;
  purseRemaining: number;
  powerUpsUsed: string[];
  totalScore: number;
  totalResponseMs: number;
  currentStreak: number;
  bestStreak: number;
  sessionVersion: number;
  kicked: boolean;
}

function mapPlayer(row: {
  id: string;
  matchId: string;
  teamDbId: string | null;
  rollNumber: string;
  college: string;
  name: string;
  teamId: string;
  teamName: string;
  avatarId: string;
  teamMembers?: Prisma.JsonValue;
  purseRemaining: number;
  powerUpsUsed: Prisma.JsonValue;
  totalScore: number;
  totalResponseMs: number;
  currentStreak: number;
  bestStreak: number;
  sessionVersion: number;
  kicked: boolean;
  team?: { joinCode: string } | null;
}): PlayerDbRecord {
  return {
    id: row.id,
    matchId: row.matchId,
    teamDbId: row.teamDbId,
    rollNumber: row.rollNumber,
    college: row.college,
    name: row.name,
    teamId: row.teamId,
    teamName: row.teamName,
    teamMembers: Array.isArray(row.teamMembers)
      ? row.teamMembers.filter((m): m is string => typeof m === "string")
      : [],
    teamJoinCode: row.team?.joinCode ?? "",
    avatarId: row.avatarId,
    purseRemaining: row.purseRemaining,
    powerUpsUsed: (Array.isArray(row.powerUpsUsed) ? row.powerUpsUsed : []) as string[],
    totalScore: row.totalScore,
    totalResponseMs: row.totalResponseMs,
    currentStreak: row.currentStreak,
    bestStreak: row.bestStreak,
    sessionVersion: row.sessionVersion,
    kicked: row.kicked,
  };
}

export interface PlayerRepo {
  findByRoll(matchId: string, rollNumber: string, college: string): Promise<PlayerDbRecord | null>;
  findById(playerId: string): Promise<PlayerDbRecord | null>;
  listByMatch(matchId: string): Promise<PlayerDbRecord[]>;
  listTeamsByMatch(matchId: string): Promise<TeamDbRecord[]>;
  findTeamByNormalizedName(matchId: string, normalizedName: string): Promise<TeamDbRecord | null>;
  findTeamByJoinCode(matchId: string, joinCode: string): Promise<TeamDbRecord | null>;
  createTeam(input: {
    matchId: string;
    name: string;
    normalizedName: string;
    joinCode: string;
    badgeId: string;
  }): Promise<TeamDbRecord>;
  createPlayer(input: {
    matchId: string;
    teamDbId: string | null;
    rollNumber: string;
    college: string;
    name: string;
    teamId: string;
    teamName: string;
    teamMembers: string[];
    teamJoinCode: string;
    avatarId: string;
    purseRemaining: number;
  }): Promise<PlayerDbRecord>;
  incrementSessionVersion(playerId: string): Promise<number>;
  markKicked(playerId: string, kicked: boolean): Promise<void>;
}

export function createPlayerRepo(prisma: PrismaClient): PlayerRepo {
  return {
    async findByRoll(matchId, rollNumber, college) {
      const row = await prisma.player.findUnique({
        where: {
          matchId_rollNumber_college: { matchId, rollNumber, college },
        },
        include: { team: { select: { joinCode: true } } },
      });
      return row ? mapPlayer(row) : null;
    },

    async findById(playerId) {
      const row = await prisma.player.findUnique({
        where: { id: playerId },
        include: { team: { select: { joinCode: true } } },
      });
      return row ? mapPlayer(row) : null;
    },

    async listByMatch(matchId) {
      const rows = await prisma.player.findMany({
        where: { matchId },
        orderBy: { createdAt: "asc" },
        include: { team: { select: { joinCode: true } } },
      });
      return rows.map(mapPlayer);
    },

    async listTeamsByMatch(matchId) {
      const rows = await prisma.team.findMany({
        where: { matchId },
        include: { _count: { select: { players: { where: { kicked: false } } } } },
      });
      return rows.map((t) => ({
        id: t.id,
        matchId: t.matchId,
        name: t.name,
        normalizedName: t.normalizedName,
        joinCode: t.joinCode,
        badgeId: t.badgeId,
        memberCount: t._count.players,
      }));
    },

    async findTeamByNormalizedName(matchId, normalizedName) {
      const t = await prisma.team.findUnique({
        where: { matchId_normalizedName: { matchId, normalizedName } },
        include: { _count: { select: { players: { where: { kicked: false } } } } },
      });
      if (!t) return null;
      return {
        id: t.id,
        matchId: t.matchId,
        name: t.name,
        normalizedName: t.normalizedName,
        joinCode: t.joinCode,
        badgeId: t.badgeId,
        memberCount: t._count.players,
      };
    },

    async findTeamByJoinCode(matchId, joinCode) {
      const t = await prisma.team.findUnique({
        where: { matchId_joinCode: { matchId, joinCode } },
        include: { _count: { select: { players: { where: { kicked: false } } } } },
      });
      if (!t) return null;
      return {
        id: t.id,
        matchId: t.matchId,
        name: t.name,
        normalizedName: t.normalizedName,
        joinCode: t.joinCode,
        badgeId: t.badgeId,
        memberCount: t._count.players,
      };
    },

    async createTeam(input) {
      const t = await prisma.team.create({
        data: {
          matchId: input.matchId,
          name: input.name,
          normalizedName: input.normalizedName,
          joinCode: input.joinCode,
          badgeId: input.badgeId,
        },
      });
      return {
        id: t.id,
        matchId: t.matchId,
        name: t.name,
        normalizedName: t.normalizedName,
        joinCode: t.joinCode,
        badgeId: t.badgeId,
        memberCount: 0,
      };
    },

    async createPlayer(input) {
      const row = await prisma.player.create({
        data: {
          matchId: input.matchId,
          teamDbId: input.teamDbId,
          rollNumber: input.rollNumber,
          college: input.college,
          name: input.name,
          teamId: input.teamId,
          teamName: input.teamName,
          teamMembers: input.teamMembers,
          avatarId: input.avatarId,
          purseRemaining: input.purseRemaining,
        },
        include: { team: { select: { joinCode: true } } },
      });
      return mapPlayer(row);
    },

    async incrementSessionVersion(playerId) {
      const updated = await prisma.player.update({
        where: { id: playerId },
        data: { sessionVersion: { increment: 1 } },
        select: { sessionVersion: true },
      });
      return updated.sessionVersion;
    },

    async markKicked(playerId, kicked) {
      await prisma.player.update({
        where: { id: playerId },
        data: { kicked },
      });
    },
  };
}
