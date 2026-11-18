/**
 * Server-side auth helpers for Next.js API routes.
 * Extracts the authenticated user from the Authorization header.
 */
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { verifyToken } from "@/lib/auth-jwt";

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  organizationId: string;
  organizationName: string;
  isActive: boolean;
}

export async function getAuthUser(
  req: NextRequest
): Promise<AuthUser | null> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;

  const token = authHeader.slice(7);
  const payload = verifyToken(token);
  if (!payload || payload.type !== "access") return null;

  const user = await db.user.findUnique({
    where: { id: payload.sub },
    include: { organization: true },
  });
  if (!user || !user.isActive) return null;

  // Strict tenant check
  if (user.organizationId !== payload.org) return null;

  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    organizationId: user.organizationId,
    organizationName: user.organization.name,
    isActive: user.isActive,
  };
}

export function unauthorized() {
  return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
}

export function forbidden() {
  return Response.json({ detail: "Forbidden" }, { status: 403 });
}

export function notFound(msg = "Not found") {
  return Response.json({ detail: msg }, { status: 404 });
}

export function conflict(msg = "Conflict") {
  return Response.json({ detail: msg }, { status: 409 });
}

export function badRequest(msg = "Bad request") {
  return Response.json({ detail: msg }, { status: 400 });
}

/**
 * Activity helper — records business activity for the authenticated user's org.
 */
export async function recordActivity(params: {
  userId: string;
  organizationId: string;
  type: string;
  title: string;
  description?: string;
  candidateId?: string;
  jobId?: string;
  submissionId?: string;
  meta?: Record<string, unknown>;
}) {
  return db.activity.create({
    data: {
      organizationId: params.organizationId,
      userId: params.userId,
      type: params.type,
      title: params.title,
      description: params.description,
      candidateId: params.candidateId,
      jobId: params.jobId,
      submissionId: params.submissionId,
      meta: params.meta ? JSON.stringify(params.meta) : null,
    },
  });
}
