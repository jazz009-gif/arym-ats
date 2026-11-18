import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser, recordActivity, notFound, badRequest } from "@/lib/auth-server";

export const runtime = "nodejs";

const VALID_STATUSES = ["available", "assigned", "placed", "not_available"];

/**
 * Change candidate status.
 * - "not_available" (candidate declined): stays in DB, admin controls cooldown.
 * - "available": returns to recruitable pool.
 * - "placed": only the assigning recruiter sees it in their placement dashboard.
 * - "assigned": in recruiter's funnel.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const { id } = await params;
  const body = await req.json();

  if (!body.status || !VALID_STATUSES.includes(body.status)) {
    return badRequest(`Invalid status. Must be one of: ${VALID_STATUSES.join(", ")}`);
  }

  const candidate = await db.candidate.findFirst({
    where: { id, organizationId: user.organizationId },
  });
  if (!candidate) return notFound("Candidate not found");

  // Permission: recruiters can only change status of candidates they own
  // (or available ones). Admins can change any.
  if (user.role !== "admin") {
    if (
      candidate.assignedRecruiterId &&
      candidate.assignedRecruiterId !== user.id
    ) {
      return Response.json(
        { detail: "You can only change status of candidates you own" },
        { status: 403 }
      );
    }
  }

  const oldStatus = candidate.status;
  const updateData: Record<string, unknown> = {
    status: body.status,
    profileUpdatedAt: new Date(),
  };

  // If marking as not_available, set cooldown based on org setting
  if (body.status === "not_available") {
    const cooldownSetting = await db.organizationSetting.findUnique({
      where: {
        organizationId_key: {
          organizationId: user.organizationId,
          key: "candidate_cooldown_days",
        },
      },
    });
    const days = cooldownSetting?.value ? parseInt(cooldownSetting.value) : 30;
    const cooldownUntil = new Date();
    cooldownUntil.setDate(cooldownUntil.getDate() + days);
    updateData.cooldownUntil = cooldownUntil;
  }

  // If marking as available again, clear assignment + cooldown
  if (body.status === "available") {
    updateData.assignedRecruiterId = null;
    updateData.cooldownUntil = null;
  }

  const updated = await db.candidate.update({
    where: { id },
    data: updateData,
  });

  await recordActivity({
    userId: user.id,
    organizationId: user.organizationId,
    type: "status_changed",
    title: `Status changed: ${oldStatus} -> ${body.status}`,
    candidateId: candidate.id,
    meta: { old_status: oldStatus, new_status: body.status },
  });

  return Response.json({
    id: updated.id,
    status: updated.status,
    assigned_recruiter_id: updated.assignedRecruiterId,
    cooldown_until: updated.cooldownUntil,
  });
}
