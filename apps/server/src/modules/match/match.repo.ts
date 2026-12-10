import type { Prisma, PrismaClient } from "../../generated/client/index.js";
import type {
  MatchSettings,
  MatchStatus,
  MatchSummaryDto,
  QuestionDto,
} from "@ipl-quiz/shared";

export interface CachedQuizSnapshot {
  quizId: string;
  quizTitle: string;
  questions: QuestionDto[];
}

export interface MatchDbRecord {
  id: string;
  quizId: string;
  quizTitle: string;
  code: string;
  status: MatchStatus;
  settings: MatchSettings;
  currentQuestionIdx: number;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  questions: QuestionDto[];
}

export interface MatchResultsRawRecord {
  matchId: string;
  code: string;
  quizTitle: string;
  status: MatchStatus;
  questions: QuestionDto[];
  players: Array<{
    id: string;
    name: string;
    rollNumber: string;
    college: string;
    teamId: string;
    teamDbId: string | null;
    teamName: string;
    teamMembers: string[];
    avatarId: string;
    totalScore: number;
    totalResponseMs: number;
    currentStreak: number;
    bestStreak: number;
    purseRemaining: number;
  }>;
  answers: Array<{
    playerId: string;
    questionId: string;
    isCorrect: boolean;
    pointsAwarded: number;
    responseTimeMs: number;
  }>;
}

export interface MatchRepo {
  findActiveCodeExists(code: string): Promise<boolean>;
  createMatch(input: {
    quizId: string;
    code: string;
    settings: MatchSettings;
  }): Promise<MatchDbRecord>;
  listMatches(): Promise<MatchSummaryDto[]>;
  findMatchById(matchId: string): Promise<MatchDbRecord | null>;
  findActiveMatchByCode(code: string): Promise<MatchDbRecord | null>;
  getMatchResultsRaw(matchId: string): Promise<MatchResultsRawRecord | null>;
  updateMatchProgress(
    matchId: string,
    data: {
      status: MatchStatus;
      currentQuestionIdx: number;
      startedAt?: Date;
      endedAt?: Date;
    },
  ): Promise<void>;
  updateMatchSettings(matchId: string, settings: MatchSettings): Promise<void>;
  deleteMatch(matchId: string): Promise<boolean>;
}

function mapQuestions(
  rows: Array<{
    id: string;
    quizId: string;
    orderIndex: number;
    type: QuestionDto["type"];
    prompt: string;
    imageUrl: string | null;
    options: Prisma.JsonValue;
    correctAnswer: Prisma.JsonValue;
    durationSec: number;
    basePoints: number;
    isPowerplay: boolean;
    explanation: string;
  }>,
): QuestionDto[] {
  return rows.map((q) => ({
    id: q.id,
    quizId: q.quizId,
    orderIndex: q.orderIndex,
    type: q.type,
    prompt: q.prompt,
    imageUrl: q.imageUrl,
    options: (Array.isArray(q.options) ? q.options : []) as string[],
    correctAnswer: q.correctAnswer as QuestionDto["correctAnswer"],
    durationSec: q.durationSec,
    basePoints: q.basePoints,
    isPowerplay: q.isPowerplay,
    explanation: q.explanation,
  }));
}

