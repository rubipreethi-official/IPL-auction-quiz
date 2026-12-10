import dotenv from "dotenv";
import path from "node:path";
import { defineConfig } from "prisma/config";

dotenv.config({ path: path.resolve(import.meta.dirname, "../../.env") });
dotenv.config();

const fallbackUrl =
  "postgresql://iplquiz:iplquiz_dev_pass@localhost:5433/ipl_auction_quiz?schema=public";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env.DATABASE_URL ?? fallbackUrl,
  },
});
