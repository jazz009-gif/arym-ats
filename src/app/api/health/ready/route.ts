import { db } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({ status: "ready", database: "ok" });
  } catch (e) {
    return Response.json(
      { status: "not_ready", database: "error", detail: String(e) },
      { status: 503 }
    );
  }
}
