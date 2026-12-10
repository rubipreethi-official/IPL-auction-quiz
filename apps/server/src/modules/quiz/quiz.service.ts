import type {
  CreateQuestionInput,
  CreateQuizInput,
  DocumentExtractResponse,
  QuestionDto,
  QuizDetailDto,
  QuizSummaryDto,
  UpdateQuestionInput,
  UpdateQuizInput,
} from "@ipl-quiz/shared";
import { AppError } from "../../infra/errors/app-error.js";
import { parseQuestionImportFile } from "./csv-import.js";
import { extractQuestionsFromDocument } from "./doc-extract.js";
import type { QuizRepo } from "./quiz.repo.js";

function normalizeQuestionOptions<T extends CreateQuestionInput>(input: T): T {
  if (input.type === "TRUE_FALSE") {
    return { ...input, options: ["True", "False"], imageUrl: null };
  }
  if (input.type === "GUESS_PRICE") {
    return { ...input, options: [], imageUrl: null };
  }
  return input;
}

export interface QuizService {
  listQuizzes(): Promise<QuizSummaryDto[]>;
  getQuiz(quizId: string): Promise<QuizDetailDto>;
  createQuiz(adminId: string, input: CreateQuizInput): Promise<QuizDetailDto>;
  updateQuiz(quizId: string, input: UpdateQuizInput): Promise<QuizDetailDto>;
  deleteQuiz(quizId: string): Promise<void>;
  duplicateQuiz(quizId: string, adminId: string): Promise<QuizDetailDto>;
  addQuestion(quizId: string, input: CreateQuestionInput): Promise<QuestionDto>;
  updateQuestion(
    quizId: string,
    questionId: string,
    input: UpdateQuestionInput,
  ): Promise<QuestionDto>;
  deleteQuestion(quizId: string, questionId: string): Promise<void>;
  reorderQuestions(quizId: string, questionIds: string[]): Promise<QuestionDto[]>;
  importQuestions(quizId: string, buffer: Buffer, filename: string): Promise<QuestionDto[]>;
  extractDocumentQuestions(
    quizId: string,
    buffer: Buffer,
    filename: string,
  ): Promise<DocumentExtractResponse>;
  bulkAddQuestions(quizId: string, inputs: CreateQuestionInput[]): Promise<QuestionDto[]>;
}

export function createQuizService(
  repo: QuizRepo,
  geminiConfig?: { apiKey?: string; model?: string },
): QuizService {
  async function requireQuiz(quizId: string): Promise<QuizDetailDto> {
    const quiz = await repo.findQuizDetail(quizId);
    if (!quiz) {
      throw new AppError("NOT_FOUND", "Quiz not found.", 404);
    }
    return quiz;
  }

  return {
    async listQuizzes() {
      return repo.listQuizzes();
    },

    async getQuiz(quizId) {
      return requireQuiz(quizId);
    },

    async createQuiz(adminId, input) {
      return repo.createQuiz(adminId, input);
    },

    async updateQuiz(quizId, input) {
      const updated = await repo.updateQuiz(quizId, input);
      if (!updated) {
        throw new AppError("NOT_FOUND", "Quiz not found.", 404);
      }
      return updated;
    },

    async deleteQuiz(quizId) {
      await requireQuiz(quizId);
      const matchCount = await repo.countQuizMatches(quizId);
      if (matchCount > 0) {
        throw new AppError(
          "CONFLICT",
          "Cannot delete a quiz that has existing matches. Duplicate or delete its match data first.",
          409,
        );
      }
      await repo.deleteQuiz(quizId);
    },

    async duplicateQuiz(quizId, adminId) {
      const copy = await repo.duplicateQuiz(quizId, adminId);
      if (!copy) {
        throw new AppError("NOT_FOUND", "Quiz not found.", 404);
      }
      return copy;
    },

    async addQuestion(quizId, input) {
      await requireQuiz(quizId);
      return repo.addQuestion(quizId, normalizeQuestionOptions(input));
    },

    async updateQuestion(quizId, questionId, input) {
      const updated = await repo.updateQuestion(
        quizId,
        questionId,
        normalizeQuestionOptions(input),
      );
      if (!updated) {
        throw new AppError("NOT_FOUND", "Question not found in this quiz.", 404);
      }
      return updated;
    },

    async deleteQuestion(quizId, questionId) {
      const deleted = await repo.deleteQuestion(quizId, questionId);
      if (!deleted) {
        throw new AppError("NOT_FOUND", "Question not found in this quiz.", 404);
      }
    },

    async reorderQuestions(quizId, questionIds) {
      const quiz = await requireQuiz(quizId);
      const existingIds = new Set(quiz.questions.map((q) => q.id));
      const submittedIds = new Set(questionIds);

      if (
        existingIds.size !== submittedIds.size ||
        questionIds.length !== existingIds.size ||
        questionIds.some((id) => !existingIds.has(id))
      ) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Reorder payload must contain every question ID of the quiz exactly once.",
          400,
        );
      }

      return repo.reorderQuestions(quizId, questionIds);
    },

    async importQuestions(quizId, buffer, filename) {
      await requireQuiz(quizId);
      let parsed: Awaited<ReturnType<typeof parseQuestionImportFile>>;
      try {
        parsed = await parseQuestionImportFile(buffer, filename);
      } catch (err) {
        if (err instanceof Error && err.message === "UNSUPPORTED_FORMAT") {
          throw new AppError(
            "VALIDATION_ERROR",
            "Only .csv and .xlsx files are supported.",
            400,
          );
        }
        throw new AppError("VALIDATION_ERROR", "Could not parse uploaded spreadsheet.", 400);
      }

      if (parsed.errors.length > 0) {
        throw new AppError(
          "VALIDATION_ERROR",
          `Import failed with ${parsed.errors.length} row error(s). Fix the highlighted rows and retry.`,
          400,
          { rowErrors: parsed.errors },
        );
      }

      return repo.bulkAddQuestions(quizId, parsed.questions);
    },

    async extractDocumentQuestions(quizId, buffer, filename) {
      await requireQuiz(quizId);
      try {
        return await extractQuestionsFromDocument(buffer, filename, geminiConfig);
      } catch (err) {
        if (err instanceof Error && err.message === "UNSUPPORTED_DOC_FORMAT") {
          throw new AppError(
            "VALIDATION_ERROR",
            "Only .docx, .pdf, .txt, and .md documents are supported for extraction.",
            400,
          );
        }
        throw new AppError(
          "VALIDATION_ERROR",
          err instanceof Error ? `Extraction failed: ${err.message}` : "Failed to extract document.",
          400,
        );
      }
    },

    async bulkAddQuestions(quizId, inputs) {
      await requireQuiz(quizId);
      return repo.bulkAddQuestions(
        quizId,
        inputs.map((q) => normalizeQuestionOptions(q)),
      );
    },
  };
}
