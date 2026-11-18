import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser } from "@/lib/auth-server";

export const runtime = "nodejs";

const VALID_METHODS = ["call", "email", "sms", "note", "status_change"];
const VALID_OUTCOMES = [
  "connected",
  "no_answer",
  "left_voicemail",
  "wrong_number",
  "not_available",
  "retired",
  "deceased",
  "do_not_contact",
  "replied",
  "note",
  "sent",
  "failed",
];

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const { id } = await params;

  // Verify candidate belongs to tenant
  const candidate = await db.candidate.findFirst({
    where: { id, organizationId: user.organizationId },
  });
  if (!candidate) {
    return Response.json({ detail: "Candidate not found" }, { status: 404 });
  }

  const logs = await db.candidateContactLog.findMany({
    where: { candidateId: id },
    include: { user: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return Response.json({
    items: logs.map((log) => ({
      id: log.id,
      method: log.method,
      outcome: log.outcome,
      note: log.note,
      meta: log.meta,
      user_name: `${log.user.firstName} ${log.user.lastName}`,
      created_at: log.createdAt,
    })),
  });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const { id } = await params;
  const body = await req.json();

  // Verify candidate belongs to tenant
  const candidate = await db.candidate.findFirst({
    where: { id, organizationId: user.organizationId },
  });
  if (!candidate) {
    return Response.json({ detail: "Candidate not found" }, { status: 404 });
  }

  const method = body.method;
  const outcome = body.outcome || null;
  const note = body.note || null;
  const meta = body.meta ? JSON.stringify(body.meta) : null;

  if (!method || !VALID_METHODS.includes(method)) {
    return Response.json(
      { detail: `Invalid method. Must be one of: ${VALID_METHODS.join(", ")}` },
      { status: 400 }
    );
  }

  if (outcome && !VALID_OUTCOMES.includes(outcome)) {
    return Response.json(
      { detail: `Invalid outcome. Must be one of: ${VALID_OUTCOMES.join(", ")}` },
      { status: 400 }
    );
  }

  // Create contact log
  const log = await db.candidateContactLog.create({
    data: {
      organizationId: user.organizationId,
      candidateId: id,
      userId: user.id,
      method,
      outcome,
      note,
      meta,
    },
    include: { user: true },
  });

  // Update candidate fields based on contact
  const updateData: Record<string, unknown> = {
    lastContactedAt: new Date(),
    lastContactedBy: user.id,
    lastContactMethod: method,
    profileUpdatedAt: new Date(),
  };

  // If connected/replied, update lastRespondedAt
  if (outcome === "connected" || outcome === "replied") {
    updateData.lastRespondedAt = new Date();
  }

  // AUTO-FUNNEL: Any contact attempt (call/email/sms) assigns candidate to this recruiter
  // if they're not already assigned to someone else
  if (
    (method === "call" || method === "email" || method === "sms") &&
    (candidate.assignedRecruiterId === null || candidate.assignedRecruiterId === user.id) &&
    candidate.status === "available"
  ) {
    updateData.assignedRecruiterId = user.id;
    updateData.status = "assigned";
  }

  // If connected, definitely in funnel
  if (outcome === "connected" && (candidate.assignedRecruiterId === null || candidate.assignedRecruiterId === user.id)) {
    updateData.assignedRecruiterId = user.id;
    updateData.status = "assigned";
  }

  // If outcome is wrong_number / not_available / retired / deceased / do_not_contact
  // update candidate status accordingly
  if (outcome === "wrong_number" || outcome === "deceased" || outcome === "do_not_contact") {
    updateData.status = "not_available";
    if (outcome === "do_not_contact") {
      updateData.cooldownUntil = new Date(Date.now() + 365 * 86400000); // 1 year cooldown
    }
  } else if (outcome === "not_available") {
    updateData.status = "not_available";
    // Set cooldown if provided in meta
    if (body.meta?.cooldown_days) {
      updateData.cooldownUntil = new Date(Date.now() + body.meta.cooldown_days * 86400000);
    }
  } else if (outcome === "retired") {
    updateData.status = "not_available";
    updateData.cooldownUntil = new Date(Date.now() + 365 * 86400000);
  }

  await db.candidate.update({
    where: { id },
    data: updateData,
  });

  // Also record activity
  await db.activity.create({
    data: {
      organizationId: user.organizationId,
      userId: user.id,
      candidateId: id,
      type: method === "call" ? "candidate_contacted" : method === "email" ? "candidate_contacted" : "note_added",
      title: `${method.charAt(0).toUpperCase() + method.slice(1)}: ${candidate.firstName} ${candidate.lastName}`,
      description: note || outcome || undefined,
      meta: JSON.stringify({ method, outcome }),
    },
  });

  return Response.json({
    id: log.id,
    method: log.method,
    outcome: log.outcome,
    note: log.note,
    user_name: `${log.user.firstName} ${log.user.lastName}`,
    created_at: log.createdAt,
  }, { status: 201 });
}
