import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser, recordActivity, conflict } from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * Calculate profile completion percentage based on filled fields.
 */
function calculateProfileCompletion(c: {
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  profession: string | null;
  specialty: string | null;
  yearsExperience: number | null;
  location: string | null;
  state: string | null;
  availableIn: string | null;
  source: string | null;
  jobTypes: string | null;
  notes: string | null;
  preferredContact: string | null;
  preferredLocation: string | null;
  skills?: { name: string }[];
}): number {
  const fields = [
    !!c.firstName,
    !!c.lastName,
    !!c.email,
    !!c.phone,
    !!c.profession,
    !!c.specialty,
    c.yearsExperience != null,
    !!c.location,
    !!c.state,
    !!c.availableIn,
    !!c.source,
    !!c.jobTypes,
    !!c.notes,
    !!c.preferredContact,
    !!c.preferredLocation,
    (c.skills?.length || 0) > 0,
  ];
  const filled = fields.filter(Boolean).length;
  return Math.round((filled / fields.length) * 100);
}

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.toLowerCase();
  const specialty = url.searchParams.get("specialty");
  const profession = url.searchParams.get("profession");
  const state = url.searchParams.get("state");
  const source = url.searchParams.get("source");
  const availableIn = url.searchParams.get("available_in");
  const jobType = url.searchParams.get("job_type");
  const page = parseInt(url.searchParams.get("page") || "1");
  const pageSize = parseInt(url.searchParams.get("page_size") || "20");
  const sortBy = url.searchParams.get("sort_by") || "updated_at";
  const sortOrder = url.searchParams.get("sort_order") || "desc";

  // Build where clause with tenant + recruiter-visibility logic:
  // - Admin sees all candidates in their org
  // - Recruiter sees:
  //   Only show RECRUITABLE candidates:
  //   - status = "available"
  //   - NOT assigned to any recruiter (assignedRecruiterId = null)
  //   - NOT wrong_number / do_not_contact / deceased / not_available
  //   Funnel candidates (assigned to any recruiter) do NOT show here — they show in funnel/dashboard only
  let where: Record<string, unknown> = { organizationId: user.organizationId };

  if (user.role !== "admin") {
    // Recruiter: only available + unassigned candidates
    where.status = "available";
    where.assignedRecruiterId = null;
  } else {
    // Admin: same by default, but can see all if show_all=true
    const showAll = url.searchParams.get("show_all") === "true";
    if (!showAll) {
      where.status = "available";
      where.assignedRecruiterId = null;
    }
  }

  if (q) {
    where.AND = where.AND || [];
    (where.AND as unknown[]).push({
      OR: [
        { firstName: { contains: q } },
        { lastName: { contains: q } },
        { email: { contains: q } },
        { specialty: { contains: q } },
        { profession: { contains: q } },
      ],
    });
  }
  if (specialty) where.specialty = specialty;
  if (profession) where.profession = profession;
  if (state) where.state = state;
  if (source) where.source = source;
  if (availableIn) where.availableIn = availableIn;
  if (jobType) where.jobTypes = { contains: jobType };

  // Sort — use array format for Prisma 6 compatibility
  const sortMap: Record<string, string> = {
    name: "firstName",
    updated_at: "updatedAt",
    last_contacted: "lastContactedAt",
    profile_completion: "updatedAt",
    last_responded: "lastRespondedAt",
  };
  const sortField = sortMap[sortBy] || "updatedAt";
  const orderVal = sortOrder === "asc" ? "asc" : "desc";
  let orderBy: Record<string, string>[];
  if (sortBy === "name") {
    orderBy = [{ firstName: orderVal }, { lastName: orderVal }];
  } else {
    orderBy = [{ [sortField]: orderVal }];
  }

  const [total, items] = await Promise.all([
    db.candidate.count({ where }),
    db.candidate.findMany({
      where,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        skills: true,
        assignedRecruiter: true,
        createdBy: true,
        contactLogs: {
          include: { user: true },
          orderBy: { createdAt: "desc" },
          take: 5, // latest 5 contact logs for notes preview
        },
      },
    }),
  ]);

  return Response.json({
    items: items.map((c) => {
      const completion = calculateProfileCompletion(c);
      return {
        id: c.id,
        first_name: c.firstName,
        last_name: c.lastName,
        email: c.email,
        phone: c.phone,
        profession: c.profession,
        specialty: c.specialty,
        years_experience: c.yearsExperience,
        location: c.location,
        state: c.state,
        available_in: c.availableIn,
        availability: c.availability,
        status: c.status,
        source: c.source,
        job_types: c.jobTypes,
        notes: c.notes,
        skills: c.skills.map((s) => s.name),
        assigned_recruiter_id: c.assignedRecruiterId,
        assigned_recruiter_name: c.assignedRecruiter
          ? `${c.assignedRecruiter.firstName} ${c.assignedRecruiter.lastName}`
          : null,
        last_contacted_at: c.lastContactedAt,
        last_contact_method: c.lastContactMethod,
        last_responded_at: c.lastRespondedAt,
        profile_updated_at: c.profileUpdatedAt,
        preferred_contact: c.preferredContact,
        preferred_location: c.preferredLocation,
        profile_completion: completion,
        organization_id: c.organizationId,
        updated_at: c.updatedAt,
        contact_logs: c.contactLogs.map((log) => ({
          id: log.id,
          method: log.method,
          outcome: log.outcome,
          note: log.note,
          user_name: `${log.user.firstName} ${log.user.lastName}`,
          created_at: log.createdAt,
        })),
        created_by: c.createdBy
          ? `${c.createdBy.firstName} ${c.createdBy.lastName}`
          : null,
        created_at: c.createdAt,
      };
    }),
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
  if (!body.first_name || !body.last_name || !body.email) {
    return Response.json({ detail: "first_name, last_name, email are required" }, { status: 400 });
  }

  // Upsert skills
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

  const candidate = await db.candidate.create({
    data: {
      organizationId: user.organizationId,
      firstName: body.first_name,
      lastName: body.last_name,
      email: body.email.toLowerCase(),
      phone: body.phone || null,
      profession: body.profession || null,
      specialty: body.specialty || null,
      yearsExperience: body.years_experience ?? null,
      location: body.location || null,
      state: body.state || null,
      availableIn: body.available_in || null,
      availability: body.availability || "open_to_work",
      status: body.status || "available",
      source: body.source || null,
      jobTypes: body.job_types || null,
      notes: body.notes || null,
      preferredContact: body.preferred_contact || null,
      preferredLocation: body.preferred_location || null,
      profileUpdatedAt: new Date(),
      skills: { connect: skills },
    },
    include: { skills: true },
  });

  await recordActivity({
    userId: user.id,
    organizationId: user.organizationId,
    type: "candidate_added",
    title: `Candidate added: ${candidate.firstName} ${candidate.lastName}`,
    description: `${candidate.firstName} ${candidate.lastName} added to candidate pool.`,
    candidateId: candidate.id,
    meta: { email: candidate.email, specialty: candidate.specialty },
  });

  return Response.json(
    {
      id: candidate.id,
      first_name: candidate.firstName,
      last_name: candidate.lastName,
      email: candidate.email,
      phone: candidate.phone,
      profession: candidate.profession,
      specialty: candidate.specialty,
      years_experience: candidate.yearsExperience,
      location: candidate.location,
      state: candidate.state,
      available_in: candidate.availableIn,
      availability: candidate.availability,
      status: candidate.status,
      source: candidate.source,
      job_types: candidate.jobTypes,
      notes: candidate.notes,
      skills: candidate.skills.map((s) => s.name),
      preferred_contact: candidate.preferredContact,
      preferred_location: candidate.preferredLocation,
      organization_id: candidate.organizationId,
      created_at: candidate.createdAt,
      updated_at: candidate.updatedAt,
    },
    { status: 201 }
  );
}
