import {
  SCORING_CONSTANTS,
  type MatchStatus,
  type MatchTransitionAction,
} from "@ipl-quiz/shared";
import { AppError } from "../../infra/errors/app-error.js";

export type PausableStatus =
  | "QUESTION_COUNTDOWN"
  | "ANSWERING"
  | "LOCKED"
  | "REVEAL"
  | "LEADERBOARD";

export interface MatchStateSnapshot {
  status: MatchStatus;
  prevStatus: PausableStatus | null;
  questionIdx: number;
  phaseEndsAtMs: number | null;
  pausedRemainingMs: number | null;
}

export interface TransitionContext {
  totalQuestions: number;
  currentQuestionDurationSec: number;
  nowMs: number;
}

function isPausable(status: MatchStatus): status is PausableStatus {
  return (
    status === "QUESTION_COUNTDOWN" ||
    status === "ANSWERING" ||
    status === "LOCKED" ||
    status === "REVEAL" ||
    status === "LEADERBOARD"
  );
}

/**
 * Pure explicit finite-state machine for live matches.
 * Rejects every invalid transition with INVALID_STATE_TRANSITION (409).
 */
export function transitionMatchState(
  current: MatchStateSnapshot,
  action: MatchTransitionAction,
  ctx: TransitionContext,
): MatchStateSnapshot {
  const { status, prevStatus, questionIdx, phaseEndsAtMs, pausedRemainingMs } = current;
  const { totalQuestions, currentQuestionDurationSec, nowMs } = ctx;

  if (status === "ENDED") {
    throw new AppError("INVALID_STATE_TRANSITION", "Match has already ended.", 409);
  }

  if (action === "END") {
    return {
      status: "ENDED",
      prevStatus: null,
      questionIdx,
      phaseEndsAtMs: null,
      pausedRemainingMs: null,
    };
  }

  if (action === "PAUSE") {
    if (!isPausable(status)) {
      throw new AppError(
        "INVALID_STATE_TRANSITION",
        `Cannot pause match while in ${status} state.`,
        409,
      );
    }
    const remaining =
      phaseEndsAtMs !== null ? Math.max(0, phaseEndsAtMs - nowMs) : null;
    return {
      status: "PAUSED",
      prevStatus: status,
      questionIdx,
      phaseEndsAtMs: null,
      pausedRemainingMs: remaining,
    };
  }

  if (action === "RESUME") {
    if (status !== "PAUSED" || !prevStatus) {
      throw new AppError("INVALID_STATE_TRANSITION", "Match is not paused.", 409);
    }
    const nextEndsAt =
      pausedRemainingMs !== null ? nowMs + pausedRemainingMs : null;
    return {
      status: prevStatus,
      prevStatus: null,
      questionIdx,
      phaseEndsAtMs: nextEndsAt,
      pausedRemainingMs: null,
    };
  }

  const effectiveStatus = status === "PAUSED" && prevStatus ? prevStatus : status;

  switch (action) {
    case "START": {
      if (effectiveStatus !== "LOBBY") {
        throw new AppError(
          "INVALID_STATE_TRANSITION",
          `START is only allowed from LOBBY (current: ${status}).`,
          409,
        );
      }
      if (totalQuestions <= 0) {
        throw new AppError(
          "INVALID_STATE_TRANSITION",
          "Cannot start a match whose quiz has zero questions.",
          409,
        );
      }
      return {
        status: "QUESTION_COUNTDOWN",
        prevStatus: null,
        questionIdx: 0,
        phaseEndsAtMs: nowMs + SCORING_CONSTANTS.QUESTION_COUNTDOWN_MS,
        pausedRemainingMs: null,
      };
    }

    case "SKIP": {
      if (effectiveStatus === "QUESTION_COUNTDOWN") {
        return {
          status: "ANSWERING",
          prevStatus: null,
          questionIdx,
          phaseEndsAtMs: nowMs + currentQuestionDurationSec * 1000,
          pausedRemainingMs: null,
        };
      }
      if (effectiveStatus === "ANSWERING") {
        return {
          status: "LOCKED",
          prevStatus: null,
          questionIdx,
          phaseEndsAtMs: null,
          pausedRemainingMs: null,
        };
      }
      throw new AppError(
        "INVALID_STATE_TRANSITION",
        `SKIP is only allowed during QUESTION_COUNTDOWN or ANSWERING (current: ${status}).`,
        409,
      );
    }

    case "REVEAL": {
      if (effectiveStatus !== "ANSWERING" && effectiveStatus !== "LOCKED") {
        throw new AppError(
          "INVALID_STATE_TRANSITION",
          `REVEAL is only allowed from ANSWERING or LOCKED (current: ${status}).`,
          409,
        );
      }
      return {
        status: "REVEAL",
        prevStatus: null,
        questionIdx,
        phaseEndsAtMs: null,
        pausedRemainingMs: null,
      };
    }

    case "NEXT": {
      if (effectiveStatus === "REVEAL") {
        return {
          status: "LEADERBOARD",
          prevStatus: null,
          questionIdx,
          phaseEndsAtMs: null,
          pausedRemainingMs: null,
        };
      }
      if (effectiveStatus === "LEADERBOARD") {
        const nextIdx = questionIdx + 1;
        if (nextIdx >= totalQuestions) {
          return {
            status: "FINAL_PODIUM",
            prevStatus: null,
            questionIdx,
            phaseEndsAtMs: null,
            pausedRemainingMs: null,
          };
        }
        return {
          status: "QUESTION_COUNTDOWN",
          prevStatus: null,
          questionIdx: nextIdx,
          phaseEndsAtMs: nowMs + SCORING_CONSTANTS.QUESTION_COUNTDOWN_MS,
          pausedRemainingMs: null,
        };
      }
      throw new AppError(
        "INVALID_STATE_TRANSITION",
        `NEXT is only allowed from REVEAL or LEADERBOARD (current: ${status}).`,
        409,
      );
    }
  }
}
