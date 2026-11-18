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
  const candidate = await db.candidate.findFirst({
    where: { id, organizationId: user.organizationId },
    include: {
      skills: true,
      submissions: {
        include: { job: true },
        orderBy: { updatedAt: "desc" },
      },
      files: true,
      createdBy: true,
      contactLogs: {
        include: { user: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      },
    },
  });

  if (!candidate) return notFound("Candidate not found");

  // Fetch activities for this candidate (response notes only)
  const activities = await db.activity.findMany({
    where: { organizationId: user.organizationId, candidateId: id },
    include: { user: true },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return Response.json({
    id: candidate.id,
    first_name: candidate.firstName,
    last_name: candidate.lastName,
    email: candidate.email,
    phone: candidate.phone,
    profession: candidate.profession,
    specialty: candidate.specialty,
    years_experience: candidate.yearsExperience,
    location: candidate.location,
    address: candidate.address,
    state: candidate.state,
    zipcode: candidate.zipcode,
    available_in: candidate.availableIn,
    availability: candidate.availability,
    status: candidate.status,
    source: candidate.source,
    job_types: candidate.jobTypes,
    notes: candidate.notes,
    skills: candidate.skills.map((s) => s.name),
    // Document status
    has_resume: candidate.hasResume,
    has_ssn: candidate.hasSSN,
    has_dl: candidate.hasDL,
    has_covid: candidate.hasCovid,
    has_certificate: candidate.hasCertificate,
    has_license: candidate.hasLicense,
    has_references: candidate.hasReferences,
    ai_highlights: candidate.aiHighlights,
    // Ownership
    assigned_recruiter_id: candidate.assignedRecruiterId,
    last_contacted_at: candidate.lastContactedAt,
    last_contact_method: candidate.lastContactMethod,
    last_responded_at: candidate.lastRespondedAt,
    organization_id: candidate.organizationId,
    created_at: candidate.createdAt,
    created_by: candidate.createdBy
      ? `${candidate.createdBy.firstName} ${candidate.createdBy.lastName}`
      : null,
    updated_at: candidate.updatedAt,
    submissions: candidate.submissions.map((s) => ({
      id: s.id,
      job_id: s.jobId,
      job_title: s.job.title,
      client: s.job.client,
      stage: s.stage,
      status: s.status,
      submitted_date: s.createdAt,
      last_activity_at: s.lastActivityAt,
      // Submission outcome info
      location: s.job.location,
      pay: null, // TODO: add pay field
      shifts: null, // TODO: add shifts field
    })),
    activities: activities.map((a) => ({
      id: a.id,
      type: a.type,
      title: a.title,
      description: a.description,
      user_name: a.user ? `${a.user.firstName} ${a.user.lastName}` : null,
      created_at: a.createdAt,
    })),
    contact_logs: candidate.contactLogs.map((log) => ({
      id: log.id,
      method: log.method,
      outcome: log.outcome,
      note: log.note,
      user_name: `${log.user.firstName} ${log.user.lastName}`,
      created_at: log.createdAt,
    })),
    files: candidate.files.map((f) => ({
      id: f.id,
      file_name: f.fileName,
      kind: f.kind,
      created_at: f.createdAt,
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
  const existing = await db.candidate.findFirst({
    where: { id, organizationId: user.organizationId },
  });
  if (!existing) return notFound("Candidate not found");

  const body = await req.json();
  const data: Record<string, unknown> = {};
  const fields = [
    "first_name", "last_name", "email", "phone", "specialty",
    "years_experience", "location", "availability", "status", "notes",
  ];
  const fieldMap: Record<string, string> = {
    first_name: "firstName",
    last_name: "lastName",
    years_experience: "yearsExperience",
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

  const candidate = await db.candidate.update({
    where: { id },
    data,
    include: { skills: true },
  });

  await recordActivity({
    userId: user.id,
    organizationId: user.organizationId,
    type: "candidate_updated",
    title: `Candidate updated: ${candidate.firstName} ${candidate.lastName}`,
    candidateId: candidate.id,
    meta: { fields: Object.keys(data) },
  });

  return Response.json({
    id: candidate.id,
    first_name: candidate.firstName,
    last_name: candidate.lastName,
    email: candidate.email,
    phone: candidate.phone,
    specialty: candidate.specialty,
    years_experience: candidate.yearsExperience,
    location: candidate.location,
    availability: candidate.availability,
    status: candidate.status,
    notes: candidate.notes,
    skills: candidate.skills.map((s) => s.name),
    organization_id: candidate.organizationId,
    created_at: candidate.createdAt,
    updated_at: candidate.updatedAt,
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
  const candidate = await db.candidate.findFirst({
    where: { id, organizationId: user.organizationId },
  });
  if (!candidate) return notFound("Candidate not found");

  await db.candidate.delete({ where: { id } });

  await db.auditLog.create({
    data: {
      organizationId: user.organizationId,
      userId: user.id,
      action: "candidate.delete",
      resourceType: "candidate",
      resourceId: id,
    },
  });

  return new Response(null, { status: 204 });
}
