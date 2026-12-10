import type { Prisma, PrismaClient } from "../../generated/client/index.js";
import type {
  CreateQuestionInput,
  CreateQuizInput,
  QuestionDto,
  QuizDetailDto,
  QuizSummaryDto,
  UpdateQuestionInput,
  UpdateQuizInput,
} from "@ipl-quiz/shared";

function mapQuestion(row: {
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
}): QuestionDto {
  return {
    id: row.id,
    quizId: row.quizId,
    orderIndex: row.orderIndex,
    type: row.type,
    prompt: row.prompt,
    imageUrl: row.imageUrl,
    options: (Array.isArray(row.options) ? row.options : []) as string[],
    correctAnswer: row.correctAnswer as QuestionDto["correctAnswer"],
    durationSec: row.durationSec,
    basePoints: row.basePoints,
    isPowerplay: row.isPowerplay,
    explanation: row.explanation,
  };
}

export interface QuizRepo {
  listQuizzes(): Promise<QuizSummaryDto[]>;
  findQuizDetail(quizId: string): Promise<QuizDetailDto | null>;
  countQuizMatches(quizId: string): Promise<number>;
  createQuiz(createdById: string, input: CreateQuizInput): Promise<QuizDetailDto>;
  updateQuiz(quizId: string, input: UpdateQuizInput): Promise<QuizDetailDto | null>;
  deleteQuiz(quizId: string): Promise<boolean>;
  duplicateQuiz(quizId: string, createdById: string): Promise<QuizDetailDto | null>;
  addQuestion(quizId: string, input: CreateQuestionInput): Promise<QuestionDto>;
  bulkAddQuestions(quizId: string, inputs: CreateQuestionInput[]): Promise<QuestionDto[]>;
  findQuestion(quizId: string, questionId: string): Promise<QuestionDto | null>;
  updateQuestion(
    quizId: string,
    questionId: string,
    input: UpdateQuestionInput,
  ): Promise<QuestionDto | null>;
  deleteQuestion(quizId: string, questionId: string): Promise<boolean>;
  reorderQuestions(quizId: string, questionIds: string[]): Promise<QuestionDto[]>;
}

