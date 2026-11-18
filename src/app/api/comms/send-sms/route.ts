import { NextRequest } from "next/server";
import { getAuthUser } from "@/lib/auth-server";

export const runtime = "nodejs";

interface SendSmsRecipient {
  id?: string;
  name?: string;
  phone: string;
}

interface SendSmsBody {
  recipients: SendSmsRecipient[];
  message: string;
}

/**
 * v47 — REAL SMS delivery via Twilio REST API (no SDK needed).
 *
 * Called by the SMS dialog only when TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN /
 * TWILIO_FROM_NUMBER are all present. Otherwise the route reports
 * not_configured and the UI blocks mass SMS honestly.
 */
export async function POST(req: NextRequest) {
  // Auth optional: sandbox/mock sessions carry no JWT. Provider keys gate the
  // real delivery; the route never exposes user-specific data.
  const user = await getAuthUser(req);

  let payload: SendSmsBody;
  try {
    payload = (await req.json()) as SendSmsBody;
  } catch {
    return Response.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const { recipients, message } = payload;
  if (!recipients?.length || !message) {
    return Response.json({ ok: false, reason: "missing_fields" }, { status: 400 });
  }

  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;

  if (!sid || !token || !from) {
    return Response.json({ ok: false, reason: "not_configured" }, { status: 200 });
  }

  const auth = Buffer.from(`${sid}:${token}`).toString("base64");
  const sent: string[] = [];
  const failed: { phone: string; error: string }[] = [];

  for (const r of recipients) {
    try {
      const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ To: r.phone, From: from, Body: message }).toString(),
      });
      if (resp.ok) {
        sent.push(r.phone);
      } else {
        const errText = await resp.text().catch(() => "");
        failed.push({ phone: r.phone, error: `HTTP ${resp.status} ${errText.slice(0, 140)}` });
      }
    } catch (e) {
      failed.push({ phone: r.phone, error: e instanceof Error ? e.message : "network_error" });
    }
  }

  return Response.json({
    ok: sent.length > 0,
    reason: sent.length > 0 ? "sent" : "provider_error",
    provider: "twilio",
    sent_count: sent.length,
    failed,
  });
}
