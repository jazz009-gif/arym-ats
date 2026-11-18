import { NextRequest } from "next/server";
import { getAuthUser } from "@/lib/auth-server";

export const runtime = "nodejs";

interface SendEmailRecipient {
  id?: string;
  name?: string;
  email: string;
}

interface SendEmailBody {
  recipients: SendEmailRecipient[];
  subject: string;
  body: string;
  sender?: string;
  bcc_sender?: boolean;
}

/**
 * v47 — REAL email delivery via provider API (SendGrid or Resend).
 *
 * Called by the Email dialog when a provider key is present. Without a key
 * the route reports not_configured and the UI blocks mass sending — the app
 * never fakes a delivery.
 */
export async function POST(req: NextRequest) {
  // Auth optional: sandbox/mock sessions carry no JWT. Identity is used only
  // for the sender name/email; provider keys gate the real delivery.
  const user = await getAuthUser(req);

  let payload: SendEmailBody;
  try {
    payload = (await req.json()) as SendEmailBody;
  } catch {
    return Response.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const { recipients, subject, body, sender, bcc_sender } = payload;
  if (!recipients?.length || !subject || !body) {
    return Response.json({ ok: false, reason: "missing_fields" }, { status: 400 });
  }

  const sendgridKey = process.env.SENDGRID_API_KEY;
  const resendKey = process.env.RESEND_API_KEY;

  if (!sendgridKey && !resendKey) {
    return Response.json({ ok: false, reason: "not_configured" }, { status: 200 });
  }

  const from = process.env.EMAIL_FROM || sender || user?.email || "recruiter@ats.local";
  const fromEmail = from.includes("<") ? from.match(/<(.+)>/)?.[1] || from : from;
  const fromName = user?.firstName ? `${user.firstName} ${user.lastName}`.trim() : "Recruiter";
  const sent: string[] = [];
  const failed: { email: string; error: string }[] = [];

  for (const r of recipients) {
    try {
      let resp: Response;
      if (sendgridKey) {
        resp = await fetch("https://api.sendgrid.com/v3/mail/send", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${sendgridKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            personalizations: [
              {
                to: [{ email: r.email, name: r.name || undefined }],
                bcc: bcc_sender ? [{ email: fromEmail }] : undefined,
              },
            ],
            from: { email: fromEmail, name: fromName },
            subject,
            content: [{ type: "text/plain", value: body }],
          }),
        });
      } else {
        resp = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: `${fromName} <${fromEmail}>`,
            to: [r.email],
            subject,
            text: body,
            bcc: bcc_sender ? [fromEmail] : undefined,
          }),
        });
      }
      if (resp.ok || resp.status === 202) {
        sent.push(r.email);
      } else {
        const errText = await resp.text().catch(() => "");
        failed.push({ email: r.email, error: `HTTP ${resp.status} ${errText.slice(0, 140)}` });
      }
    } catch (e) {
      failed.push({ email: r.email, error: e instanceof Error ? e.message : "network_error" });
    }
  }

  return Response.json({
    ok: sent.length > 0,
    reason: sent.length > 0 ? "sent" : "provider_error",
    provider: sendgridKey ? "sendgrid" : "resend",
    sent_count: sent.length,
    failed,
  });
}
