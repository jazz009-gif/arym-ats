import { NextRequest } from "next/server";
import { getAuthUser } from "@/lib/auth-server";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  // Check if SMS provider is configured via env vars
  // In production, this would check org settings
  const smsConfigured = !!(
    process.env.TWILIO_ACCOUNT_SID ||
    process.env.RINGCENTRAL_API_KEY ||
    process.env.SMS_PROVIDER
  );

  return Response.json({
    sms_configured: smsConfigured,
    provider: smsConfigured ? (process.env.SMS_PROVIDER || "twilio") : null,
    daily_limit: 100,
  });
}
