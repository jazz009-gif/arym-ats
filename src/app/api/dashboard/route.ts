import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser } from "@/lib/auth-server";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const org = user.organizationId;

  const [
    totalCandidates,
    openJobs,
    activeSubmissions,
    interviews,
    offers,
    placements,
    recentCandidates,
    recentJobs,
    recentActivities,
  ] = await Promise.all([
    db.candidate.count({ where: { organizationId: org } }),
    db.job.count({ where: { organizationId: org, status: "open" } }),
    db.submission.count({ where: { organizationId: org, status: "active" } }),
    db.submission.count({ where: { organizationId: org, stage: "INTERVIEW" } }),
    db.offer.count({ where: { organizationId: org } }),
    db.placement.count({ where: { organizationId: org } }),
    db.candidate.findMany({
      where: { organizationId: org },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    db.job.findMany({
      where: { organizationId: org },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    db.activity.findMany({
      where: { organizationId: org },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: { user: true },
    }),
  ]);

  return Response.json({
    kpis: {
      total_candidates: totalCandidates,
      open_jobs: openJobs,
      active_submissions: activeSubmissions,
      interviews,
      offers,
      placements,
    },
    recent_candidates: recentCandidates.map((c) => ({
      id: c.id,
      first_name: c.firstName,
      last_name: c.lastName,
      specialty: c.specialty,
      status: c.status,
      created_at: c.createdAt,
    })),
    recent_jobs: recentJobs.map((j) => ({
      id: j.id,
      title: j.title,
      client: j.client,
      status: j.status,
      created_at: j.createdAt,
    })),
    recent_activities: recentActivities.map((a) => ({
      id: a.id,
      type: a.type,
      title: a.title,
      description: a.description,
      candidate_id: a.candidateId,
      job_id: a.jobId,
      submission_id: a.submissionId,
      user_name: a.user ? `${a.user.firstName} ${a.user.lastName}` : null,
      created_at: a.createdAt,
    })),
  });
}
