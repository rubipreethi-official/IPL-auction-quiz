import pino from "pino";

export function createLogger(level: string = "info") {
  return pino({
    level,
    redact: {
      paths: ["req.headers.cookie", "req.headers.authorization", "password", "passwordHash"],
      censor: "[REDACTED]",
    },
    base: { service: "ipl-auction-quiz-server" },
  });
}

export type AppLogger = ReturnType<typeof createLogger>;
