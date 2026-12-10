import dotenv from "dotenv";
import path from "node:path";
import { z } from "zod";

dotenv.config({ path: path.resolve(import.meta.dirname, "../../../../.env") });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default("0.0.0.0"),
  CORS_ORIGINS: z.string().default("http://localhost:5173,http://localhost:8080"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://iplquiz:iplquiz_dev_pass@localhost:5433/ipl_auction_quiz?schema=public"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6380"),
  SESSION_SECRET: z
    .string()
    .min(16)
    .default("dev-session-secret-change-me-at-least-32-chars"),
  PLAYER_TOKEN_SECRET: z
    .string()
    .min(16)
    .default("dev-player-token-secret-change-me-at-least-32-chars"),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  SEED_ADMIN_EMAIL: z.string().email().default("admin@iplquiz.local"),
  SEED_ADMIN_PASSWORD: z.string().min(8).default("ChangeMe123!"),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-2.5-flash"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  return envSchema.parse(raw);
}
