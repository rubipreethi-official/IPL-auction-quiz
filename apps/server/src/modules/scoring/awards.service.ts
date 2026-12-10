import type { MatchAward } from "@ipl-quiz/shared";
import { encodeLeaderboardScore } from "./scoring.service.js";

export interface AwardPlayerInput {
  id: string;
  name: string;
  teamId: string;
  teamName: string;
  totalScore: number;
  totalResponseMs: number;
}

export interface AwardAnswerInput {
  playerId: string;
  questionId: string;
  isCorrect: boolean;
  pointsAwarded: number;
  responseTimeMs: number;
}

export interface AwardQuestionInput {
  id: string;
  orderIndex: number;
  durationSec: number;
}

/**
 * Pure deterministic award computation for post-match & final podium:
 * - Orange Cap: Top total score
 * - Purple Cap: Most correct answers
 * - Fastest Finger: Lowest avg response time across correct answers
 * - Best Comeback: Largest rank climb from match midpoint to final standings
 */
export function computeMatchAwards(
  players: readonly AwardPlayerInput[],
  answers: readonly AwardAnswerInput[],
  questions: readonly AwardQuestionInput[],
): MatchAward[] {
  if (players.length === 0) return [];

  const awards: MatchAward[] = [];
  const sortedFinal = [...players].sort(
    (a, b) =>
      encodeLeaderboardScore(b.totalScore, b.totalResponseMs) -
      encodeLeaderboardScore(a.totalScore, a.totalResponseMs),
  );

  // 1. Orange Cap (Top Score)
  const orange = sortedFinal[0];
  if (orange) {
    awards.push({
      type: "ORANGE_CAP",
      title: "Orange Cap",
      description: "Highest overall score in the match",
      winnerPlayerId: orange.id,
      winnerName: orange.teamName || orange.name,
      winnerTeamId: orange.teamId,
      metricLabel: `${orange.totalScore} pts`,
    });
  }

  // Build per-player answer aggregates
  const correctCounts = new Map<string, number>();
  const correctTimeTotals = new Map<string, number>();
  const answerByPlayerQuestion = new Map<string, AwardAnswerInput>();

  for (const ans of answers) {
    answerByPlayerQuestion.set(`${ans.playerId}:${ans.questionId}`, ans);
    if (ans.isCorrect) {
      correctCounts.set(ans.playerId, (correctCounts.get(ans.playerId) ?? 0) + 1);
      correctTimeTotals.set(
        ans.playerId,
        (correctTimeTotals.get(ans.playerId) ?? 0) + ans.responseTimeMs,
      );
    }
  }

  // 2. Purple Cap (Most Correct Answers)
  const purpleSorted = [...sortedFinal].sort((a, b) => {
    const diff = (correctCounts.get(b.id) ?? 0) - (correctCounts.get(a.id) ?? 0);
    if (diff !== 0) return diff;
    return (
      encodeLeaderboardScore(b.totalScore, b.totalResponseMs) -
      encodeLeaderboardScore(a.totalScore, a.totalResponseMs)
    );
  });
  const purple = purpleSorted[0];
  if (purple && (correctCounts.get(purple.id) ?? 0) > 0) {
    awards.push({
      type: "PURPLE_CAP",
      title: "Purple Cap",
      description: "Most correct answers across the innings",
      winnerPlayerId: purple.id,
      winnerName: purple.teamName || purple.name,
      winnerTeamId: purple.teamId,
      metricLabel: `${correctCounts.get(purple.id) ?? 0}/${questions.length} correct`,
    });
  }

  // 3. Fastest Finger (Lowest avg response time on correct answers)
  const minCorrectForFastest = questions.length >= 2 ? 2 : 1;
  const eligibleFastest = sortedFinal.filter(
    (p) => (correctCounts.get(p.id) ?? 0) >= minCorrectForFastest,
  );
  const fastestPool =
    eligibleFastest.length > 0
      ? eligibleFastest
      : sortedFinal.filter((p) => (correctCounts.get(p.id) ?? 0) >= 1);

  if (fastestPool.length > 0) {
    const fastestSorted = [...fastestPool].sort((a, b) => {
      const avgA = (correctTimeTotals.get(a.id) ?? 0) / (correctCounts.get(a.id) ?? 1);
      const avgB = (correctTimeTotals.get(b.id) ?? 0) / (correctCounts.get(b.id) ?? 1);
      if (avgA !== avgB) return avgA - avgB;
      return b.totalScore - a.totalScore;
    });
    const fastest = fastestSorted[0]!;
    const avgMs =
      (correctTimeTotals.get(fastest.id) ?? 0) / (correctCounts.get(fastest.id) ?? 1);
    awards.push({
      type: "FASTEST_FINGER",
      title: "Fastest Finger",
      description: "Quickest average speed on correct answers",
      winnerPlayerId: fastest.id,
      winnerName: fastest.teamName || fastest.name,
      winnerTeamId: fastest.teamId,
      metricLabel: `${(avgMs / 1000).toFixed(2)}s avg`,
    });
  }

  // 4. Best Comeback (Biggest rank jump from midpoint to final)
  if (questions.length >= 2 && players.length >= 2) {
    const orderedQuestions = [...questions].sort((a, b) => a.orderIndex - b.orderIndex);
    const midpointCount = Math.floor(orderedQuestions.length / 2);
    const firstHalfQs = orderedQuestions.slice(0, midpointCount);
    const secondHalfQs = orderedQuestions.slice(midpointCount);

    const midStandings = players.map((p) => {
      let score = 0;
      let timeMs = 0;
      for (const q of firstHalfQs) {
        const ans = answerByPlayerQuestion.get(`${p.id}:${q.id}`);
        if (ans) {
          score += ans.pointsAwarded;
          timeMs += ans.responseTimeMs;
        } else {
          timeMs += q.durationSec * 1000;
        }
      }
      return { player: p, score, timeMs };
    });

    midStandings.sort(
      (a, b) =>
        encodeLeaderboardScore(b.score, b.timeMs) - encodeLeaderboardScore(a.score, a.timeMs),
    );

    const midRankMap = new Map<string, number>();
    midStandings.forEach((entry, idx) => midRankMap.set(entry.player.id, idx + 1));

    const secondHalfPoints = new Map<string, number>();
    for (const p of players) {
      let pts = 0;
      for (const q of secondHalfQs) {
        const ans = answerByPlayerQuestion.get(`${p.id}:${q.id}`);
        if (ans) pts += ans.pointsAwarded;
      }
      secondHalfPoints.set(p.id, pts);
    }

    let bestWinner: { player: AwardPlayerInput; climb: number; secondHalfPts: number } | null =
      null;
    sortedFinal.forEach((p, finalIdx) => {
      const finalRank = finalIdx + 1;
      const midRank = midRankMap.get(p.id) ?? finalRank;
      const climb = midRank - finalRank;
      const shPts = secondHalfPoints.get(p.id) ?? 0;

      if (
        !bestWinner ||
        climb > bestWinner.climb ||
        (climb === bestWinner.climb && shPts > bestWinner.secondHalfPts)
      ) {
        bestWinner = { player: p, climb, secondHalfPts: shPts };
      }
    });

    if (bestWinner) {
      const chosen = bestWinner as {
        player: AwardPlayerInput;
        climb: number;
        secondHalfPts: number;
      };
      awards.push({
        type: "BEST_COMEBACK",
        title: "Best Comeback",
        description: "Biggest surge in the second half of the match",
        winnerPlayerId: chosen.player.id,
        winnerName: chosen.player.teamName || chosen.player.name,
        winnerTeamId: chosen.player.teamId,
        metricLabel:
          chosen.climb > 0
            ? `+${chosen.climb} rank climb`
            : `+${chosen.secondHalfPts} 2nd-half pts`,
      });
    }
  }

  return awards;
}
