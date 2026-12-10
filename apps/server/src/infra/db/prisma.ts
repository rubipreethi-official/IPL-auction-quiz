import { PrismaClient } from "../../generated/client/index.js";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";

export interface DbContext {
  prisma: PrismaClient;
  pool: pg.Pool;
  checkHealth: () => Promise<boolean>;
  close: () => Promise<void>;
}

export function createDbContext(databaseUrl: string): DbContext {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  return {
    prisma,
    pool,
    async checkHealth() {
      await prisma.$queryRaw`SELECT 1`;
      return true;
    },
    async close() {
      await prisma.$disconnect();
      await pool.end();
    },
  };
}
