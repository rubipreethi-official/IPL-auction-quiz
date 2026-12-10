import { describe, expect, it } from "vitest";
import { computeMatchAwards } from "./awards.service.js";

describe("post-match awards", () => {
  it("computes Orange Cap, Purple Cap, Fastest Finger, and Best Comeback accurately", () => {
    const questions = [
      { id: "q1", orderIndex: 0, durationSec: 20 },
      { id: "q2", orderIndex: 1, durationSec: 20 },
      { id: "q3", orderIndex: 2, durationSec: 20 },
      { id: "q4", orderIndex: 3, durationSec: 20 },
    ];

    const players = [
      {
        id: "p1",
        name: "Aarav",
        teamId: "deccan-mavericks",
        teamName: "Team A",
        totalScore: 2400,
        totalResponseMs: 12_000,
      },
      {
        id: "p2",
        name: "Diya",
        teamId: "coastal-strikers",
        teamName: "Team B",
        totalScore: 2200,
        totalResponseMs: 8_000,
      },
      {
        id: "p3",
        name: "Kabir",
        teamId: "aravalli-royals",
        teamName: "Team C",
        totalScore: 1900,
        totalResponseMs: 18_000,
      },
    ];

    // Aarav leads early; Diya is fastest; Kabir starts 0/2 in 1st half then gets 1900 in 2nd half (Best Comeback!)
    const answers = [
      // Q1 & Q2 (1st half)
      { playerId: "p1", questionId: "q1", isCorrect: true, pointsAwarded: 900, responseTimeMs: 3000 },
      { playerId: "p1", questionId: "q2", isCorrect: true, pointsAwarded: 900, responseTimeMs: 3000 },
      { playerId: "p2", questionId: "q1", isCorrect: true, pointsAwarded: 950, responseTimeMs: 1500 },
      { playerId: "p2", questionId: "q2", isCorrect: false, pointsAwarded: 0, responseTimeMs: 5000 },
      { playerId: "p3", questionId: "q1", isCorrect: false, pointsAwarded: 0, responseTimeMs: 6000 },
      { playerId: "p3", questionId: "q2", isCorrect: false, pointsAwarded: 0, responseTimeMs: 6000 },
      // Q3 & Q4 (2nd half)
      { playerId: "p1", questionId: "q3", isCorrect: true, pointsAwarded: 600, responseTimeMs: 3000 },
      { playerId: "p1", questionId: "q4", isCorrect: false, pointsAwarded: 0, responseTimeMs: 3000 },
      { playerId: "p2", questionId: "q3", isCorrect: true, pointsAwarded: 650, responseTimeMs: 750 },
      { playerId: "p2", questionId: "q4", isCorrect: true, pointsAwarded: 600, responseTimeMs: 750 },
      { playerId: "p3", questionId: "q3", isCorrect: true, pointsAwarded: 950, responseTimeMs: 3000 },
      { playerId: "p3", questionId: "q4", isCorrect: true, pointsAwarded: 950, responseTimeMs: 3000 },
    ];

    const awards = computeMatchAwards(players, answers, questions);
    const byType = new Map(awards.map((a) => [a.type, a]));

    expect(byType.get("ORANGE_CAP")?.winnerName).toBe("Team A");
    expect(byType.get("PURPLE_CAP")?.winnerName).toBe("Team A");
    expect(byType.get("FASTEST_FINGER")?.winnerName).toBe("Team B");
    expect(byType.get("BEST_COMEBACK")?.winnerName).toBe("Team C");
  });
});
