import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { IMPORT_TEMPLATE_CSV, parseQuestionImportFile } from "./csv-import.js";
import { parseQuestionsFromPlainText } from "./doc-extract.js";
import { createQuizService } from "./quiz.service.js";
import type { QuizRepo } from "./quiz.repo.js";

describe("CSV & Excel question import", () => {
  it("parses the official CSV template cleanly with zero errors", async () => {
    const result = await parseQuestionImportFile(
      Buffer.from(IMPORT_TEMPLATE_CSV, "utf8"),
      "template.csv",
    );
    expect(result.errors).toEqual([]);
    expect(result.questions).toHaveLength(4);
    expect(result.questions[0]?.type).toBe("MCQ");
    expect(result.questions[1]?.type).toBe("TRUE_FALSE");
    expect(result.questions[2]?.type).toBe("GUESS_PRICE");
    expect(result.questions[3]?.type).toBe("IMAGE");
  });

  it("reports row-level errors for invalid CSV rows", async () => {
    const badCsv = [
      "type,prompt,optionA,optionB,optionC,optionD,correct,durationSec,basePoints,isPowerplay,imageUrl,explanation",
      'MCQ,"Only two options",Opt1,Opt2,,,A,20,500,false,,""',
      'TRUE_FALSE,"Bad bool",,,,,maybe,15,500,false,,""',
      'GUESS_PRICE,"Bad price",,,,,notanumber,15,500,false,,""',
      'IMAGE,"Missing image",A,B,C,D,B,15,500,false,,""',
    ].join("\n");

    const result = await parseQuestionImportFile(Buffer.from(badCsv, "utf8"), "bad.csv");
    expect(result.questions).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThanOrEqual(4);
    expect(result.errors.map((e) => e.row)).toEqual(expect.arrayContaining([2, 3, 4, 5]));
  });

  it("parses an Excel (.xlsx) workbook in memory", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Questions");
    ws.addRow([
      "type",
      "prompt",
      "optionA",
      "optionB",
      "optionC",
      "optionD",
      "correct",
      "durationSec",
      "basePoints",
      "isPowerplay",
      "imageUrl",
      "explanation",
    ]);
    ws.addRow([
      "MCQ",
      "Which cap honors the top wicket-taker?",
      "Orange Cap",
      "Purple Cap",
      "Blue Cap",
      "Gold Cap",
      "B",
      20,
      500,
      "false",
      "",
      "Purple Cap is awarded to the leading wicket-taker.",
    ]);

    const raw = await wb.xlsx.writeBuffer();
    const result = await parseQuestionImportFile(Buffer.from(raw), "questions.xlsx");
    expect(result.errors).toEqual([]);
    expect(result.questions).toHaveLength(1);
    expect(result.questions[0]?.correctAnswer).toEqual({ kind: "OPTION_INDEX", index: 1 });
  });
});

