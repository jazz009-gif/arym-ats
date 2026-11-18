/**
 * v101 — GET /api/gsa/status
 * Super Admin → Settings → GSA card ke liye live status:
 * key configured hai ya nahi, is hour ki usage (1000/hr limit), DB cache rows,
 * static cache counts. Usage server-instance ke sliding window se aati hai.
 */

import { NextRequest, NextResponse } from "next/server";
import { gsaDbStats, gsaStaticStats, gsaUsage } from "@/lib/gsa-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const keyHeader = (req.headers.get("x-gsa-key") || "").trim();
  const envKey = (process.env.GSA_API_KEY || "").trim();
  const usage = gsaUsage();
  const stats = { ...gsaStaticStats(), ...(await gsaDbStats()) };

  return NextResponse.json({
    ok: true,
    key_configured: Boolean(keyHeader || envKey),
    key_source: keyHeader ? "super_admin" : envKey ? "env" : null,
    usage: {
      used: usage.used,
      limit: usage.limit,
      documented_limit: 1000,
      window_reset_at: usage.window_reset_at,
    },
    ...stats,
  });
}
