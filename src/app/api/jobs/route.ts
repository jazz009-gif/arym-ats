import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser, recordActivity } from "@/lib/auth-server";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.toLowerCase();
  const specialty = url.searchParams.get("specialty");
  const location = url.searchParams.get("location");
  const status = url.searchParams.get("status");
  const page = parseInt(url.searchParams.get("page") || "1");
  const pageSize = parseInt(url.searchParams.get("page_size") || "20");

  const where: Record<string, unknown> = { organizationId: user.organizationId };
  if (q) {
    where.OR = [
      { title: { contains: q } },
      { client: { contains: q } },
    ];
  }
  if (specialty) where.specialty = specialty;
  if (location) where.location = location;
  if (status) where.status = status;

  const [total, items] = await Promise.all([
    db.job.count({ where }),
    db.job.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { skills: true },
    }),
  ]);

  return Response.json({
    items: items.map((j) => ({
      id: j.id,
      title: j.title,
      client: j.client,
      specialty: j.specialty,
      location: j.location,
      employment_type: j.employmentType,
      openings: j.openings,
      status: j.status,
      created_at: j.createdAt,
      updated_at: j.updatedAt,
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
  if (!body.title) {
    return Response.json({ detail: "title is required" }, { status: 400 });
  }

  const skillNames: string[] = body.skills || [];
  const skills: { id: string }[] = [];
  for (const name of skillNames) {
    const skill = await db.skill.upsert({
      where: { name },
      update: {},
      create: { name },
    });
    skills.push({ id: skill.id });
  }

  const job = await db.job.create({
    data: {
      organizationId: user.organizationId,
      title: body.title,
      client: body.client || null,
      specialty: body.specialty || null,
      description: body.description || null,
      location: body.location || null,
      employmentType: body.employment_type || "permanent",
      openings: body.openings || 1,
      requiredExperienceYears: body.required_experience_years ?? null,
      status: body.status || "open",
      skills: { connect: skills },
    },
    include: { skills: true },
  });

  await recordActivity({
    userId: user.id,
    organizationId: user.organizationId,
    type: "job_created",
    title: `Job created: ${job.title}`,
    jobId: job.id,
    meta: { client: job.client, openings: job.openings },
  });

  return Response.json(
    {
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
    },
    { status: 201 }
  );
}
