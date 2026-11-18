import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser } from "@/lib/auth-server";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const url = new URL(req.url);
  const candidateId = url.searchParams.get("candidate_id");
  const jobId = url.searchParams.get("job_id");
  const submissionId = url.searchParams.get("submission_id");
  const type = url.searchParams.get("type");
  const page = parseInt(url.searchParams.get("page") || "1");
  const pageSize = parseInt(url.searchParams.get("page_size") || "30");

  const where: Record<string, unknown> = { organizationId: user.organizationId };
  if (candidateId) where.candidateId = candidateId;
  if (jobId) where.jobId = jobId;
  if (submissionId) where.submissionId = submissionId;
  if (type) where.type = type;

  const [total, items] = await Promise.all([
    db.activity.count({ where }),
    db.activity.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { user: true },
    }),
  ]);

  return Response.json({
    items: items.map((a) => ({
      id: a.id,
      type: a.type,
      title: a.title,
      description: a.description,
      candidate_id: a.candidateId,
      job_id: a.jobId,
      submission_id: a.submissionId,
      user_id: a.userId,
      user_name: a.user ? `${a.user.firstName} ${a.user.lastName}` : null,
      created_at: a.createdAt,
    })),
    total,
    page,
    page_size: pageSize,
  });
}
