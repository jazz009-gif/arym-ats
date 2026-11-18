import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser } from "@/lib/auth-server";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  // Notifications = recent activities that need recruiter attention
  const notifications = await db.activity.findMany({
    where: {
      organizationId: user.organizationId,
      userId: user.id,
      type: {
        in: [
          "candidate_contacted",
          "interview_scheduled",
          "stage_changed",
          "candidate_submitted",
          "offer_made",
        ],
      },
    },
    include: { candidate: true, job: true },
    orderBy: { createdAt: "desc" },
    take: 10,
  });

  return Response.json({
    items: notifications.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      description: n.description,
      candidate_id: n.candidateId,
      candidate_name: n.candidate
        ? `${n.candidate.firstName} ${n.candidate.lastName}`
        : null,
      job_id: n.jobId,
      created_at: n.createdAt,
    })),
    unread_count: notifications.length,
  });
}
