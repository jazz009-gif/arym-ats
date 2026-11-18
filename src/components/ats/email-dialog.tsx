"use client";

import { useState, useEffect, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Mail, Loader2, Send, Sparkles, AlertTriangle, CheckCircle2 } from "lucide-react";
import { apiFetch, getStoredToken } from "@/lib/api-client";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth-context";
// v145 — org outreach templates (admin-configurable in Settings → Templates & Pipeline)
import type { CommsTemplates } from "@/lib/mock-db";

export interface EmailRecipient {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
}

interface EmailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recipients: EmailRecipient[];
  onSent?: () => void;
  /** Optional prefilled subject — applied when the dialog opens. */
  initialSubject?: string;
  /** Optional prefilled body — applied when the dialog opens. */
  initialBody?: string;
}

const EMAIL_TEMPLATES = [
  {
    id: "intro",
    name: "Introduction",
    subject: "Job Opportunity - {{company}}",
    body: `Hi {{firstName}},

I hope this email finds you well. I'm reaching out from {{company}} regarding an exciting healthcare opportunity that matches your profile as a {{profession}} {{specialty}}.

Would you be available for a brief call this week to discuss?

Best regards,
{{recruiterName}}
{{company}}`,
  },
  {
    id: "follow_up",
    name: "Follow Up",
    subject: "Following up - {{company}}",
    body: `Hi {{firstName}},

I wanted to follow up on my previous message regarding the {{specialty}} position. 

Are you still open to new opportunities? I'd love to connect and share more details.

Best regards,
{{recruiterName}}`,
  },
  {
    id: "interview_invite",
    name: "Interview Invitation",
    subject: "Interview Invitation - {{company}}",
    body: `Hi {{firstName}},

Great news! Our client would like to schedule an interview with you for the {{specialty}} position in {{location}}.

Please let me know your availability for this week.

Best regards,
{{recruiterName}}`,
  },
];