export function createMatchRepo(prisma: PrismaClient): MatchRepo {
  return {
    async findActiveCodeExists(code) {
      const count = await prisma.match.count({
        where: {
          code,
          status: { not: "ENDED" },
        },
      });
      return count > 0;
    },

    async createMatch({ quizId, code, settings }) {
      const created = await prisma.match.create({
        data: {
          quizId,
          code,
          status: "LOBBY",
          settings: settings as unknown as Prisma.InputJsonValue,
        },
        include: {
          quiz: {
            include: {
              questions: { orderBy: { orderIndex: "asc" } },
            },
          },
        },
      });

      return {
        id: created.id,
        quizId: created.quizId,
        quizTitle: created.quiz.title,
        code: created.code,
        status: created.status,
        settings: created.settings as unknown as MatchSettings,
        currentQuestionIdx: created.currentQuestionIdx,
        createdAt: created.createdAt.toISOString(),
        startedAt: created.startedAt ? created.startedAt.toISOString() : null,
        endedAt: created.endedAt ? created.endedAt.toISOString() : null,
        questions: mapQuestions(created.quiz.questions),
      };
    },

    async listMatches() {
      const rows = await prisma.match.findMany({
        orderBy: { createdAt: "desc" },
        take: 50,
        include: {
          quiz: {
            select: {
              title: true,
              _count: { select: { questions: true } },
            },
          },
          _count: { select: { players: true } },
        },
      });

      return rows.map((m) => ({
        id: m.id,
        quizId: m.quizId,
        quizTitle: m.quiz.title,
        code: m.code,
        status: m.status,
        settings: m.settings as unknown as MatchSettings,
        currentQuestionIdx: m.currentQuestionIdx,
        questionCount: m.quiz._count.questions,
        playerCount: m._count.players,
        createdAt: m.createdAt.toISOString(),
        startedAt: m.startedAt ? m.startedAt.toISOString() : null,
        endedAt: m.endedAt ? m.endedAt.toISOString() : null,
      }));
    },

    async findMatchById(matchId) {
      const row = await prisma.match.findUnique({
        where: { id: matchId },
        include: {
          quiz: {
            include: {
              questions: { orderBy: { orderIndex: "asc" } },
            },
          },
        },
      });
      if (!row) return null;

      return {
        id: row.id,
        quizId: row.quizId,
        quizTitle: row.quiz.title,
        code: row.code,
        status: row.status,
        settings: row.settings as unknown as MatchSettings,
        currentQuestionIdx: row.currentQuestionIdx,
        createdAt: row.createdAt.toISOString(),
        startedAt: row.startedAt ? row.startedAt.toISOString() : null,
        endedAt: row.endedAt ? row.endedAt.toISOString() : null,
        questions: mapQuestions(row.quiz.questions),
      };
    },

    async findActiveMatchByCode(code) {
      const row = await prisma.match.findFirst({
        where: { code, status: { not: "ENDED" } },
        orderBy: { createdAt: "desc" },
        include: {
          quiz: {
            include: {
              questions: { orderBy: { orderIndex: "asc" } },
            },
          },
        },
      });
      if (!row) return null;

      return {
        id: row.id,
        quizId: row.quizId,
        quizTitle: row.quiz.title,
        code: row.code,
        status: row.status,
        settings: row.settings as unknown as MatchSettings,
        currentQuestionIdx: row.currentQuestionIdx,
        createdAt: row.createdAt.toISOString(),
        startedAt: row.startedAt ? row.startedAt.toISOString() : null,
        endedAt: row.endedAt ? row.endedAt.toISOString() : null,
        questions: mapQuestions(row.quiz.questions),
      };
    },

    async updateMatchProgress(matchId, data) {
      await prisma.match.update({
        where: { id: matchId },
        data: {
          status: data.status,
          currentQuestionIdx: data.currentQuestionIdx,
          ...(data.startedAt ? { startedAt: data.startedAt } : {}),
          ...(data.endedAt ? { endedAt: data.endedAt } : {}),
        },
      });
    },

    async updateMatchSettings(matchId, settings) {
      await prisma.match.update({
        where: { id: matchId },
        data: { settings: settings as unknown as Prisma.InputJsonValue },
      });
    },

    async deleteMatch(matchId) {
      const res = await prisma.match.deleteMany({ where: { id: matchId } });
      return res.count > 0;
    },

    async getMatchResultsRaw(matchId) {
      const row = await prisma.match.findUnique({
        where: { id: matchId },
        include: {
          quiz: {
            include: { questions: { orderBy: { orderIndex: "asc" } } },
          },
          players: {
            where: { kicked: false },
            orderBy: [{ totalScore: "desc" }, { totalResponseMs: "asc" }],
          },
          answers: {
            select: {
              playerId: true,
              questionId: true,
              isCorrect: true,
              pointsAwarded: true,
              responseTimeMs: true,
            },
          },
        },
      });
      if (!row) return null;
      return {
        matchId: row.id,
        code: row.code,
        quizTitle: row.quiz.title,
        status: row.status,
        questions: mapQuestions(row.quiz.questions),
        players: row.players.map((p) => ({
          id: p.id,
          name: p.name,
          rollNumber: p.rollNumber,
          college: p.college,
          teamId: p.teamId,
          teamDbId: p.teamDbId,
          teamName: p.teamName,
          teamMembers: Array.isArray(p.teamMembers)
            ? p.teamMembers.filter((m): m is string => typeof m === "string")
            : [],
          avatarId: p.avatarId,
          totalScore: p.totalScore,
          totalResponseMs: p.totalResponseMs,
          currentStreak: p.currentStreak,
          bestStreak: p.bestStreak,
          purseRemaining: p.purseRemaining,
        })),
        answers: row.answers,
      };
    },
  };
}
