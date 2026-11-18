/**
 * v101 — POST/GET /api/gsa/rate
 * Cache-first GSA per-diem resolver (static → DB → GSA API).
 * API key client ke `x-gsa-key` header se aati hai (Super Admin Settings)
 * ya GSA_API_KEY env var se. Full logic: src/lib/gsa-server.ts
 */

import { NextRequest, NextResponse } from "next/server";
import { resolveGsaRateServer } from "@/lib/gsa-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handle(zip: string | null, location: string | null, fy: number | null, apiKey: string | null) {
  const result = await resolveGsaRateServer({ zip, location, fy, apiKey });
  const status = result.ok ? 200 : result.error === "no_api_key" ? 400 : result.error === "rate_limited" ? 429 : 502;
  return NextResponse.json(result, { status });
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    // empty body allowed (GET-style usage)
  }
  return handle(
    typeof body.zip === "string" ? body.zip : null,
    typeof body.location === "string" ? body.location : null,
    typeof body.fy === "number" ? body.fy : null,
    req.headers.get("x-gsa-key")
  );
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  return handle(sp.get("zip"), sp.get("location"), sp.get("fy") ? Number(sp.get("fy")) : null, req.headers.get("x-gsa-key"));
}
