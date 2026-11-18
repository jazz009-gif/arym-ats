import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser } from "@/lib/auth-server";

export const runtime = "nodejs";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const { id } = await params;
  const candidate = await db.candidate.findFirst({
    where: { id, organizationId: user.organizationId },
  });
  if (!candidate) {
    return Response.json({ detail: "Candidate not found" }, { status: 404 });
  }

  const body = await req.json();
  const { highlights } = body;

  if (!highlights) {
    return Response.json({ detail: "highlights required" }, { status: 400 });
  }

  await db.candidate.update({
    where: { id },
    data: { aiHighlights: highlights },
  });

  return Response.json({ highlights });
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const { id } = await params;
  const candidate = await db.candidate.findFirst({
    where: { id, organizationId: user.organizationId },
    select: { aiHighlights: true },
  });
  if (!candidate) {
    return Response.json({ detail: "Candidate not found" }, { status: 404 });
  }

  return Response.json({
    highlights: candidate.aiHighlights,
  });
}
