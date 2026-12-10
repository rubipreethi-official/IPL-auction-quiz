import { describe, expect, it } from "vitest";
import { transitionMatchState, type MatchStateSnapshot } from "./match-state-machine.js";

describe("match state machine", () => {
  const ctx = {
    totalQuestions: 2,
    currentQuestionDurationSec: 20,
    nowMs: 1_000_000,
  };

  it("walks a full match lifecycle from LOBBY to ENDED", () => {
    let state: MatchStateSnapshot = {
      status: "LOBBY",
      prevStatus: null,
      questionIdx: 0,
      phaseEndsAtMs: null,
      pausedRemainingMs: null,
    };

    state = transitionMatchState(state, "START", ctx);
    expect(state.status).toBe("QUESTION_COUNTDOWN");
    expect(state.questionIdx).toBe(0);

    state = transitionMatchState(state, "SKIP", ctx);
    expect(state.status).toBe("ANSWERING");
    expect(state.phaseEndsAtMs).toBe(1_020_000);

    state = transitionMatchState(state, "SKIP", ctx);
    expect(state.status).toBe("LOCKED");

    state = transitionMatchState(state, "REVEAL", ctx);
    expect(state.status).toBe("REVEAL");

    state = transitionMatchState(state, "NEXT", ctx);
    expect(state.status).toBe("LEADERBOARD");

    state = transitionMatchState(state, "NEXT", ctx);
    expect(state.status).toBe("QUESTION_COUNTDOWN");
    expect(state.questionIdx).toBe(1);

    state = transitionMatchState(state, "SKIP", ctx);
    state = transitionMatchState(state, "REVEAL", ctx);
    state = transitionMatchState(state, "NEXT", ctx);
    expect(state.status).toBe("LEADERBOARD");

    state = transitionMatchState(state, "NEXT", ctx);
    expect(state.status).toBe("FINAL_PODIUM");

    state = transitionMatchState(state, "END", ctx);
    expect(state.status).toBe("ENDED");
  });

  it("pauses and resumes preserving remaining milliseconds", () => {
    const answering: MatchStateSnapshot = {
      status: "ANSWERING",
      prevStatus: null,
      questionIdx: 0,
      phaseEndsAtMs: 1_015_000,
      pausedRemainingMs: null,
    };

    const paused = transitionMatchState(answering, "PAUSE", { ...ctx, nowMs: 1_005_000 });
    expect(paused.status).toBe("PAUSED");
    expect(paused.prevStatus).toBe("ANSWERING");
    expect(paused.pausedRemainingMs).toBe(10_000);

    const resumed = transitionMatchState(paused, "RESUME", { ...ctx, nowMs: 1_050_000 });
    expect(resumed.status).toBe("ANSWERING");
    expect(resumed.phaseEndsAtMs).toBe(1_060_000);
  });

  it("rejects invalid transitions cleanly", () => {
    const lobby: MatchStateSnapshot = {
      status: "LOBBY",
      prevStatus: null,
      questionIdx: 0,
      phaseEndsAtMs: null,
      pausedRemainingMs: null,
    };

    expect(() => transitionMatchState(lobby, "REVEAL", ctx)).toThrowError(
      /REVEAL is only allowed/,
    );
    expect(() => transitionMatchState(lobby, "START", { ...ctx, totalQuestions: 0 })).toThrowError(
      /zero questions/,
    );

    const ended = transitionMatchState(lobby, "END", ctx);
    expect(() => transitionMatchState(ended, "START", ctx)).toThrowError(/already ended/);
  });
});
