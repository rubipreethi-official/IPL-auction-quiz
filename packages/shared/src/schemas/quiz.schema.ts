import { z } from "zod";
import { QUESTION_TYPES } from "../types.js";
import { SCORING_CONSTANTS } from "../scoring-constants.js";

export const questionCorrectAnswerSchema = z.discriminatedUnion("kind", [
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
    target: z.number().nonnegative(),
    unit: z.string().trim().min(1).max(20).default("Cr"),
    toleranceRatio: z
      .number()
      .min(0.01)
      .max(1)
      .default(SCORING_CONSTANTS.GUESS_PRICE_TOLERANCE_RATIO),
  }),
]);

export type QuestionCorrectAnswer = z.infer<typeof questionCorrectAnswerSchema>;

export const createQuestionSchema = z
  .strictObject({
    type: z.enum(QUESTION_TYPES),
    prompt: z.string().trim().min(3).max(500),
    imageUrl: z
      .string()
      .trim()
      .url()
      .max(500)
      .refine((u) => /^https?:\/\//i.test(u), "Image URL must start with http:// or https://")
      .nullable()
      .optional(),
    options: z.array(z.string().trim().min(1).max(200)).max(4).default([]),
    correctAnswer: questionCorrectAnswerSchema,
    durationSec: z
      .number()
      .int()
      .min(SCORING_CONSTANTS.MIN_QUESTION_DURATION_SEC)
      .max(SCORING_CONSTANTS.MAX_QUESTION_DURATION_SEC)
      .default(SCORING_CONSTANTS.DEFAULT_QUESTION_DURATION_SEC),
    basePoints: z
      .number()
      .int()
      .min(100)
      .max(5000)
      .default(SCORING_CONSTANTS.BASE_CORRECT_POINTS),
    isPowerplay: z.boolean().default(false),
    explanation: z.string().trim().max(1000).default(""),
  })
  .superRefine((val, ctx) => {
    if (val.type === "MCQ" || val.type === "IMAGE") {
      if (val.options.length !== 4) {
        ctx.addIssue({
          code: "custom",
          message: "MCQ and IMAGE questions require exactly 4 options.",
          path: ["options"],
        });
      }
      if (val.correctAnswer.kind !== "OPTION_INDEX") {
        ctx.addIssue({
          code: "custom",
          message: "MCQ and IMAGE questions require an OPTION_INDEX answer.",
          path: ["correctAnswer"],
        });
      }
    }
    if (val.type === "IMAGE" && !val.imageUrl) {
      ctx.addIssue({
        code: "custom",
        message: "IMAGE questions require an imageUrl.",
        path: ["imageUrl"],
      });
    }
    if (val.type === "TRUE_FALSE" && val.correctAnswer.kind !== "BOOLEAN") {
      ctx.addIssue({
        code: "custom",
        message: "TRUE_FALSE questions require a BOOLEAN answer.",
        path: ["correctAnswer"],
      });
    }
    if (val.type === "GUESS_PRICE" && val.correctAnswer.kind !== "PRICE") {
      ctx.addIssue({
        code: "custom",
        message: "GUESS_PRICE questions require a PRICE answer.",
        path: ["correctAnswer"],
      });
    }
  });

export type CreateQuestionInput = z.infer<typeof createQuestionSchema>;

export const updateQuestionSchema = createQuestionSchema.safeExtend({
  orderIndex: z.number().int().min(0).optional(),
});

export type UpdateQuestionInput = z.infer<typeof updateQuestionSchema>;

export const reorderQuestionsSchema = z.strictObject({
  questionIds: z.array(z.string().uuid()).min(1),
});

export type ReorderQuestionsInput = z.infer<typeof reorderQuestionsSchema>;

export const bulkCreateQuestionsSchema = z.strictObject({
  questions: z.array(createQuestionSchema).min(1).max(200),
});

export type BulkCreateQuestionsInput = z.infer<typeof bulkCreateQuestionsSchema>;

export const createQuizSchema = z.strictObject({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).default(""),
});

export type CreateQuizInput = z.infer<typeof createQuizSchema>;

export const updateQuizSchema = z.strictObject({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).optional(),
});

export type UpdateQuizInput = z.infer<typeof updateQuizSchema>;

export const csvQuestionRowSchema = z.strictObject({
  type: z.enum(QUESTION_TYPES),
  prompt: z.string().trim().min(3).max(500),
  optionA: z.string().trim().max(200).optional().default(""),
  optionB: z.string().trim().max(200).optional().default(""),
  optionC: z.string().trim().max(200).optional().default(""),
  optionD: z.string().trim().max(200).optional().default(""),
  correct: z.string().trim().min(1).max(50),
  durationSec: z.coerce
    .number()
    .int()
    .min(SCORING_CONSTANTS.MIN_QUESTION_DURATION_SEC)
    .max(SCORING_CONSTANTS.MAX_QUESTION_DURATION_SEC)
    .default(SCORING_CONSTANTS.DEFAULT_QUESTION_DURATION_SEC),
  basePoints: z.coerce
    .number()
    .int()
    .min(100)
    .max(5000)
    .default(SCORING_CONSTANTS.BASE_CORRECT_POINTS),
  isPowerplay: z
    .union([z.boolean(), z.string()])
    .transform((v) =>
      typeof v === "boolean" ? v : v.trim().toLowerCase() === "true" || v.trim() === "1",
    )
    .default(false),
  imageUrl: z.string().trim().max(500).optional().default(""),
  explanation: z.string().trim().max(1000).optional().default(""),
});

export type CsvQuestionRowInput = z.infer<typeof csvQuestionRowSchema>;
