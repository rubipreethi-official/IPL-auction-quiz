import { describe, expect, it } from "vitest";
import {
  calculateQuestionScore,
  encodeLeaderboardScore,
  evaluateAnswerCorrectness,
} from "./scoring.service.js";

describe("scoring engine", () => {
  const mcqQuestion = {
    correctAnswer: { kind: "OPTION_INDEX" as const, index: 2 },
    basePoints: 1000,
    durationSec: 30,
    isPowerplay: false,
  };

  it("awards base + speed bonus scaled by time remaining", () => {
    const instant = calculateQuestionScore({
      question: mcqQuestion,
      submittedAnswer: { kind: "OPTION_INDEX", index: 2 },
      responseTimeMs: 0,
      effectiveDurationMs: 30_000,
      previousStreak: 0,
      isPowerplayEnabled: false,
      bidAmount: 0,
      usedRtmSecondAttempt: false,
    });
    expect(instant).toEqual({
      isCorrect: true,
      pointsEarned: 1500,
      newStreak: 1,
      purseDelta: 0,
    });

    const halfTime = calculateQuestionScore({
      question: mcqQuestion,
      submittedAnswer: { kind: "OPTION_INDEX", index: 2 },
      responseTimeMs: 15_000,
      effectiveDurationMs: 30_000,
      previousStreak: 0,
      isPowerplayEnabled: false,
      bidAmount: 0,
      usedRtmSecondAttempt: false,
    });
    expect(halfTime.pointsEarned).toBe(1250);
  });

  it("adds streak bonus, powerplay 2x, RTM 0.5x, and bid bonus", () => {
    const res = calculateQuestionScore({
      question: { ...mcqQuestion, isPowerplay: true },
      submittedAnswer: { kind: "OPTION_INDEX", index: 2 },
      responseTimeMs: 15_000,
      effectiveDurationMs: 30_000,
      previousStreak: 2, // newStreak = 3 -> +100 streak bonus
      isPowerplayEnabled: true,
      bidAmount: 200,
      usedRtmSecondAttempt: true,
    });
    // (1000 + 250) * 2 (powerplay) = 2500; * 0.5 (RTM) = 1250; + 100 (streak) + 200 (bid) = 1550
    expect(res).toEqual({
      isCorrect: true,
      pointsEarned: 1550,
      newStreak: 3,
      purseDelta: 200,
    });
  });

  it("resets streak and awards 0 on wrong or missing answer", () => {
    const wrong = calculateQuestionScore({
      question: mcqQuestion,
      submittedAnswer: { kind: "OPTION_INDEX", index: 0 },
      responseTimeMs: 1_000,
      effectiveDurationMs: 20_000,
      previousStreak: 4,
      isPowerplayEnabled: false,
      bidAmount: 150,
      usedRtmSecondAttempt: false,
    });
    expect(wrong).toEqual({
      isCorrect: false,
      pointsEarned: 0,
      newStreak: 0,
      purseDelta: 0,
    });
  });

  it("scores GUESS_PRICE within tolerance band", () => {
    const exact = evaluateAnswerCorrectness(
      { kind: "PRICE", target: 20, unit: "Cr", toleranceRatio: 0.25 },
      { kind: "PRICE", value: 20 },
    );
    expect(exact).toEqual({ isCorrect: true, accuracyRatio: 1 });

    const outside = evaluateAnswerCorrectness(
      { kind: "PRICE", target: 20, unit: "Cr", toleranceRatio: 0.25 },
      { kind: "PRICE", value: 30 },
    );
    expect(outside).toEqual({ isCorrect: false, accuracyRatio: 0 });
  });

  it("breaks score ties by lower total response time", () => {
    const fast = encodeLeaderboardScore(2000, 4500);
    const slow = encodeLeaderboardScore(2000, 9000);
    const higherScore = encodeLeaderboardScore(2001, 50000);

    expect(fast).toBeGreaterThan(slow);
    expect(higherScore).toBeGreaterThan(fast);
  });
});
