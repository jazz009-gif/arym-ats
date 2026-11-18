import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { verifyPassword } from "@/lib/auth-password";
import { signAccessToken, signRefreshToken, verifyToken } from "@/lib/auth-jwt";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body?.email || !body?.password) {
    return Response.json({ detail: "Email and password required" }, { status: 400 });
  }

  const user = await db.user.findFirst({
    where: { email: body.email.toLowerCase() },
    include: { organization: true },
  });

  if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
    return Response.json({ detail: "Invalid email or password" }, { status: 401 });
  }

  if (!user.isActive) {
    return Response.json({ detail: "Account is disabled" }, { status: 403 });
  }

  if (!user.organization.isActive) {
    return Response.json({ detail: "Organization is disabled" }, { status: 403 });
  }

  const accessToken = signAccessToken({
    id: user.id,
    organizationId: user.organizationId,
    role: user.role,
    email: user.email,
  });
  const refreshToken = signRefreshToken(user.id);

  // Store refresh JTI for rotation tracking
  const decoded = verifyToken(refreshToken);
  if (decoded?.jti) {
    await db.user.update({
      where: { id: user.id },
      data: { refreshTokenJti: decoded.jti, lastLoginAt: new Date() },
    });
  }

  // Audit log
  await db.auditLog.create({
    data: {
      organizationId: user.organizationId,
      userId: user.id,
      action: "auth.login",
      resourceType: "user",
      resourceId: user.id,
    },
  });

  return Response.json({
    access_token: accessToken,
    refresh_token: refreshToken,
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
