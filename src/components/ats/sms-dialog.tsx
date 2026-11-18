"use client";

import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { MessageSquare, Loader2, Send, AlertTriangle, CheckCircle2 } from "lucide-react";
import { apiFetch, getStoredToken } from "@/lib/api-client";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth-context";
// v145 — org SMS template (admin-configurable in Settings → Templates & Pipeline)
import type { CommsTemplates } from "@/lib/mock-db";

export interface SmsRecipient {
  id: string;
  first_name: string;
  last_name: string;
  phone: string | null;
}

interface SmsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recipients: SmsRecipient[];
  onSent?: () => void;
}

const SMS_DAILY_LIMIT = 100;
const SMS_CHAR_LIMIT = 160;

export function SmsDialog({ open, onOpenChange, recipients, onSent }: SmsDialogProps) {
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [smsConfigured, setSmsConfigured] = useState(false);
  const [smsProvider, setSmsProvider] = useState<string | null>(null);
  // v145 — the org SMS template prefills the message box (variables swapped
  // where known; unknown ones stay for the recruiter to fill).
  const { user } = useAuth();

  useEffect(() => {
    if (open) {
      setMessage("");
      // v145 — prefill from the admin's message template when one is saved
      apiFetch<CommsTemplates>("/api/v1/settings/comms-templates")
        .then((t) => {
          const tpl = t.message_template?.trim();
          if (!tpl) return;
          const firstName = recipients[0]?.first_name || "";
          const recruiterName = user ? `${user.first_name} ${user.last_name}`.trim() : "";
          setMessage(
            tpl
              .replace(/\{\{candidate_name\}\}/g, firstName)
              .replace(/\{\{firstName\}\}/g, firstName)
              .replace(/\{\{recruiter_name\}\}/g, recruiterName),
          );
        })
        .catch(() => {});
      // v47 — provider status from the comms layer. Mass SMS is delivered for
      // real ONLY when an SMS API (Twilio) is configured on the server.
      const headers: Record<string, string> = {};
      const token = getStoredToken();
      if (token) headers.Authorization = `Bearer ${token}`;
      fetch("/api/comms/status", { headers })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { sms_configured?: boolean; sms_provider?: string | null } | null) => {
          setSmsConfigured(!!d?.sms_configured);
          setSmsProvider(d?.sms_provider ?? null);
        })
        .catch(() => {
          setSmsConfigured(false);
          setSmsProvider(null);
        });
    }
  }, [open]);

  const validRecipients = recipients.filter((r) => r.phone);
  const exceedsLimit = validRecipients.length > SMS_DAILY_LIMIT;
  const charCount = message.length;
  const smsCount = Math.ceil(charCount / SMS_CHAR_LIMIT);
  const isMass = validRecipients.length > 1;
  // v47 — mass SMS requires a provider API. No API → no fake delivery.
  const massBlocked = isMass && !smsConfigured;

  async function logContacts(method: string) {
    for (const r of validRecipients) {
      await apiFetch(`/api/v1/candidates/${r.id}/contact-log`, {
        method: "POST",
        body: JSON.stringify({
          method,
          outcome: "sent",
          note: `SMS: ${message.substring(0, 100)}`,
          meta: { message },
        }),
      });
    }
  }

  async function handleSend() {
    if (!message) {
      toast.error("Message is required");
      return;
    }
    if (validRecipients.length === 0) {
      toast.error("No recipients with phone numbers");
      return;
    }

    setSending(true);
    try {
      if (smsConfigured) {
        // Provider API present — deliver for real via the comms layer.
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        const token = getStoredToken();
        if (token) headers.Authorization = `Bearer ${token}`;
        const resp = await fetch("/api/comms/send-sms", {
          method: "POST",
          headers,
          body: JSON.stringify({
            recipients: validRecipients.map((r) => ({ id: r.id, name: `${r.first_name} ${r.last_name}`, phone: r.phone })),
            message,
          }),
        });
        const data = await resp.json().catch(() => null);
        if (!resp.ok || !data?.ok) {
          toast.error(data?.reason === "not_configured"
            ? "SMS API not configured on the server — ask your admin to add Twilio keys"
            : `SMS delivery failed${data?.failed?.[0]?.error ? `: ${data.failed[0].error}` : ""}`);
          return;
        }
        // Mass SMS (>1 recipient) goes into the funnel — logged as mass_sms
        await logContacts(validRecipients.length > 1 ? "mass_sms" : "sms");
        toast.success(`SMS sent to ${data.sent_count} recipient${data.sent_count > 1 ? "s" : ""} via ${data.provider}`);
      } else {
        // No API — single SMS only: free deep link into the device messenger.
        // (Mass without an API is blocked above and never reaches here.)
        await logContacts("sms");
        const numbers = validRecipients.map((r) => r.phone).join(",");
        window.location.href = `sms:${numbers}?body=${encodeURIComponent(message)}`;
        toast.info("Opening your messenger app");
      }
      onSent?.();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to send SMS");
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="w-[70vw] sm:max-w-3xl max-h-[90vh] overflow-y-auto"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <MessageSquare className="h-5 w-5 text-emerald-600" />
            Send Text Message (SMS)
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* SMS Provider status — v47 honest gate */}
          <div className={`flex items-start gap-2 rounded-lg p-3 text-sm ${smsConfigured ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-amber-50 text-amber-700 border border-amber-200"}`}>
            {smsConfigured ? (
              <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            )}
            <div>
              <p className="font-medium">
                {smsConfigured
                  ? `SMS API: ${smsProvider === "twilio" ? "Twilio" : smsProvider === "ringcentral" ? "RingCentral" : "Connected"} — messages are delivered for real`
                  : "SMS API: Not configured"}
              </p>
              <p className="text-xs mt-0.5">
                {smsConfigured
                  ? "Delivery and replies are tracked automatically by your provider."
                  : isMass
                    ? "Mass SMS needs an SMS API. Admin must add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER — without the API mass SMS cannot be delivered."
                    : "Single SMS still works free — it opens your device's messenger app. Admin can add Twilio keys to deliver for real."}
              </p>
            </div>
          </div>

          {/* Recipients */}
          <div className="space-y-2">
            <Label>Recipients ({validRecipients.length} with phone numbers)</Label>
            <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-200 p-3 min-h-[44px] max-h-28 overflow-y-auto">
              {validRecipients.length === 0 ? (
                <span className="text-sm text-muted-foreground">No recipients with phone numbers</span>
              ) : (
                validRecipients.map((r) => (
                  <Badge key={r.id} variant="secondary" className="text-xs">
                    {r.first_name} {r.last_name}
                  </Badge>
                ))
              )}
            </div>
          </div>

          {/* Limit warning */}
          {exceedsLimit && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <div>
                <p className="font-medium">Daily SMS limit exceeded</p>
                <p className="text-xs mt-0.5">
                  You're sending to {validRecipients.length} but limit is {SMS_DAILY_LIMIT}. Select fewer recipients.
                </p>
              </div>
            </div>
          )}

          {/* Message */}
          <div className="space-y-2">
            <Label htmlFor="smsMessage">Message</Label>
            <Textarea
              id="smsMessage"
              rows={4}
              placeholder="Type your SMS message..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={SMS_CHAR_LIMIT * 3}
            />
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{charCount} characters</span>
              <span>{smsCount} SMS {smsCount > 1 ? "(concatenated)" : ""}</span>
            </div>
          </div>

          {/* Variable hints */}
          <div className="space-y-2">
            <Label>Quick insert</Label>
            <div className="flex flex-wrap gap-1.5">
              {["{{firstName}}", "{{lastName}}", "{{profession}}", "{{specialty}}"].map((v) => (
                <button
                  key={v}
                  onClick={() => setMessage((prev) => prev + " " + v)}
                  className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={handleSend}
            disabled={sending || !message || validRecipients.length === 0 || exceedsLimit || massBlocked}
            className="bg-emerald-600 hover:bg-emerald-700"
          >
            {sending ? (
              <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Sending...</>
            ) : massBlocked ? (
              <><AlertTriangle className="mr-2 h-4 w-4" /> SMS API required</>
            ) : smsConfigured ? (
              <><Send className="mr-2 h-4 w-4" /> Send to {validRecipients.length}</>
            ) : (
              <><Send className="mr-2 h-4 w-4" /> Open messenger</>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
