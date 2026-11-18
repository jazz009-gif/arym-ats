import { NextRequest } from "next/server";
import { getAuthUser } from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * v47 — Mass communication provider status.
 *
 * Mass email / mass SMS are delivered for real ONLY when a provider API is
 * configured via environment variables. Without a key the UI blocks mass
 * sending honestly instead of pretending the message went out.
 *
 *   Email: SENDGRID_API_KEY  or  RESEND_API_KEY (+ optional EMAIL_FROM)
 *   SMS:   TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN + TWILIO_FROM_NUMBER
 */
export async function GET(req: NextRequest) {
  // Auth is optional here (sandbox/mock sessions have no JWT) — this endpoint
  // only reports which provider keys the server has, no user data involved.
  const user = await getAuthUser(req);

  const emailProvider = process.env.SENDGRID_API_KEY
    ? "sendgrid"
    : process.env.RESEND_API_KEY
      ? "resend"
      : null;

  const smsProvider =
    process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER
      ? "twilio"
      : process.env.RINGCENTRAL_API_KEY
        ? "ringcentral"
        : null;

  return Response.json({
    email_configured: !!emailProvider,
    email_provider: emailProvider,
    email_from: process.env.EMAIL_FROM || null,
    sms_configured: !!smsProvider,
    sms_provider: smsProvider,
    sms_daily_limit: 100,
  });
}
