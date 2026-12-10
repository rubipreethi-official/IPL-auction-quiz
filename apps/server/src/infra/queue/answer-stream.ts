import type Redis from "ioredis";
import type { PlayerAnswerValue, PowerUpType } from "@ipl-quiz/shared";
import type { Prisma, PrismaClient } from "../../generated/client/index.js";
import type { AppLogger } from "../logger/index.js";

export const ANSWER_STREAM_KEY = "stream:answers";
export const ANSWER_GROUP_NAME = "answer-persisters";

export interface PersistAnswerRecord {
  matchId: string;
  playerId: string;
  questionId: string;
  selectedAnswer: PlayerAnswerValue;
  attemptNumber: number;
  bidAmount: number;
  powerUpUsed: PowerUpType | null;
  isCorrect: boolean;
  pointsAwarded: number;
  responseTimeMs: number;
  answeredAtIso: string;
  playerTotals: {
    totalScore: number;
    totalResponseMs: number;
    currentStreak: number;
    bestStreak: number;
    purseRemaining: number;
    powerUpsUsed: PowerUpType[];
  };
}

export interface AnswerPersistenceQueue {
  enqueueBatch(records: PersistAnswerRecord[]): Promise<void>;
  startWorker(): Promise<void>;
  flushAndStop(): Promise<void>;
}

const CHUNK_SIZE = 50;

export function createAnswerStreamQueue(
  redis: Redis,
  prisma: PrismaClient,
  logger: AppLogger,
  consumerName: string = `worker-${process.pid}`,
): AnswerPersistenceQueue {
  let running = false;
  let timer: NodeJS.Timeout | null = null;
  let drainingPromise: Promise<void> | null = null;

  async function ensureGroup() {
    try {
      await redis.xgroup("CREATE", ANSWER_STREAM_KEY, ANSWER_GROUP_NAME, "0", "MKSTREAM");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (!msg.includes("BUSYGROUP")) {
        throw err;
      }
    }
  }

  async function persistBatch(records: PersistAnswerRecord[]) {
    if (records.length === 0) return;

    await prisma.$transaction(async (tx) => {
      await tx.answer.createMany({
        data: records.map((r) => ({
          matchId: r.matchId,
          playerId: r.playerId,
          questionId: r.questionId,
          selectedAnswer: r.selectedAnswer as unknown as Prisma.InputJsonValue,
          attemptNumber: r.attemptNumber,
          bidAmount: r.bidAmount,
          powerUpUsed: r.powerUpUsed,
          isCorrect: r.isCorrect,
          pointsAwarded: r.pointsAwarded,
          responseTimeMs: r.responseTimeMs,
          answeredAt: new Date(r.answeredAtIso),
        })),
        skipDuplicates: true,
      });

      for (const r of records) {
        await tx.player.updateMany({
          where: { id: r.playerId, matchId: r.matchId },
          data: {
            totalScore: r.playerTotals.totalScore,
            totalResponseMs: r.playerTotals.totalResponseMs,
            currentStreak: r.playerTotals.currentStreak,
            bestStreak: r.playerTotals.bestStreak,
            purseRemaining: r.playerTotals.purseRemaining,
            powerUpsUsed: r.playerTotals.powerUpsUsed as unknown as Prisma.InputJsonValue,
          },
        });
      }
    });
  }

  async function drainFromId(startId: string) {
    const raw = (await redis.xreadgroup(
      "GROUP",
      ANSWER_GROUP_NAME,
      consumerName,
      "COUNT",
      "20",
      "STREAMS",
      ANSWER_STREAM_KEY,
      startId,
    )) as Array<[string, Array<[string, string[]]>]> | null;

    if (!raw || raw.length === 0) return 0;

    let processed = 0;
    for (const [, entries] of raw) {
      for (const [entryId, fields] of entries) {
        const payloadIdx = fields.findIndex((f) => f === "payload");
        const payloadJson = payloadIdx >= 0 ? fields[payloadIdx + 1] : undefined;
        if (payloadJson) {
          const parsed = JSON.parse(payloadJson) as PersistAnswerRecord[];
          await persistBatch(parsed);
        }
        await redis.xack(ANSWER_STREAM_KEY, ANSWER_GROUP_NAME, entryId);
        processed++;
      }
    }
    return processed;
  }

  async function drainAllOnce() {
    if (drainingPromise) return drainingPromise;
    drainingPromise = (async () => {
      try {
        await ensureGroup();
        // Recover unacknowledged messages first (e.g., after crash/restart), then read new ones
        while ((await drainFromId("0-0")) > 0) {
          // continue draining pending
        }
        while ((await drainFromId(">")) > 0) {
          // continue draining new
        }
      } catch (err) {
        logger.error({ err }, "Error draining answer persistence stream");
      } finally {
        drainingPromise = null;
      }
    })();
    return drainingPromise;
  }

  return {
    async enqueueBatch(records) {
      if (records.length === 0) return;
      const pipeline = redis.pipeline();
      for (let i = 0; i < records.length; i += CHUNK_SIZE) {
        const chunk = records.slice(i, i + CHUNK_SIZE);
        pipeline.xadd(ANSWER_STREAM_KEY, "*", "payload", JSON.stringify(chunk));
      }
      await pipeline.exec();
      if (running) {
        void drainAllOnce();
      }
    },

    async startWorker() {
      await ensureGroup();
      running = true;
      await drainAllOnce();
      timer = setInterval(() => {
        if (running) {
          void drainAllOnce();
        }
      }, 15_000);
    },

    async flushAndStop() {
      running = false;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      await drainAllOnce();
    },
  };
}
