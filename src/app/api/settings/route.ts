import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser } from "@/lib/auth-server";

export const runtime = "nodejs";

const PIPELINE_STAGES = [
  { key: "NEW", label: "New" },
  { key: "SUBMITTED", label: "Submitted" },
  { key: "INTERVIEW", label: "Interview" },
  { key: "OFFER", label: "Offer" },
  { key: "PLACED", label: "Placed" },
];

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const org = await db.organization.findUnique({
    where: { id: user.organizationId },
  });

  const allFlags = await db.featureFlag.findMany();
  const orgFlags = await db.organization.findUnique({
    where: { id: user.organizationId },
    select: { featureFlags: true },
  });
  const enabledFlagIds = new Set((orgFlags?.featureFlags || []).map((f) => f.id));

  return Response.json({
    organization: {
      id: org!.id,
      name: org!.name,
      slug: org!.slug,
      is_active: org!.isActive,
    },
    feature_flags: allFlags.map((f) => ({
      key: f.key,
      description: f.description,
      enabled: enabledFlagIds.has(f.id),
    })),
    pipeline_stages: PIPELINE_STAGES,
  });
}