describe("quiz service rules", () => {
  function makeStubRepo(overrides: Partial<QuizRepo> = {}): QuizRepo {
    return {
      listQuizzes: async () => [],
      findQuizDetail: async () => ({
        id: "11111111-1111-4111-8111-111111111111",
        title: "Sample",
        description: "",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        questions: [
          {
            id: "q1",
            quizId: "11111111-1111-4111-8111-111111111111",
            orderIndex: 0,
            type: "TRUE_FALSE",
            prompt: "Q1?",
            imageUrl: null,
            options: ["True", "False"],
            correctAnswer: { kind: "BOOLEAN", value: true },
            durationSec: 15,
            basePoints: 500,
            isPowerplay: false,
            explanation: "",
          },
          {
            id: "q2",
            quizId: "11111111-1111-4111-8111-111111111111",
            orderIndex: 1,
            type: "TRUE_FALSE",
            prompt: "Q2?",
            imageUrl: null,
            options: ["True", "False"],
            correctAnswer: { kind: "BOOLEAN", value: false },
            durationSec: 15,
            basePoints: 500,
            isPowerplay: false,
            explanation: "",
          },
        ],
      }),
      countQuizMatches: async () => 1,
      createQuiz: async () => {
        throw new Error("unused");
      },
      updateQuiz: async () => null,
      deleteQuiz: async () => true,
      duplicateQuiz: async () => null,
      addQuestion: async () => {
        throw new Error("unused");
      },
      bulkAddQuestions: async () => [],
      findQuestion: async () => null,
      updateQuestion: async () => null,
      deleteQuestion: async () => true,
      reorderQuestions: async (_quizId, ids) =>
        ids.map((id, idx) => ({
          id,
          quizId: "11111111-1111-4111-8111-111111111111",
          orderIndex: idx,
          type: "TRUE_FALSE",
          prompt: id,
          imageUrl: null,
          options: ["True", "False"],
          correctAnswer: { kind: "BOOLEAN", value: true },
          durationSec: 15,
          basePoints: 500,
          isPowerplay: false,
          explanation: "",
        })),
      ...overrides,
    };
  }

  it("blocks deleting a quiz with existing matches", async () => {
    const svc = createQuizService(makeStubRepo({ countQuizMatches: async () => 2 }));
    await expect(svc.deleteQuiz("11111111-1111-4111-8111-111111111111")).rejects.toMatchObject({
      code: "CONFLICT",
      statusCode: 409,
    });
  });

  it("validates reorder payload contains exact question IDs", async () => {
    const svc = createQuizService(makeStubRepo());
    await expect(
      svc.reorderQuestions("11111111-1111-4111-8111-111111111111", ["q1"]),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    const reordered = await svc.reorderQuestions("11111111-1111-4111-8111-111111111111", [
      "q2",
      "q1",
    ]);
    expect(reordered.map((q) => q.id)).toEqual(["q2", "q1"]);
  });

  it("extracts numbered MCQ and True/False questions from plain document text fallback", () => {
    const sampleDocText = [
      "1. What is the radius of the T20 inner fielding circle?",
      "A) 20 yards",
      "B) 25 yards",
      "C) 30 yards",
      "D) 35 yards",
      "Answer: C",
      "Explanation: Standard inner ring is 30 yards.",
      "",
      "2. True or False: Only four overseas players are allowed in a playing XI.",
      "Answer: True",
    ].join("\n");

    const res = parseQuestionsFromPlainText(sampleDocText);
    expect(res.warnings).toEqual([]);
    expect(res.questions).toHaveLength(2);
    expect(res.questions[0]?.correctAnswer).toEqual({ kind: "OPTION_INDEX", index: 2 });
    expect(res.questions[0]?.basePoints).toBe(1000);
    expect(res.questions[0]?.durationSec).toBe(30);
    expect(res.questions[1]?.type).toBe("TRUE_FALSE");
  });

  it("handles parenthesized answers, text-only answers, and single-line options in pattern parser", () => {
    const docText = [
      "1. Who was the first-ever captain to win the Orange Cap?",
      "(A) Adam Gilchrist",
      "(B) Rohit Sharma",
      "(C) Sachin Tendulkar",
      "(D) MS Dhoni",
      "Answer: (C) Sachin Tendular",
      "",
      "Q.2 Who was the captain of the opposition?",
      "(A) MS Dhoni (B) Gautam Gambhir (C) Virat Kohli (D) Suresh Raina",
      "Ans: Gautam Gambhir",
    ].join("\n");

    const res = parseQuestionsFromPlainText(docText);
    expect(res.warnings).toEqual([]);
    expect(res.questions).toHaveLength(2);
    expect(res.questions[0]?.correctAnswer).toEqual({ kind: "OPTION_INDEX", index: 2 });
    expect(res.questions[1]?.correctAnswer).toEqual({ kind: "OPTION_INDEX", index: 1 });
  });
});
