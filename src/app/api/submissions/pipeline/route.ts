import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser } from "@/lib/auth-server";

export const runtime = "nodejs";

const PIPELINE_STAGES = ["NEW", "SUBMITTED", "INTERVIEW", "OFFER", "PLACED"];

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const submissions = await db.submission.findMany({
    where: {
      organizationId: user.organizationId,
      status: "active",
    },
    include: { candidate: true, job: true },
    orderBy: { updatedAt: "desc" },
  });

  const columns = PIPELINE_STAGES.map((stage) => ({
    stage,
    items: submissions
      .filter((s) => s.stage === stage)
      .map((s) => ({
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
  }));

  return Response.json({ columns });
}
