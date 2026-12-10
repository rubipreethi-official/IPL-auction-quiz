import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  bulkCreateQuestionsSchema,
  createQuestionSchema,
  createQuizSchema,
  reorderQuestionsSchema,
  updateQuestionSchema,
  updateQuizSchema,
} from "@ipl-quiz/shared";
import { AppError } from "../../infra/errors/app-error.js";
import { createAdminGuards } from "../auth/auth.guard.js";
import type { AuthService } from "../auth/auth.service.js";
import { IMPORT_TEMPLATE_CSV } from "./csv-import.js";
import type { QuizService } from "./quiz.service.js";

const quizIdParamSchema = z.object({ quizId: z.string().uuid() });
const questionParamSchema = z.object({
  quizId: z.string().uuid(),
  questionId: z.string().uuid(),
});

export interface QuizRoutesDeps {
  quizService: QuizService;
  authService: AuthService;
}

export function registerQuizRoutes(app: FastifyInstance, deps: QuizRoutesDeps) {
  const { quizService, authService } = deps;
  const { requireAdmin, requireCsrf } = createAdminGuards(authService);

  app.register(async (scoped) => {
    scoped.addHook("preHandler", requireAdmin);
    scoped.addHook("preHandler", requireCsrf);

    scoped.get("/api/quizzes", async () => {
      const quizzes = await quizService.listQuizzes();
      return { quizzes };
    });

    scoped.post("/api/quizzes", async (request, reply) => {
      const input = createQuizSchema.parse(request.body);
      const quiz = await quizService.createQuiz(request.admin!.id, input);
      return reply.status(201).send({ quiz });
    });

    scoped.get("/api/quizzes/import-template", async (_request, reply) => {
      return reply
        .header("Content-Type", "text/csv; charset=utf-8")
        .header("Content-Disposition", 'attachment; filename="ipl-quiz-template.csv"')
        .send(IMPORT_TEMPLATE_CSV);
    });

    scoped.get("/api/quizzes/:quizId", async (request) => {
      const { quizId } = quizIdParamSchema.parse(request.params);
      const quiz = await quizService.getQuiz(quizId);
      return { quiz };
    });

    scoped.patch("/api/quizzes/:quizId", async (request) => {
      const { quizId } = quizIdParamSchema.parse(request.params);
      const input = updateQuizSchema.parse(request.body);
      const quiz = await quizService.updateQuiz(quizId, input);
      return { quiz };
    });

    scoped.delete("/api/quizzes/:quizId", async (request, reply) => {
      const { quizId } = quizIdParamSchema.parse(request.params);
      await quizService.deleteQuiz(quizId);
      return reply.status(204).send();
    });

    scoped.post("/api/quizzes/:quizId/duplicate", async (request, reply) => {
      const { quizId } = quizIdParamSchema.parse(request.params);
      const quiz = await quizService.duplicateQuiz(quizId, request.admin!.id);
      return reply.status(201).send({ quiz });
    });

    scoped.post("/api/quizzes/:quizId/questions", async (request, reply) => {
      const { quizId } = quizIdParamSchema.parse(request.params);
      const input = createQuestionSchema.parse(request.body);
      const question = await quizService.addQuestion(quizId, input);
      return reply.status(201).send({ question });
    });

    scoped.patch("/api/quizzes/:quizId/questions/:questionId", async (request) => {
      const { quizId, questionId } = questionParamSchema.parse(request.params);
      const input = updateQuestionSchema.parse(request.body);
      const question = await quizService.updateQuestion(quizId, questionId, input);
      return { question };
    });

    scoped.delete("/api/quizzes/:quizId/questions/:questionId", async (request, reply) => {
      const { quizId, questionId } = questionParamSchema.parse(request.params);
      await quizService.deleteQuestion(quizId, questionId);
      return reply.status(204).send();
    });

    scoped.post("/api/quizzes/:quizId/questions/reorder", async (request) => {
      const { quizId } = quizIdParamSchema.parse(request.params);
      const input = reorderQuestionsSchema.parse(request.body);
      const questions = await quizService.reorderQuestions(quizId, input.questionIds);
      return { questions };
    });

    scoped.post("/api/quizzes/:quizId/import", async (request, reply) => {
      const { quizId } = quizIdParamSchema.parse(request.params);
      const file = await request.file();
      if (!file) {
        throw new AppError("VALIDATION_ERROR", "Missing spreadsheet file upload.", 400);
      }
      const buffer = await file.toBuffer();
      const imported = await quizService.importQuestions(quizId, buffer, file.filename);
      return reply.status(201).send({ importedCount: imported.length, questions: imported });
    });

    scoped.post("/api/quizzes/:quizId/extract-document", async (request) => {
      const { quizId } = quizIdParamSchema.parse(request.params);
      const file = await request.file();
      if (!file) {
        throw new AppError("VALIDATION_ERROR", "Missing Word (.docx) or PDF (.pdf) file upload.", 400);
      }
      const buffer = await file.toBuffer();
      return quizService.extractDocumentQuestions(quizId, buffer, file.filename);
    });

    scoped.post("/api/quizzes/:quizId/questions/bulk", async (request, reply) => {
      const { quizId } = quizIdParamSchema.parse(request.params);
      const input = bulkCreateQuestionsSchema.parse(request.body);
      const created = await quizService.bulkAddQuestions(quizId, input.questions);
      return reply.status(201).send({ importedCount: created.length, questions: created });
    });
  });
}
