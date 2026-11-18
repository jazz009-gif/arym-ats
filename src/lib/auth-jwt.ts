/**
 * JWT utilities — access + refresh tokens.
 * Mirrors the FastAPI security module.
 */
import jwt from "jsonwebtoken";

const SECRET = process.env.SECRET_KEY || "dev-secret-change-me-in-production-32chars";
const ALGORITHM = "HS256";
const ACCESS_EXPIRES_IN = "30m";
const REFRESH_EXPIRES_IN = "7d";

export interface TokenPayload {
  sub: string;
  type: "access" | "refresh";
  org: string;
  role: string;
  email: string;
  jti: string;
  iat?: number;
  exp?: number;
}

export function signAccessToken(user: {
  id: string;
  organizationId: string;
  role: string;
  email: string;
}): string {
  return jwt.sign(
    {
      sub: user.id,
      type: "access",
      org: user.organizationId,
      role: user.role,
      email: user.email,
      jti: crypto.randomUUID(),
    },
    SECRET,
    { expiresIn: ACCESS_EXPIRES_IN, algorithm: ALGORITHM }
  );
}

export function signRefreshToken(userId: string): string {
  return jwt.sign(
    {
      sub: userId,
      type: "refresh",
      jti: crypto.randomUUID(),
    },
    SECRET,
    { expiresIn: REFRESH_EXPIRES_IN, algorithm: ALGORITHM }
  );
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, SECRET) as TokenPayload;
  } catch {
    return null;
  }
}

export function decodeRefreshToken(token: string): TokenPayload | null {
  const payload = verifyToken(token);
  if (!payload || payload.type !== "refresh") return null;
  return payload;
}
