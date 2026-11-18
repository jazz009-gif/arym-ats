import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser, recordActivity, notFound, conflict } from "@/lib/auth-server";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const url = new URL(req.url);
  const candidateId = url.searchParams.get("candidate_id");
  const jobId = url.searchParams.get("job_id");
  const stage = url.searchParams.get("stage");
  const page = parseInt(url.searchParams.get("page") || "1");
  const pageSize = parseInt(url.searchParams.get("page_size") || "50");

  const where: Record<string, unknown> = {
    organizationId: user.organizationId,
    status: "active",
  };
  if (candidateId) where.candidateId = candidateId;
  if (jobId) where.jobId = jobId;
  if (stage) where.stage = stage;

  const [total, items] = await Promise.all([
    db.submission.count({ where }),
    db.submission.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { candidate: true, job: true },
    }),
  ]);

  return Response.json({
    items: items.map((s) => ({
      id: s.id,
      candidate_id: s.candidateId,
      job_id: s.jobId,
      stage: s.stage,
      status: s.status,
      notes: s.notes,
      last_activity_at: s.lastActivityAt,
      created_at: s.createdAt,
      updated_at: s.updatedAt,
      candidate_name: `${s.candidate.firstName} ${s.candidate.lastName}`,
      candidate_specialty: s.candidate.specialty,
      candidate_location: s.candidate.location,
      job_title: s.job.title,
      client: s.job.client,
      job_location: s.job.location,
    })),
    total,
    page,
    page_size: pageSize,
  });
}

export async function POST(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const body = await req.json();
  if (!body.candidate_id || !body.job_id) {
    return Response.json({ detail: "candidate_id and job_id are required" }, { status: 400 });
  }

  // Verify candidate + job belong to tenant
  const candidate = await db.candidate.findFirst({
    where: { id: body.candidate_id, organizationId: user.organizationId },
  });
  if (!candidate) return notFound("Candidate not found");

  const job = await db.job.findFirst({
    where: { id: body.job_id, organizationId: user.organizationId },
  });
  if (!job) return notFound("Job not found");

  // Check for duplicate
  const existing = await db.submission.findUnique({
    where: {
      uq_candidate_job: {
        candidateId: body.candidate_id,
        jobId: body.job_id,
      },
    },
  });
  if (existing) {
    return conflict("This candidate has already been submitted to this job");
  }

  const submission = await db.submission.create({
    data: {
      organizationId: user.organizationId,
      candidateId: candidate.id,
      jobId: job.id,
      stage: "NEW",
      status: "active",
      notes: body.notes || null,
      lastActivityAt: new Date(),
    },
    include: { candidate: true, job: true },
  });

  await recordActivity({
    userId: user.id,
    organizationId: user.organizationId,
    type: "candidate_submitted",
    title: `${candidate.firstName} ${candidate.lastName} submitted to ${job.title}`,
    candidateId: candidate.id,
    jobId: job.id,
    submissionId: submission.id,
    meta: { stage: submission.stage },
  });

  await db.auditLog.create({
    data: {
      organizationId: user.organizationId,
      userId: user.id,
      action: "submission.create",
      resourceType: "submission",
      resourceId: submission.id,
    },
  });

  return Response.json(
    {
      id: submission.id,
      candidate_id: submission.candidateId,
      job_id: submission.jobId,
      stage: submission.stage,
      status: submission.status,
      notes: submission.notes,
      last_activity_at: submission.lastActivityAt,
      created_at: submission.createdAt,
      updated_at: submission.updatedAt,
      candidate_name: `${submission.candidate.firstName} ${submission.candidate.lastName}`,
      candidate_specialty: submission.candidate.specialty,
      candidate_location: submission.candidate.location,
      job_title: submission.job.title,
      client: submission.job.client,
      job_location: submission.job.location,
    },
    { status: 201 }
  );
}