export function createQuizRepo(prisma: PrismaClient): QuizRepo {
  return {
    async listQuizzes() {
      const quizzes = await prisma.quiz.findMany({
        orderBy: { updatedAt: "desc" },
        include: {
          _count: {
            select: { questions: true, matches: true },
          },
        },
      });
      return quizzes.map((q) => ({
        id: q.id,
        title: q.title,
        description: q.description,
        questionCount: q._count.questions,
        matchCount: q._count.matches,
        createdAt: q.createdAt.toISOString(),
        updatedAt: q.updatedAt.toISOString(),
      }));
    },

    async findQuizDetail(quizId) {
      const quiz = await prisma.quiz.findUnique({
        where: { id: quizId },
        include: {
          questions: { orderBy: { orderIndex: "asc" } },
        },
      });
      if (!quiz) return null;
      return {
        id: quiz.id,
        title: quiz.title,
        description: quiz.description,
        createdAt: quiz.createdAt.toISOString(),
        updatedAt: quiz.updatedAt.toISOString(),
        questions: quiz.questions.map(mapQuestion),
      };
    },

    async countQuizMatches(quizId) {
      return prisma.match.count({ where: { quizId } });
    },

    async createQuiz(createdById, input) {
      const quiz = await prisma.quiz.create({
        data: {
          title: input.title,
          description: input.description,
          createdById,
        },
        include: { questions: true },
      });
      return {
        id: quiz.id,
        title: quiz.title,
        description: quiz.description,
        createdAt: quiz.createdAt.toISOString(),
        updatedAt: quiz.updatedAt.toISOString(),
        questions: [],
      };
    },

    async updateQuiz(quizId, input) {
      const exists = await prisma.quiz.findUnique({ where: { id: quizId }, select: { id: true } });
      if (!exists) return null;
      const quiz = await prisma.quiz.update({
        where: { id: quizId },
        data: {
          title: input.title,
          description: input.description,
        },
        include: { questions: { orderBy: { orderIndex: "asc" } } },
      });
      return {
        id: quiz.id,
        title: quiz.title,
        description: quiz.description,
        createdAt: quiz.createdAt.toISOString(),
        updatedAt: quiz.updatedAt.toISOString(),
        questions: quiz.questions.map(mapQuestion),
      };
    },

    async deleteQuiz(quizId) {
      const res = await prisma.quiz.deleteMany({ where: { id: quizId } });
      return res.count > 0;
    },

    async duplicateQuiz(quizId, createdById) {
      const source = await prisma.quiz.findUnique({
        where: { id: quizId },
        include: { questions: { orderBy: { orderIndex: "asc" } } },
      });
      if (!source) return null;

      const copy = await prisma.quiz.create({
        data: {
          title: `${source.title} (Copy)`,
          description: source.description,
          createdById,
          questions: {
            create: source.questions.map((q) => ({
              orderIndex: q.orderIndex,
              type: q.type,
              prompt: q.prompt,
              imageUrl: q.imageUrl,
              options: q.options as Prisma.InputJsonValue,
              correctAnswer: q.correctAnswer as Prisma.InputJsonValue,
              durationSec: q.durationSec,
              basePoints: q.basePoints,
              isPowerplay: q.isPowerplay,
              explanation: q.explanation,
            })),
          },
        },
        include: { questions: { orderBy: { orderIndex: "asc" } } },
      });

      return {
        id: copy.id,
        title: copy.title,
        description: copy.description,
        createdAt: copy.createdAt.toISOString(),
        updatedAt: copy.updatedAt.toISOString(),
        questions: copy.questions.map(mapQuestion),
      };
    },

    async addQuestion(quizId, input) {
      return prisma.$transaction(async (tx) => {
        const agg = await tx.question.aggregate({
          where: { quizId },
          _max: { orderIndex: true },
        });
        const nextIndex = (agg._max.orderIndex ?? -1) + 1;
        const created = await tx.question.create({
          data: {
            quizId,
            orderIndex: nextIndex,
            type: input.type,
            prompt: input.prompt,
            imageUrl: input.imageUrl ?? null,
            options: input.options as Prisma.InputJsonValue,
            correctAnswer: input.correctAnswer as Prisma.InputJsonValue,
            durationSec: input.durationSec,
            basePoints: input.basePoints,
            isPowerplay: input.isPowerplay,
            explanation: input.explanation,
          },
        });
        return mapQuestion(created);
      });
    },

    async bulkAddQuestions(quizId, inputs) {
      return prisma.$transaction(async (tx) => {
        const agg = await tx.question.aggregate({
          where: { quizId },
          _max: { orderIndex: true },
        });
        let nextIndex = (agg._max.orderIndex ?? -1) + 1;
        const createdList: QuestionDto[] = [];
        for (const input of inputs) {
          const created = await tx.question.create({
            data: {
              quizId,
              orderIndex: nextIndex++,
              type: input.type,
              prompt: input.prompt,
              imageUrl: input.imageUrl ?? null,
              options: input.options as Prisma.InputJsonValue,
              correctAnswer: input.correctAnswer as Prisma.InputJsonValue,
              durationSec: input.durationSec,
              basePoints: input.basePoints,
              isPowerplay: input.isPowerplay,
              explanation: input.explanation,
            },
          });
          createdList.push(mapQuestion(created));
        }
        return createdList;
      });
    },

    async findQuestion(quizId, questionId) {
      const q = await prisma.question.findFirst({
        where: { id: questionId, quizId },
      });
      return q ? mapQuestion(q) : null;
    },

    async updateQuestion(quizId, questionId, input) {
      const existing = await prisma.question.findFirst({
        where: { id: questionId, quizId },
        select: { id: true },
      });
      if (!existing) return null;

      const updated = await prisma.question.update({
        where: { id: questionId },
        data: {
          type: input.type,
          prompt: input.prompt,
          imageUrl: input.imageUrl ?? null,
          options: input.options as Prisma.InputJsonValue,
          correctAnswer: input.correctAnswer as Prisma.InputJsonValue,
          durationSec: input.durationSec,
          basePoints: input.basePoints,
          isPowerplay: input.isPowerplay,
          explanation: input.explanation,
          ...(input.orderIndex !== undefined ? { orderIndex: input.orderIndex } : {}),
        },
      });
      return mapQuestion(updated);
    },

    async deleteQuestion(quizId, questionId) {
      return prisma.$transaction(async (tx) => {
        const deleted = await tx.question.deleteMany({
          where: { id: questionId, quizId },
        });
        if (deleted.count === 0) return false;

        const remaining = await tx.question.findMany({
          where: { quizId },
          orderBy: { orderIndex: "asc" },
          select: { id: true },
        });
        for (let i = 0; i < remaining.length; i++) {
          const item = remaining[i];
          if (item) {
            await tx.question.update({
              where: { id: item.id },
              data: { orderIndex: i },
            });
          }
        }
        return true;
      });
    },

    async reorderQuestions(quizId, questionIds) {
      return prisma.$transaction(async (tx) => {
        for (let i = 0; i < questionIds.length; i++) {
          const id = questionIds[i];
          if (id) {
            await tx.question.updateMany({
              where: { id, quizId },
              data: { orderIndex: i },
            });
          }
        }
        const rows = await tx.question.findMany({
          where: { quizId },
          orderBy: { orderIndex: "asc" },
        });
        return rows.map(mapQuestion);
      });
    },
  };
}
