import { describe, expect, it } from "vitest";
import { encodeLeaderboardScore } from "../scoring/scoring.service.js";

/**
 * Pure ranking test verifying that higher score ranks first and lower totalResponseMs wins ties,
 * matching the Redis ZSET ordering semantics used by leaderboard.redis.ts.
 */
describe("leaderboard ranking semantics", () => {
  it("ranks players by score DESC, then response time ASC, and extracts top 10 + self", () => {
    const players = Array.from({ length: 15 }, (_, idx) => ({
      id: `p-${idx + 1}`,
      totalScore: idx < 2 ? 2000 : 2000 - idx * 100,
      totalResponseMs: idx === 0 ? 5000 : idx === 1 ? 3000 : 4000 + idx * 100,
    }));

    const sorted = [...players].sort(
      (a, b) =>
        encodeLeaderboardScore(b.totalScore, b.totalResponseMs) -
        encodeLeaderboardScore(a.totalScore, a.totalResponseMs),
    );

    // p-2 (2000 pts, 3000ms) beats p-1 (2000 pts, 5000ms)
    expect(sorted[0]?.id).toBe("p-2");
    expect(sorted[1]?.id).toBe("p-1");
    expect(sorted.slice(0, 10)).toHaveLength(10);
    expect(sorted.findIndex((p) => p.id === "p-15") + 1).toBe(15);
  });
});
