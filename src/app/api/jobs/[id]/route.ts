import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser, recordActivity, notFound } from "@/lib/auth-server";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const { id } = await params;
  const job = await db.job.findFirst({
    where: { id, organizationId: user.organizationId },
    include: {
      skills: true,
      submissions: {
        include: { candidate: true },
        orderBy: { updatedAt: "desc" },
      },
    },
  });

  if (!job) return notFound("Job not found");

  const activities = await db.activity.findMany({
    where: { organizationId: user.organizationId, jobId: id },
    include: { user: true },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return Response.json({
    id: job.id,
    title: job.title,
    client: job.client,
    specialty: job.specialty,
    description: job.description,
    location: job.location,
    employment_type: job.employmentType,
    openings: job.openings,
    required_experience_years: job.requiredExperienceYears,
    status: job.status,
    skills: job.skills.map((s) => s.name),
    organization_id: job.organizationId,
    created_at: job.createdAt,
    updated_at: job.updatedAt,
    submissions: job.submissions.map((s) => ({
      id: s.id,
      candidate_id: s.candidateId,
      candidate_name: `${s.candidate.firstName} ${s.candidate.lastName}`,
      candidate_specialty: s.candidate.specialty,
      stage: s.stage,
      status: s.status,
      submitted_date: s.createdAt,
      last_activity_at: s.lastActivityAt,
    })),
    activities: activities.map((a) => ({
      id: a.id,
      type: a.type,
      title: a.title,
      description: a.description,
      user_name: a.user ? `${a.user.firstName} ${a.user.lastName}` : null,
      created_at: a.createdAt,
    })),
  });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const { id } = await params;
  const existing = await db.job.findFirst({
    where: { id, organizationId: user.organizationId },
  });
  if (!existing) return notFound("Job not found");

  const body = await req.json();
  const data: Record<string, unknown> = {};
  const fields = [
    "title", "client", "specialty", "description", "location",
    "employment_type", "openings", "required_experience_years", "status",
  ];
  const fieldMap: Record<string, string> = {
    employment_type: "employmentType",
    required_experience_years: "requiredExperienceYears",
  };
  for (const f of fields) {
    if (body[f] !== undefined) {
      data[fieldMap[f] || f] = body[f];
    }
  }

  if (body.skills !== undefined) {
    const skillNames: string[] = body.skills;
    const skills: { id: string }[] = [];
    for (const name of skillNames) {
      const skill = await db.skill.upsert({
        where: { name },
        update: {},
        create: { name },
      });
      skills.push({ id: skill.id });
    }
    data.skills = { set: skills };
  }

  const job = await db.job.update({
    where: { id },
    data,
    include: { skills: true },
  });

  await recordActivity({
    userId: user.id,
    organizationId: user.organizationId,
    type: "job_updated",
    title: `Job updated: ${job.title}`,
    jobId: job.id,
    meta: { fields: Object.keys(data) },
  });

  return Response.json({
    id: job.id,
    title: job.title,
    client: job.client,
    specialty: job.specialty,
    description: job.description,
    location: job.location,
    employment_type: job.employmentType,
    openings: job.openings,
    required_experience_years: job.requiredExperienceYears,
    status: job.status,
    skills: job.skills.map((s) => s.name),
    organization_id: job.organizationId,
    created_at: job.createdAt,
    updated_at: job.updatedAt,
  });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const { id } = await params;
  const job = await db.job.findFirst({
    where: { id, organizationId: user.organizationId },
  });
  if (!job) return notFound("Job not found");

  await db.job.delete({ where: { id } });

  await db.auditLog.create({
    data: {
      organizationId: user.organizationId,
      userId: user.id,
      action: "job.delete",
      resourceType: "job",
      resourceId: id,
    },
  });

  return new Response(null, { status: 204 });
}
