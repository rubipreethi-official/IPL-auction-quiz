import {
  SCORING_CONSTANTS,
  type PlayerAnswerValue,
  type QuestionCorrectAnswer,
  type QuestionDto,
} from "@ipl-quiz/shared";

export interface CorrectnessEvaluation {
  isCorrect: boolean;
  accuracyRatio: number;
}

export interface ScoreCalculationInput {
  question: Pick<QuestionDto, "correctAnswer" | "basePoints" | "durationSec" | "isPowerplay">;
  submittedAnswer: PlayerAnswerValue | null;
  responseTimeMs: number;
  effectiveDurationMs: number;
  previousStreak: number;
  isPowerplayEnabled: boolean;
  bidAmount: number;
  usedRtmSecondAttempt: boolean;
}

export interface ScoreCalculationResult {
  isCorrect: boolean;
  pointsEarned: number;
  newStreak: number;
  purseDelta: number;
}

/**
 * Evaluates answer correctness and closeness ratio [0..1] (used by GUESS_PRICE).
 */
export function evaluateAnswerCorrectness(
  correctAnswer: QuestionCorrectAnswer,
  submitted: PlayerAnswerValue | null,
): CorrectnessEvaluation {
  if (!submitted) {
    return { isCorrect: false, accuracyRatio: 0 };
  }

  if (correctAnswer.kind === "OPTION_INDEX" && submitted.kind === "OPTION_INDEX") {
    const match = correctAnswer.index === submitted.index;
    return { isCorrect: match, accuracyRatio: match ? 1 : 0 };
  }

  if (correctAnswer.kind === "BOOLEAN" && submitted.kind === "BOOLEAN") {
    const match = correctAnswer.value === submitted.value;
    return { isCorrect: match, accuracyRatio: match ? 1 : 0 };
  }

  if (correctAnswer.kind === "PRICE" && submitted.kind === "PRICE") {
    if (correctAnswer.target === 0) {
      const exactZero = submitted.value === 0;
      return { isCorrect: exactZero, accuracyRatio: exactZero ? 1 : 0 };
    }
    const relativeError = Math.abs(submitted.value - correctAnswer.target) / correctAnswer.target;
    if (relativeError > correctAnswer.toleranceRatio) {
      return { isCorrect: false, accuracyRatio: 0 };
    }
    const ratio = Math.max(0.25, 1 - relativeError / correctAnswer.toleranceRatio);
    return { isCorrect: true, accuracyRatio: ratio };
  }

  return { isCorrect: false, accuracyRatio: 0 };
}

/**
 * Pure server-authoritative scoring function.
 */
export function calculateQuestionScore(input: ScoreCalculationInput): ScoreCalculationResult {
  const {
    question,
    submittedAnswer,
    responseTimeMs,
    effectiveDurationMs,
    previousStreak,
    isPowerplayEnabled,
    bidAmount,
    usedRtmSecondAttempt,
  } = input;

  const evalResult = evaluateAnswerCorrectness(question.correctAnswer, submittedAnswer);
  if (!evalResult.isCorrect) {
    return {
      isCorrect: false,
      pointsEarned: 0,
      newStreak: 0,
      // Bid was deducted into escrow on submit; wrong answer forfeits it (0 refund)
      purseDelta: 0,
    };
  }

  const safeDuration = Math.max(1, effectiveDurationMs);
  const clampedElapsed = Math.min(Math.max(0, responseTimeMs), safeDuration);
  const remainingRatio = (safeDuration - clampedElapsed) / safeDuration;

  const base = question.basePoints || SCORING_CONSTANTS.BASE_CORRECT_POINTS;
  const speedBonus = Math.round(SCORING_CONSTANTS.MAX_SPEED_BONUS_POINTS * remainingRatio);
  let earned = Math.round((base + speedBonus) * evalResult.accuracyRatio);

  if (isPowerplayEnabled && question.isPowerplay) {
    earned *= SCORING_CONSTANTS.POWERPLAY_MULTIPLIER;
  }

  if (usedRtmSecondAttempt) {
    earned = Math.round(earned * SCORING_CONSTANTS.RTM_SECOND_ATTEMPT_MULTIPLIER);
  }

  const newStreak = previousStreak + 1;
  if (newStreak >= SCORING_CONSTANTS.STREAK_THRESHOLD) {
    const streakBonus = Math.min(
      (newStreak - 1) * SCORING_CONSTANTS.STREAK_BONUS_PER_LEVEL,
      SCORING_CONSTANTS.MAX_STREAK_BONUS_POINTS,
    );
    earned += streakBonus;
  }

  // Winning confidence bid adds the risked bid as bonus points & returns stake to purse
  if (bidAmount > 0) {
    earned += bidAmount;
  }

  return {
    isCorrect: true,
    pointsEarned: earned,
    newStreak,
    purseDelta: bidAmount,
  };
}

/**
 * Encodes (totalScore DESC, totalResponseMs ASC) into a single Redis ZSET double-precision score.
 * Keeps exact integer precision up to totalScore ~9,000,000.
 */
export function encodeLeaderboardScore(totalScore: number, totalResponseMs: number): number {
  const clampedTime = Math.min(
    Math.max(0, Math.round(totalResponseMs)),
    SCORING_CONSTANTS.MAX_RESPONSE_TIME_MS_FOR_TIEBREAK,
  );
  const timeComponent = SCORING_CONSTANTS.MAX_RESPONSE_TIME_MS_FOR_TIEBREAK - clampedTime;
  return totalScore * 1_000_000_000 + timeComponent;
}
