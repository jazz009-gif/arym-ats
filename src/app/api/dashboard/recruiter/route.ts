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

  // For admin, show org-wide. For recruiter, show only their own.
  const ownFilter =
    user.role === "admin"
      ? { organizationId: org }
      : { organizationId: org, assignedRecruiterId: user.id };

  // Funnel candidates: assigned to this recruiter, status = assigned
  const funnelCount = await db.candidate.count({
    where: { ...ownFilter, status: "assigned" },
  });

  // Submitted: candidates with at least one SUBMITTED-stage submission
  const submittedCount = await db.candidate.count({
    where: {
      ...ownFilter,
      submissions: {
        some: { stage: { in: ["SUBMITTED", "INTERVIEW", "OFFER"] } },
      },
    },
  });

  // Onboarding: candidates with PLACED submission but placement not started yet
  const onboardingCount = await db.candidate.count({
    where: {
      ...ownFilter,
      submissions: {
        some: {
          stage: "PLACED",
          placement: null,
        },
      },
    },
  });

  // Placement: candidates with a completed placement
  const placementCount = await db.candidate.count({
    where: {
      ...ownFilter,
      submissions: {
        some: {
          stage: "PLACED",
          placement: { isNot: null },
        },
      },
    },
  });

  // Tasks: actionable items requiring recruiter attention
  // 1. Reply needed — candidate was contacted but hasn't responded in >2 days
  // 2. Follow up — contacted >3 days ago, no response
  // 3. Interview scheduled — upcoming interviews
  // 4. Submission in INTERVIEW stage — needs follow-up
  const now = new Date();
  const twoDaysAgo = new Date(now.getTime() - 2 * 86400000);
  const threeDaysAgo = new Date(now.getTime() - 3 * 86400000);

  // Candidates needing follow-up (contacted but no response)
  const needsFollowUp = await db.candidate.findMany({
    where: {
      ...ownFilter,
      status: "assigned",
      lastContactedAt: { lt: threeDaysAgo },
      OR: [
        { lastRespondedAt: null },
        { lastRespondedAt: { lt: threeDaysAgo } },
      ],
    },
    take: 10,
  });

  // Candidates with interviews scheduled — filter via candidate's assignedRecruiterId
  const interviewSubs = await db.submission.findMany({
    where: {
      organizationId: org,
      stage: "INTERVIEW",
      candidate: user.role === "admin" ? undefined : { assignedRecruiterId: user.id },
    },
    include: { candidate: true, job: true },
    take: 10,
  });

  // Build tasks array
  const tasks: Array<{
    id: string;
    type: string;
    title: string;
    description: string | null;
    candidate_id: string | null;
    candidate_name: string | null;
    due_date: string | null;
    priority: string;
    created_at: string;
  }> = [];

  // Reply needed tasks (high priority)
  for (const c of needsFollowUp) {
    const contactedDate = c.lastContactedAt;
    const daysSinceContact = contactedDate
      ? Math.floor((now.getTime() - contactedDate.getTime()) / 86400000)
      : 0;

    tasks.push({
      id: `followup-${c.id}`,
      type: c.lastRespondedAt === null ? "reply_needed" : "follow_up",
      title: c.lastRespondedAt === null
        ? `Reply needed from ${c.firstName} ${c.lastName}`
        : `Follow up with ${c.firstName} ${c.lastName}`,
      description: `Contacted ${daysSinceContact} days ago via ${c.lastContactMethod || "unknown"} — no response yet`,
      candidate_id: c.id,
      candidate_name: `${c.firstName} ${c.lastName}`,
      due_date: daysSinceContact > 5 ? "Overdue" : `${daysSinceContact}d ago`,
      priority: daysSinceContact > 5 ? "high" : "medium",
      created_at: contactedDate?.toISOString() || now.toISOString(),
    });
  }

  // Interview tasks
  for (const s of interviewSubs) {
    tasks.push({
      id: `interview-${s.id}`,
      type: "interview",
      title: `Interview: ${s.candidate.firstName} ${s.candidate.lastName}`,
      description: `For ${s.job.title} at ${s.job.client || "client"}`,
      candidate_id: s.candidateId,
      candidate_name: `${s.candidate.firstName} ${s.candidate.lastName}`,
      due_date: "Scheduled",
      priority: "high",
      created_at: s.updatedAt.toISOString(),
    });
  }

  // Sort tasks: high priority first, then by date
  tasks.sort((a, b) => {
    if (a.priority === "high" && b.priority !== "high") return -1;
    if (a.priority !== "high" && b.priority === "high") return 1;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });

  // My funnel: candidates this recruiter has contacted (only their own)
  const myFunnel = await db.candidate.findMany({
    where: ownFilter,
    include: {
      submissions: {
        orderBy: { updatedAt: "desc" },
        take: 1,
      },
    },
    orderBy: { lastContactedAt: "desc" },
    take: 8,
  });

  return Response.json({
    funnel: {
      funnel_count: funnelCount,
      submitted_count: submittedCount,
      onboarding_count: onboardingCount,
      placement_count: placementCount,
    },
    tasks: tasks.slice(0, 10),
    recent_candidates: myFunnel.map((c) => ({
      id: c.id,
      first_name: c.firstName,
      last_name: c.lastName,
      specialty: c.specialty,
      last_contacted_at: c.lastContactedAt,
      last_responded_at: c.lastRespondedAt,
      stage: c.submissions[0]?.stage || null,
    })),
  });
}
