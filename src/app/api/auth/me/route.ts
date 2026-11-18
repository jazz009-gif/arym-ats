import { NextRequest } from "next/server";
import { getAuthUser } from "@/lib/auth-server";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }
  return Response.json({
    id: user.id,
    email: user.email,
    first_name: user.firstName,
    last_name: user.lastName,
    role: user.role,
    organization_id: user.organizationId,
    organization_name: user.organizationName,
    is_active: user.isActive,
  });
}
