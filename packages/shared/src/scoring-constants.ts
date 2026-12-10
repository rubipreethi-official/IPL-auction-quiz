/**
 * Central scoring and gameplay constants shared by client and server.
 * Server remains the authoritative source during live matches.
 */
export const SCORING_CONSTANTS = {
  BASE_CORRECT_POINTS: 1_000,
  MAX_SPEED_BONUS_POINTS: 500,
  STREAK_BONUS_PER_LEVEL: 50,
  MAX_STREAK_BONUS_POINTS: 250,
  STREAK_THRESHOLD: 2,
  POWERPLAY_MULTIPLIER: 2,
  /**
   * Right to Match (RTM) protects against accidental taps:
   * - If 1st tap was already correct, player keeps 100% points (no penalty).
   * - If 1st tap was wrong, RTM unlocks a 2nd attempt at 50% points.
   */
  RTM_SECOND_ATTEMPT_MULTIPLIER: 0.5,
  GUESS_PRICE_TOLERANCE_RATIO: 0.25,
  DEFAULT_STARTING_PURSE: 1_000,
  MAX_BID_PER_QUESTION: 500,
  BID_STEP: 50,
  QUESTION_COUNTDOWN_MS: 3_000,
  ALL_ANSWERED_LOCK_DELAY_MS: 600,
  LOCK_TO_REVEAL_DELAY_MS: 1_000,
  REVEAL_DISPLAY_MS: 5_000,
  LEADERBOARD_DISPLAY_MS: 5_000,
  MIN_QUESTION_DURATION_SEC: 5,
  MAX_QUESTION_DURATION_SEC: 120,
  DEFAULT_QUESTION_DURATION_SEC: 30,
  LEADERBOARD_TOP_LIMIT: 10,
  MAX_RESPONSE_TIME_MS_FOR_TIEBREAK: 999_999_999,
} as const;
