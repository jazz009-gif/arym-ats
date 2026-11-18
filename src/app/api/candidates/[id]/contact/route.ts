import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser, recordActivity, notFound } from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * Mark a candidate as contacted (call or email).
 * Side effects:
 *  - If candidate is "available" and unassigned, assign to this recruiter
 *    and set status to "assigned" (enters their funnel).
 *  - Update lastContactedAt / lastContactMethod.
 *  - Record activity.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const method: string = body.method === "call" ? "call" : "email";

  // Find candidate within tenant
  const candidate = await db.candidate.findFirst({
    where: { id, organizationId: user.organizationId },
  });
  if (!candidate) return notFound("Candidate not found");

  // Permission check: recruiters can only contact available candidates
  // or candidates already assigned to them.
  if (user.role !== "admin") {
    if (
      candidate.assignedRecruiterId &&
      candidate.assignedRecruiterId !== user.id
    ) {
      return Response.json(
        { detail: "This candidate is assigned to another recruiter" },
        { status: 403 }
      );
    }
  }

  const updateData: Record<string, unknown> = {
    lastContactedAt: new Date(),
    lastContactMethod: method,
    lastContactedBy: user.id,
    profileUpdatedAt: new Date(),
  };

  // If available + unassigned, claim it
  if (
    candidate.status === "available" &&
    !candidate.assignedRecruiterId
  ) {
    updateData.assignedRecruiterId = user.id;
    updateData.status = "assigned";
  }

  const updated = await db.candidate.update({
    where: { id },
    data: updateData,
  });

  await recordActivity({
    userId: user.id,
    organizationId: user.organizationId,
    type: "candidate_contacted",
    title: `${method === "call" ? "Called" : "Emailed"}: ${candidate.firstName} ${candidate.lastName}`,
    candidateId: candidate.id,
    meta: { method },
  });

  return Response.json({
    id: updated.id,
    status: updated.status,
    assigned_recruiter_id: updated.assignedRecruiterId,
    last_contacted_at: updated.lastContactedAt,
    last_contact_method: updated.lastContactMethod,
    message: `Candidate ${method === "call" ? "called" : "emailed"} — added to your funnel`,
  });
}