export function EmailDialog({ open, onOpenChange, recipients, onSent, initialSubject, initialBody }: EmailDialogProps) {
  const { user } = useAuth();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [bcc, setBcc] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState("");
  const [sending, setSending] = useState(false);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [emailProvider, setEmailProvider] = useState<string | null>(null);
  // v145 — org templates saved by the admin in Settings → Templates & Pipeline;
  // they join the built-in three in the dropdown (empty ones stay hidden).
  const [adminTpls, setAdminTpls] = useState<{ id: string; name: string; subject: string; body: string }[]>([]);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) {
      apiFetch<CommsTemplates>("/api/v1/settings/comms-templates")
        .then((t) => {
          const items: { id: string; name: string; subject: string; body: string }[] = [];
          if (t.email_template?.trim()) items.push({ id: "org_email", name: "Org — Email template", subject: "", body: t.email_template });
          if (t.offer_email_template?.trim()) items.push({ id: "org_offer", name: "Org — Offer email", subject: "", body: t.offer_email_template });
          if (t.followup_template?.trim()) items.push({ id: "org_followup", name: "Org — Follow-up", subject: "", body: t.followup_template });
          if (t.interview_template?.trim()) items.push({ id: "org_interview", name: "Org — Interview reminder", subject: "", body: t.interview_template });
          setAdminTpls(items);
        })
        .catch(() => setAdminTpls([]));
    }
  }, [open]);

  useEffect(() => {
    if (open) {
      setSubject(initialSubject || "");
      setBody(initialBody || "");
      setBcc(false);
      setSelectedTemplate("");
      // v47 — provider status from the comms layer. Mass email is delivered
      // for real ONLY when an email API (SendGrid/Resend) is configured.
      const headers: Record<string, string> = {};
      const token = getStoredToken();
      if (token) headers.Authorization = `Bearer ${token}`;
      fetch("/api/comms/status", { headers })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { email_configured?: boolean; email_provider?: string | null } | null) => {
          setEmailConfigured(!!d?.email_configured);
          setEmailProvider(d?.email_provider ?? null);
        })
        .catch(() => {
          setEmailConfigured(false);
          setEmailProvider(null);
        });
    }
  }, [open, initialSubject, initialBody]);

  function applyTemplate(templateId: string) {
    const template = [...EMAIL_TEMPLATES, ...adminTpls].find((t) => t.id === templateId);
    if (!template) return;
    setSelectedTemplate(templateId);
    // v145 — org templates carry body only: leave the recruiter's subject alone
    if (template.subject) setSubject(template.subject);
    setBody(template.body);
  }

  function insertVariable(variable: string) {
    const textarea = bodyRef.current;
    const insertText = ` {{${variable}}}`;
    if (!textarea) {
      setBody((prev) => prev + insertText);
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const newText = body.slice(0, start) + insertText + body.slice(end);
    setBody(newText);
    // Restore cursor position after the inserted text
    setTimeout(() => {
      textarea.focus();
      const newCursorPos = start + insertText.length;
      textarea.setSelectionRange(newCursorPos, newCursorPos);
    }, 0);
  }

  async function handleAiGenerate() {
    setAiGenerating(true);
    try {
      const resp = await fetch("/api/ai/email-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipient_name: recipients[0]?.first_name || "candidate",
          profession: "",
          specialty: "",
          tone: "professional",
          purpose: subject || "introduction",
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        setBody(data.body || data.draft || "");
        toast.success("AI draft generated");
      } else {
        // Fallback: use template
        applyTemplate("intro");
        toast.info("AI not configured — using template");
      }
    } catch {
      applyTemplate("intro");
      toast.info("Using template");
    } finally {
      setAiGenerating(false);
    }
  }

  const isMass = recipients.length > 1;
  // v47 — mass email requires a provider API. No API → no fake delivery.
  const massBlocked = isMass && !emailConfigured;

  async function logContacts(method: string) {
    for (const r of recipients) {
      await apiFetch(`/api/v1/candidates/${r.id}/contact-log`, {
        method: "POST",
        body: JSON.stringify({
          method,
          outcome: "sent",
          note: `Subject: ${subject}`,
          meta: { subject, body_preview: body.substring(0, 200), bcc },
        }),
      });
    }
  }

  async function handleSend() {
    if (!subject || !body) {
      toast.error("Subject and body are required");
      return;
    }
    if (recipients.length === 0) {
      toast.error("No recipients selected");
      return;
    }

    setSending(true);
    try {
      if (emailConfigured) {
        // Provider API present — deliver for real via the comms layer.
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        const token = getStoredToken();
        if (token) headers.Authorization = `Bearer ${token}`;
        const resp = await fetch("/api/comms/send-email", {
          method: "POST",
          headers,
          body: JSON.stringify({
            recipients: recipients.map((r) => ({ id: r.id, name: `${r.first_name} ${r.last_name}`, email: r.email })),
            subject,
            body,
            sender: user?.email || undefined,
            bcc_sender: bcc,
          }),
        });
        const data = await resp.json().catch(() => null);
        if (!resp.ok || !data?.ok) {
          toast.error(data?.reason === "not_configured"
            ? "Email API not configured on the server — ask your admin to add SENDGRID_API_KEY or RESEND_API_KEY"
            : `Email delivery failed${data?.failed?.[0]?.error ? `: ${data.failed[0].error}` : ""}`);
          return;
        }
        // Mass email (>1 recipient) goes into the funnel — logged as mass_email
        await logContacts(recipients.length > 1 ? "mass_email" : "email");
        toast.success(`Email sent to ${data.sent_count} recipient${data.sent_count > 1 ? "s" : ""} via ${data.provider}`);
      } else {
        // No API — single email only: free deep link into the mail client.
        // (Mass without an API is blocked above and never reaches here.)
        await logContacts("email");
        const toEmails = recipients.map((r) => r.email).join(",");
        const mailtoUrl = `mailto:${toEmails}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
        window.location.href = mailtoUrl;
        toast.info("Opening your mail app");
      }
      onSent?.();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to send email");
    } finally {
      setSending(false);
    }
  }

  const recruiterEmail = user?.email || "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="w-[70vw] sm:max-w-5xl max-h-[90vh] flex flex-col"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2 text-lg">
            <Mail className="h-5 w-5 text-emerald-600" />
            Send Email
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 flex-1 overflow-y-auto pr-1">
          {/* Email Provider status — v47 honest gate */}
          <div className={`flex items-start gap-2 rounded-lg p-3 text-sm ${emailConfigured ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-amber-50 text-amber-700 border border-amber-200"}`}>
            {emailConfigured ? (
              <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            )}
            <div>
              <p className="font-medium">
                {emailConfigured
                  ? `Email API: ${emailProvider === "sendgrid" ? "SendGrid" : emailProvider === "resend" ? "Resend" : "Connected"} — emails are delivered for real`
                  : "Email API: Not configured"}
              </p>
              <p className="text-xs mt-0.5">
                {emailConfigured
                  ? "Delivery happens through your agency's email provider."
                  : isMass
                    ? "Mass email needs an email API. Admin must add SENDGRID_API_KEY or RESEND_API_KEY (+ EMAIL_FROM) — without the API mass email cannot be delivered."
                    : "Single email still works free — it opens your mail app with the draft ready. Admin can add an email API key to deliver for real."}
              </p>
            </div>
          </div>

          {/* From — recruiter's email (read-only) */}
          <div className="space-y-2">
            <Label>From</Label>
            <Input value={recruiterEmail} disabled className="bg-slate-50" />
          </div>

          {/* Recipients */}
          <div className="space-y-2">
            <Label>To ({recipients.length} recipients)</Label>
            <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-200 p-3 min-h-[44px] max-h-28 overflow-y-auto">
              {recipients.length === 0 ? (
                <span className="text-sm text-muted-foreground">No recipients</span>
              ) : (
                recipients.map((r) => (
                  <Badge key={r.id} variant="secondary" className="text-xs">
                    {r.first_name} {r.last_name}
                    <span className="ml-1 text-muted-foreground">&lt;{r.email}&gt;</span>
                  </Badge>
                ))
              )}
            </div>
          </div>

          {/* BCC toggle */}
          <div className="flex items-start gap-2">
            <Checkbox
              id="bcc"
              checked={bcc}
              onCheckedChange={(v) => setBcc(v === true)}
            />
            <div>
              <Label htmlFor="bcc" className="text-sm cursor-pointer">BCC recipients — Keep you in loop</Label>
              <p className="text-xs text-muted-foreground">A copy will be sent to your email to keep you in the loop.</p>
            </div>
          </div>

          {/* Template selector + AI */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>Template</Label>
              <Select value={selectedTemplate} onValueChange={applyTemplate}>
                <SelectTrigger className="h-10 min-h-[40px]"><SelectValue placeholder="Select a template..." /></SelectTrigger>
                <SelectContent>
                  {EMAIL_TEMPLATES.map((t) => (
                    <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                  ))}
                  {adminTpls.map((t) => (
                    <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>AI Draft</Label>
              <Button
                variant="outline"
                className="w-full h-10"
                onClick={handleAiGenerate}
                disabled={aiGenerating}
              >
                {aiGenerating ? (
                  <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Generating...</>
                ) : (
                  <><Sparkles className="mr-2 h-4 w-4 text-violet-600" /> Generate with AI</>
                )}
              </Button>
            </div>
          </div>

          {/* Subject */}
          <div className="space-y-2">
            <Label htmlFor="subject">Subject</Label>
            <Input
              id="subject"
              placeholder="Email subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </div>

          {/* Variable insert buttons */}
          <div className="space-y-2">
            <Label>Insert variable</Label>
            <div className="flex flex-wrap gap-1.5">
              {["firstName", "lastName", "profession", "specialty", "location", "state", "company", "recruiterName"].map((v) => (
                <button
                  key={v}
                  onClick={() => insertVariable(v)}
                  className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                >
                  {`{{${v}}}`}
                </button>
              ))}
            </div>
          </div>

          {/* Body */}
          <div className="space-y-2">
            <Label htmlFor="body">Message</Label>
            <Textarea
              ref={bodyRef}
              id="body"
              rows={10}
              placeholder="Email body... (click variable buttons to insert at cursor)"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="resize-y"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 shrink-0 border-t border-slate-100 pt-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={handleSend}
            disabled={sending || massBlocked}
            className="bg-emerald-600 hover:bg-emerald-700"
          >
            {sending ? (
              <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Sending...</>
            ) : massBlocked ? (
              <><AlertTriangle className="mr-2 h-4 w-4" /> Email API required</>
            ) : (
              <><Send className="mr-2 h-4 w-4" /> {emailConfigured ? `Send to ${recipients.length} recipient${recipients.length > 1 ? "s" : ""}` : "Open mail app"}</>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
