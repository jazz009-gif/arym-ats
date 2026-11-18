import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { signAccessToken, signRefreshToken, decodeRefreshToken, verifyToken } from "@/lib/auth-jwt";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body?.refresh_token) {
    return Response.json({ detail: "Refresh token required" }, { status: 400 });
  }

  const decoded = decodeRefreshToken(body.refresh_token);
  if (!decoded) {
    return Response.json({ detail: "Invalid refresh token" }, { status: 401 });
  }

  const user = await db.user.findUnique({
    where: { id: decoded.sub },
    include: { organization: true },
  });
  if (!user || !user.isActive) {
    return Response.json({ detail: "Invalid refresh token" }, { status: 401 });
  }
  if (user.refreshTokenJti && user.refreshTokenJti !== decoded.jti) {
    return Response.json({ detail: "Refresh token has been revoked" }, { status: 401 });
  }

  const accessToken = signAccessToken({
    id: user.id,
    organizationId: user.organizationId,
    role: user.role,
    email: user.email,
  });
  const newRefresh = signRefreshToken(user.id);
  const newDecoded = verifyToken(newRefresh);
  if (newDecoded?.jti) {
    await db.user.update({
      where: { id: user.id },
      data: { refreshTokenJti: newDecoded.jti },
    });
  }

  return Response.json({
    access_token: accessToken,
    refresh_token: newRefresh,
    token_type: "bearer",
    expires_in: 30 * 60,
    user: {
      id: user.id,
      email: user.email,
      first_name: user.firstName,
      last_name: user.lastName,
      role: user.role,
      organization_id: user.organizationId,
      organization_name: user.organization.name,
      is_active: user.isActive,
    },
  });
}
