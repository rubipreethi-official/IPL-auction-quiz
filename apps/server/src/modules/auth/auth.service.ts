import crypto from "node:crypto";
import argon2 from "argon2";
import type { AdminUserDto } from "@ipl-quiz/shared";
import { AppError } from "../../infra/errors/app-error.js";
import type { AuthRepo } from "./auth.repo.js";

export const ADMIN_SESSION_COOKIE = "ipl_admin_session";
export const CSRF_COOKIE = "ipl_csrf_token";
export const SESSION_TTL_SEC = 12 * 60 * 60;

export interface AdminTokenPayload {
  sub: string;
  email: string;
  exp: number;
}

export function signAdminToken(payload: AdminTokenPayload, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyAdminToken(token: string, secret: string): AdminTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as unknown;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof (parsed as AdminTokenPayload).sub !== "string" ||
      typeof (parsed as AdminTokenPayload).email !== "string" ||
      typeof (parsed as AdminTokenPayload).exp !== "number"
    ) {
      return null;
    }
    const payload = parsed as AdminTokenPayload;
    if (payload.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function generateCsrfToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

export function tokensMatch(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const aBuf = Buffer.from(a, "utf8");
  const bBuf = Buffer.from(b, "utf8");
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export interface AuthService {
  login(email: string, password: string): Promise<{ admin: AdminUserDto; token: string; csrfToken: string }>;
  verifySession(token: string | undefined): Promise<AdminUserDto | null>;
  syncEnvAdmin(email: string, password: string): Promise<AdminUserDto>;
}

export function createAuthService(repo: AuthRepo, sessionSecret: string): AuthService {
  return {
    async login(email: string, password: string) {
      const normalizedEmail = email.trim().toLowerCase();
      const admin = await repo.findByEmail(normalizedEmail);
      if (!admin) {
        throw new AppError("UNAUTHORIZED", "Invalid email or password.", 401);
      }

      const valid = await argon2.verify(admin.passwordHash, password);
      if (!valid) {
        throw new AppError("UNAUTHORIZED", "Invalid email or password.", 401);
      }

      const token = signAdminToken(
        {
          sub: admin.id,
          email: admin.email,
          exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC,
        },
        sessionSecret,
      );

      return {
        admin: { id: admin.id, email: admin.email },
        token,
        csrfToken: generateCsrfToken(),
      };
    },

    async verifySession(token: string | undefined) {
      if (!token) return null;
      const payload = verifyAdminToken(token, sessionSecret);
      if (!payload) return null;
      const admin = await repo.findById(payload.sub);
      return admin ? { id: admin.id, email: admin.email } : null;
    },

    async syncEnvAdmin(email: string, password: string) {
      const passwordHash = await argon2.hash(password);
      return repo.syncEnvAdmin(email, passwordHash);
    },
  };
}
