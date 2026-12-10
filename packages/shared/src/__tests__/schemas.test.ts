import { describe, expect, it } from "vitest";
import {
  FICTIONAL_TEAMS,
  SCORING_CONSTANTS,
  createQuestionSchema,
  joinMatchSchema,
  submitAnswerSchema,
} from "../index.js";

describe("shared schemas", () => {
  it("validates a valid MCQ question", () => {
    const parsed = createQuestionSchema.safeParse({
      type: "MCQ",
      prompt: "Who hit the fastest fifty in our fictional league?",
      options: ["A", "B", "C", "D"],
      correctAnswer: { kind: "OPTION_INDEX", index: 1 },
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects MCQ question without 4 options", () => {
    const parsed = createQuestionSchema.safeParse({
      type: "MCQ",
      prompt: "Incomplete options",
      options: ["A", "B"],
      correctAnswer: { kind: "OPTION_INDEX", index: 0 },
    });
    expect(parsed.success).toBe(false);
  });

  it("validates student join payload with custom team creation and college", () => {
    const parsed = joinMatchSchema.safeParse({
      matchCode: "482910",
      name: "Aarav Sharma",
      rollNumber: "21CS045",
      college: "PSG Tech",
      teamAction: "CREATE",
      teamName: "PSG Strikers",
      teamId: FICTIONAL_TEAMS[0]?.id,
      avatarId: "slugger",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects invalid match code format", () => {
    const parsed = joinMatchSchema.safeParse({
      matchCode: "ABC123",
      name: "Aarav",
      rollNumber: "101",
      teamAction: "CREATE",
      teamName: "Alpha",
      teamId: FICTIONAL_TEAMS[0]?.id,
      avatarId: "slugger",
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects bid above max allowed", () => {
    const parsed = submitAnswerSchema.safeParse({
      matchId: "11111111-1111-4111-8111-111111111111",
      questionIdx: 0,
      answer: { kind: "OPTION_INDEX", index: 0 },
      bidAmount: SCORING_CONSTANTS.MAX_BID_PER_QUESTION + 100,
    });
    expect(parsed.success).toBe(false);
  });
});
