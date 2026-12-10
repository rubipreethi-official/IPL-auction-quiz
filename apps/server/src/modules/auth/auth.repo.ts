import type { PrismaClient } from "../../generated/client/index.js";

export interface AdminRecord {
  id: string;
  email: string;
  passwordHash: string;
}

export interface AuthRepo {
  findByEmail(email: string): Promise<AdminRecord | null>;
  findById(id: string): Promise<{ id: string; email: string } | null>;
  syncEnvAdmin(email: string, passwordHash: string): Promise<{ id: string; email: string }>;
}

export function createAuthRepo(prisma: PrismaClient): AuthRepo {
  return {
    async findByEmail(email: string) {
      return prisma.admin.findUnique({
        where: { email: email.toLowerCase() },
        select: { id: true, email: true, passwordHash: true },
      });
    },
    async findById(id: string) {
      return prisma.admin.findUnique({
        where: { id },
        select: { id: true, email: true },
      });
    },
    async syncEnvAdmin(email: string, passwordHash: string) {
      const normalized = email.trim().toLowerCase();
      const existingByEmail = await prisma.admin.findUnique({
        where: { email: normalized },
        select: { id: true, email: true },
      });
      if (existingByEmail) {
        return prisma.admin.update({
          where: { id: existingByEmail.id },
          data: { passwordHash },
          select: { id: true, email: true },
        });
      }

      const allAdmins = await prisma.admin.findMany({
        orderBy: { createdAt: "asc" },
        select: { id: true },
        take: 2,
      });
      if (allAdmins.length === 1 && allAdmins[0]) {
        return prisma.admin.update({
          where: { id: allAdmins[0].id },
          data: { email: normalized, passwordHash },
          select: { id: true, email: true },
        });
      }

      return prisma.admin.create({
        data: { email: normalized, passwordHash },
        select: { id: true, email: true },
      });
    },
  };
}
