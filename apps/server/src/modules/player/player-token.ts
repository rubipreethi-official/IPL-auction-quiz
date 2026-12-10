import crypto from "node:crypto";

export interface PlayerTokenPayload {
  playerId: string;
  matchId: string;
  sessionVersion: number;
  exp: number;
}

const PLAYER_TOKEN_TTL_SEC = 24 * 60 * 60;

export function signPlayerToken(
  input: Omit<PlayerTokenPayload, "exp">,
  secret: string,
): string {
  const payload: PlayerTokenPayload = {
    ...input,
    exp: Math.floor(Date.now() / 1000) + PLAYER_TOKEN_TTL_SEC,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyPlayerToken(token: string, secret: string): PlayerTokenPayload | null {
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
      typeof (parsed as PlayerTokenPayload).playerId !== "string" ||
      typeof (parsed as PlayerTokenPayload).matchId !== "string" ||
      typeof (parsed as PlayerTokenPayload).sessionVersion !== "number" ||
      typeof (parsed as PlayerTokenPayload).exp !== "number"
    ) {
      return null;
    }
    const payload = parsed as PlayerTokenPayload;
    if (payload.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
