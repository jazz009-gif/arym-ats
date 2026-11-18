import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser, recordActivity, notFound } from "@/lib/auth-server";

export const runtime = "nodejs";

const VALID_STAGES = ["NEW", "SUBMITTED", "INTERVIEW", "OFFER", "PLACED", "REJECTED"];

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

  if (!body.stage || !VALID_STAGES.includes(body.stage)) {
    return Response.json(
      { detail: `Invalid stage. Must be one of: ${VALID_STAGES.join(", ")}` },
      { status: 400 }
    );
  }

  const submission = await db.submission.findFirst({
    where: { id, organizationId: user.organizationId },
  });
  if (!submission) return notFound("Submission not found");

  const oldStage = submission.stage;
  const updated = await db.submission.update({
    where: { id },
    data: {
      stage: body.stage,
      lastActivityAt: new Date(),
      notes: body.notes !== undefined ? body.notes : submission.notes,
    },
    include: { candidate: true, job: true },
  });

  await recordActivity({
    userId: user.id,
    organizationId: user.organizationId,
    type: "stage_changed",
    title: `Stage changed: ${oldStage} -> ${body.stage}`,
    candidateId: submission.candidateId,
    jobId: submission.jobId,
    submissionId: submission.id,
    meta: { old_stage: oldStage, new_stage: body.stage },
  });

  await db.auditLog.create({
    data: {
      organizationId: user.organizationId,
      userId: user.id,
      action: "submission.stage_change",
      resourceType: "submission",
      resourceId: submission.id,
      detail: `${oldStage}->${body.stage}`,
    },
  });

  return Response.json({
    id: updated.id,
    candidate_id: updated.candidateId,
    job_id: updated.jobId,
    stage: updated.stage,
    status: updated.status,
    notes: updated.notes,
    last_activity_at: updated.lastActivityAt,
    created_at: updated.createdAt,
    updated_at: updated.updatedAt,
    candidate_name: `${updated.candidate.firstName} ${updated.candidate.lastName}`,
    candidate_specialty: updated.candidate.specialty,
    candidate_location: updated.candidate.location,
    job_title: updated.job.title,
    client: updated.job.client,
    job_location: updated.job.location,
  });
}
