"use client";

/**
 * v111 — EMAIL INTEGRATION, SIMPLIFIED (one dialog, one source of truth)
 *
 * The Email Source created here is the SINGLE email configuration surface —
 * the legacy "Email thread" / "Email forward" cards were removed in v111 and
 * the shared records + ingestion pipeline underneath are unchanged.
 *
 * AGENCY ADMIN (the default surface — not a technical integration engineer):
 *   SETUP   — two OAuth buttons (Continue with Google / Continue with
 *             Microsoft), a "Connected ✓" confirmation, then ONE question:
 *             the approved sender domain(s) (`@company.com`). Saving turns
 *             automatic monitoring on. No tokens, no polling settings, no
 *             parser internals, no 14-point test screens.
 *   DAY-2   — Overview (connected state, domains, last received / processed,
 *             pending approvals, recent imports) + Job Feed (the incoming
 *             email-derived files: "File Found — Approval Needed" for the
 *             first unknown format, automatic processing after approval).
 *   FORWARDING — the alternative delivery method lives INSIDE the same setup
 *             flow (unique ARYM receiving address + verify code); forwarded
 *             messages enter the SAME pipeline. No separate card anywhere.
 *
 * SUPER ADMIN: the same dialog gains Tests (the 14-point config tester) and
 * Technical (polling fallback, push state, quarantine / snapshot switches,
 * sandbox demonstrations) — the advanced diagnostics live ONLY here.
 *
 * Everything runs on the SAME endpoints + shared ingestion pipeline as v110
 * (no engine rebuild); every simulation is labeled SANDBOX SIMULATION.
 *
 * v113 — three clarity upgrades requested by the owner:
 *   1. The domains question accepts AS MANY domains as the client needs
 *      (comma separated, live chips preview + a count as you type) — e.g. a
 *      client that sends from @lotusone.com AND @aya.com approves both.
 *   2. Job Feed rows read like an EVENT LOG: "Email received from … · time",
 *      then "Attachment: …" on its own line, and a "What is this list?"
 *      explainer at the top of the tab.
 *   3. The Forward-emails card explains IN PLACE what the receiving address
 *      is and why a verification code exists.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import {
  AlertTriangle, BadgeCheck, Check, CheckCircle2, Copy, FileSpreadsheet, FlaskConical, Inbox,
  Link2, Loader2, Mail, MailCheck, Pause, Play, RefreshCw, Send, Settings2, ShieldAlert,
  ShieldCheck, Unplug, XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { EXCEL_FIELD_OPTIONS, suggestJobFieldMapping } from "@/lib/job-field-map";
import { apiFetch } from "@/lib/api-client";
import { toast } from "sonner";

/* ------------------------------------------------------------------ */
/* types mirroring the redacted API payloads                           */
/* ------------------------------------------------------------------ */

interface EmailScheduleView {
  next_poll_at: string | null;
  poll_due: boolean;
  reconciliation_due: boolean;
  push_active: boolean;
  health: "disconnected" | "healthy" | "delayed" | "failing";
}

interface EmailSourceView {
  id: string;
  org_id: string;
  client: string;
  method: "mailbox" | "forwarding";
  provider: string | null;
  provider_label: string | null;
  mailbox_account: string | null;
  oauth_connected: boolean;
  oauth_account: string | null;
  oauth_connected_at: string | null;
  oauth_expires_at: string | null;
  sender_allowlist: string[];
  forwarding_address: string | null;
  forwarding_verified: boolean;
  poll_minutes: number;
  push_enabled: boolean;
  push_state: "active" | "unavailable" | "off";
  enabled: boolean;
  quarantine_unknown: boolean;
  allow_snapshot_close: boolean;
  status: "draft" | "awaiting_connection" | "connected" | "disconnected";
  created_by: string;
  updated_at?: string;
  schedule: {
    last_email_received_at: string | null;
    last_email_processed_at: string | null;
    last_successful_sync_at: string | null;
    last_poll_at: string | null;
    next_poll_at: string | null;
    last_reconciliation_at: string | null;
    last_failure_at: string | null;
    last_failure: string | null;
    consecutive_failures: number;
  };
}

interface EmailAttachmentView {
  name: string; mime: string; kind: string; size: number; hash: string;
  headers?: string[]; rows?: string[][]; parse_error?: string | null;
}

interface EmailMessageView {
  id: string; message_id: string; from: string; to: string; subject: string; body: string;
  received_at: string; transport: string; attachments: EmailAttachmentView[];
  declares_full_snapshot: boolean;
  status: "pending" | "needs_mapping" | "review" | "quarantined" | "processed" | "failed" | "duplicate";
  result: { at: string; mapping_version: number | null; added: number; updated: number; unchanged: number; rejected: number; closed: number; status_text: string; parts: { name: string; kind: string; added: number; updated: number; unchanged: number; rejected: number; error?: string | null }[]; triggered_by: string } | null;
  quarantine_reason?: string | null;
}

interface EmailSourcePayload {
  source: EmailSourceView | null;
  schedule_view: EmailScheduleView | null;
  fixture_kinds: { id: string; label: string; blurb: string }[];
  poll_options: number[];
  provider_meta: Record<string, { label: string; oauth: string; blurb: string }>;
  forwarding_instructions: string[];
  messages?: EmailMessageView[];
}

interface EmailTestRow { id: number; key: string; name: string; result: "pass" | "fail" | "warning" | "not_applicable"; detail: string }

interface EmailHistoryRow {
  id: string; message_id: string; subject: string; from: string; received_at: string; at: string;
  attachments: string[]; mapping_version: number | null;
  added: number; updated: number; unchanged: number; rejected: number; closed: number;
  status: string; failure_reason: string | null; triggered_by: string;
}

const STATUS_CHIP: Record<string, string> = {
  processed: "border-emerald-200 bg-emerald-50 text-emerald-700",
  pending: "border-sky-200 bg-sky-50 text-sky-700",
  needs_mapping: "border-violet-200 bg-violet-50 text-violet-700",
  review: "border-violet-200 bg-violet-50 text-violet-700",
  quarantined: "border-amber-200 bg-amber-50 text-amber-700",
  failed: "border-red-200 bg-red-50 text-red-600",
  duplicate: "border-slate-200 bg-slate-50 text-slate-500",
  partial: "border-amber-200 bg-amber-50 text-amber-700",
};

/** v111 — the Job Feed's plain-language status lines (P3/P4): the FIRST file
 *  of an unknown format reads "File Found — Approval Needed"; after one
 *  approval the same format imports itself. */
const FEED_STATUS_LABEL: Record<string, string> = {
  pending: "Received — processes automatically",
  needs_mapping: "File Found — Approval Needed",
  review: "File Found — Approval Needed",
  quarantined: "Held for review — sender not approved",
  processed: "Imported",
  failed: "Could not be processed",
  duplicate: "Duplicate — skipped",
};

const ATTACHMENT_TYPE: Record<string, string> = {
  xlsx: "Excel (.xlsx)", xls: "Excel (.xls)", csv: "CSV", body_table: "Email body table",
  unsupported: "Unsupported", malformed: "Unreadable",
};

const HEALTH_CHIP: Record<string, { label: string; cls: string }> = {
  healthy: { label: "Healthy", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  delayed: { label: "Waiting for first sync", cls: "border-sky-200 bg-sky-50 text-sky-700" },
  failing: { label: "Needs attention", cls: "border-red-200 bg-red-50 text-red-600" },
  disconnected: { label: "Not connected", cls: "border-slate-200 bg-slate-50 text-slate-500" },
};

const ago = (iso: string | null | undefined) =>
  iso ? formatDistanceToNow(new Date(iso), { addSuffix: true }) : "—";

const fmt = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—";

const domainChipsOf = (list: string[]) =>
  (list || []).map((s) => s.trim()).filter(Boolean);

/* ------------------------------------------------------------------ */
/* the component                                                       */
/* ------------------------------------------------------------------ */

export function EmailAutomationDialog({
  open,
  onOpenChange,
  client,
  clientLabel,
  asSuper = false,
  orgId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  client: string;
  clientLabel?: string;
  asSuper?: boolean;
  orgId?: string;
  onSaved?: () => void;
}) {
  const base = asSuper ? "/api/v1/super/email" : "/api/v1/admin/email";
  const qs = useMemo(() => {
    const p = new URLSearchParams({ client });
    if (asSuper && orgId) p.set("org_id", orgId);
    return p.toString();
  }, [client, asSuper, orgId]);

  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<EmailSourcePayload | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState("overview");
  // the simple setup flow (v112): TWO options side by side — Connect mail /
  // Forward emails — then domains → done (derived from the source, so a
  // half-finished setup resumes at the right step with no state machine)
  const [verifyCode, setVerifyCode] = useState("");
  const [domainsDraft, setDomainsDraft] = useState("");
  const [editingDomains, setEditingDomains] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [simScenario, setSimScenario] = useState("daily_xlsx");
  const [openMessage, setOpenMessage] = useState<EmailMessageView | null>(null);
  const [history, setHistory] = useState<EmailHistoryRow[]>([]);
  const [testRows, setTestRows] = useState<EmailTestRow[] | null>(null);
  const [testSummary, setTestSummary] = useState("");
  const [testScenario, setTestScenario] = useState("daily_xlsx");

  const src = data?.source || null;
  // a SECOND reference the JSX reads — TS aliased-condition narrowing would
  // otherwise collapse `src` to `never` inside setup branches
  const wsrc: EmailSourceView | null | undefined = data?.source;
  const connected = !!src && src.status === "connected";
  // setup vs console: a source that is connected AND has approved domains is
  // DONE (even when paused — pausing is a day-2 action, not setup)
  const setupDone = !!src && src.status === "connected" && src.sender_allowlist.length > 0;

  const load = useCallback(async (keepTab = true): Promise<EmailSourcePayload | null> => {
    setLoading(true);
    try {
      const d = await apiFetch<EmailSourcePayload>(`${base}/source?${qs}`);
      setData(d);
      if (d.source) setDomainsDraft(domainChipsOf(d.source.sender_allowlist).join(", "));
      if (!keepTab) setTab("overview");
      return d;
    } catch (e: any) {
      toast.error(e.message || "Could not load the email configuration");
      return null;
    } finally {
      setLoading(false);
    }
  }, [base, qs]);

  useEffect(() => {
    if (open) {
      setTab("overview");
      setTestRows(null);
      setOpenMessage(null);
      setVerifyCode("");
      setConfirmDisconnect(false);
      setEditingDomains(false);
      load(false);
    }
     
  }, [open, client]);

  useEffect(() => {
    if (open) {
      apiFetch<EmailHistoryRow[]>(`${base}/history?${qs}&limit=50`).then(setHistory).catch(() => {});
    }
  }, [open, base, qs, data?.source?.updated_at]);

  const call = async (path: string, body: Record<string, unknown>, label: string) => {
    setBusy(label);
    try {
      const r = await apiFetch<Record<string, any>>(`${base}${path}`, { method: "POST", body: JSON.stringify(body) });
      await load();
      return r;
    } catch (e: any) {
      toast.error(e.message || `${label} failed`);
      return null;
    } finally {
      setBusy(null);
    }
  };

  /* ---------------- setup actions (the simple flow) ---------------- */

  /** ONE OAuth click = create the source + authorize (sandbox simulation).
   *  The password is never asked for; no token is ever shown. */
  const connectProvider = async (provider: "gmail" | "m365") => {
    const saved = await call("/source", { client, method: "mailbox", provider }, `connect-${provider}`);
    if (!saved) return;
    const r = await call("/source/connect", { client, provider }, `connect-${provider}`);
    if (r) {
      toast.success(`Connected to ${provider === "gmail" ? "Google" : "Microsoft"} (sandbox simulation)`);
      onSaved?.();
    }
  };

  const startForwarding = async () => {
    const saved = await call("/source", { client, method: "forwarding" }, "forwarding-start");
    if (!saved) return;
    const r = await call("/forwarding/init", { client }, "forwarding-init");
    if (r) toast.success("ARYM receiving address generated — the verification email is in your mailbox (sandbox)");
  };

  const verifyForwarding = async () => {
    const r = await call("/forwarding/verify", { client, code: verifyCode }, "forwarding-verify");
    if (r) toast.success("Forwarding verified — the receiving address is live (sandbox)");
  };

  /** Save the approved sender domains + turn automatic monitoring on. */
  const saveDomains = async (activate: boolean) => {
    const draft = domainsDraft;
    if (!domainChipsOf(draft.split(",")).length) {
      toast.error("Add at least one sender domain, for example @company.com");
      return;
    }
    const r = await call("/source/schedule", { client, sender_allowlist: draft, ...(activate ? { paused: false } : {}) }, "save-domains");
    if (r) {
      if (r.warning) toast.warning(r.warning, { duration: 8000 });
      if (activate) {
        toast.success("Email connected — automatic monitoring is ON for this client");
        setEditingDomains(false);
        onSaved?.();
      } else {
        toast.success("Sender domains saved");
        setEditingDomains(false);
      }
    }
  };

  /* ---------------- console actions ---------------- */

  const syncNow = async () => {
    const r = await call("/sync", { client }, "sync");
    if (r) toast.success(r.message || "Sync complete");
  };

  const retryFailed = async () => {
    const r = await call("/sync", { client, include_failed: true }, "retry-failed");
    if (r) toast.success(r.message || "Retry complete");
  };

  const simulateIncoming = async () => {
    // no explicit day — the server rotates fresh content per delivery
    // (sending the byte-identical sheet again is a DUPLICATE by design)
    const r = await call("/simulate", { client, scenario: simScenario }, "simulate");
    if (r) {
      toast.success(r.note || "Email delivered");
      if (r.message) {
        setOpenMessage(r.message as EmailMessageView);
        setTab("feed");
      }
    }
  };

  const processMessage = async (m: EmailMessageView) => {
    const r = await call("/messages/process", { message_id: m.id }, `process-${m.id}`);
    if (r) {
      toast.success(r.message?.result?.status_text || "Processed");
      setOpenMessage(r.message as EmailMessageView);
    }
  };

  const approveSender = async (m: EmailMessageView) => {
    const r = await call("/approve-sender", { client, sender: m.from, message_id: m.id }, `approve-sender-${m.id}`);
    if (r) toast.success(`${m.from} approved — the email returns to the Job Feed for the next sync`);
  };

  const pauseResume = async () => {
    if (!src) return;
    const r = await call("/source/schedule", { client, paused: !src.enabled }, "pause");
    if (r) toast.success(src.enabled ? "Email processing paused — nothing imports until you resume" : "Email processing resumed");
  };

  const reconnectMailbox = async () => {
    const provider = (src?.provider === "m365" ? "m365" : "gmail") as "gmail" | "m365";
    const r = await call("/source/connect", { client, provider }, "reconnect");
    if (r) toast.success("Mailbox reconnected (sandbox simulation)");
  };

  const disconnectSource = async () => {
    const r = await call("/source/disconnect", { client }, "disconnect");
    if (r) {
      toast.success("Email source disconnected — access revoked");
      setConfirmDisconnect(false);
    }
  };

  const runTests = async () => {
    const r = await call("/tests", { client, scenario: testScenario }, "tests");
    if (r) {
      setTestRows(r.rows as EmailTestRow[]);
      setTestSummary(r.summary as string);
      toast.success("Configuration tests finished (test mode — nothing was imported)");
    }
  };

  /* ---------------- derived ---------------- */

  const feedMessages = data?.messages || [];
  const heldMessages = feedMessages.filter((m) => m.status === "needs_mapping" || m.status === "review");
  const pendingCount = feedMessages.filter((m) => m.status === "pending").length;
  const recentImports = history.filter((h) => h.status === "processed" || h.status === "partial").slice(0, 3);
  const needsAttention =
    (!!src && src.schedule.last_failure) ||
    (!!src && !!src.oauth_expires_at && new Date(src.oauth_expires_at).getTime() < Date.now()) ||
    data?.schedule_view?.health === "failing";
  // v113 — the domains draft parsed the way the backend parses it (comma /
  // semicolon / newline separated) — drives the live chips preview.
  const draftDomainList = domainChipsOf(domainsDraft.split(/[;,\n]+/));

  /* ---------------- render helpers ---------------- */

  const SuggestionTable = ({ headers, rows, draft, setDraft, suggestion }: { headers: string[]; rows: string[][]; draft: Record<string, string>; setDraft: (d: Record<string, string>) => void; suggestion: { mapping: Record<number, string>; confidence?: Record<number, string>; note?: string } | null }) => (
    <div className="overflow-hidden rounded-lg border border-slate-200">
      <table className="w-full text-[11px]">
        <thead className="bg-slate-50 text-left text-slate-500">
          <tr>
            <th className="px-2 py-1.5 font-semibold">Column</th>
            <th className="px-2 py-1.5 font-semibold">Maps to job variable</th>
          </tr>
        </thead>
        <tbody>
          {headers.map((h, i) => (
            <tr key={i} className="border-t border-slate-100">
              <td className="px-2 py-1.5 font-medium text-slate-700">{h}</td>
              <td className="px-2 py-1.5">
                <Select value={draft[h] || "ignore"} onValueChange={(v) => setDraft({ ...draft, [h]: v })}>
                  <SelectTrigger className="h-7 w-full text-[11px]"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-72">
                    <SelectItem value="ignore">— Ignore —</SelectItem>
                    {EXCEL_FIELD_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > 0 && (
        <div className="border-t border-slate-100 bg-slate-50/60 px-2 py-1.5 text-[10px] text-slate-500">
          {rows.length} data row{rows.length === 1 ? "" : "s"} detected — approve once and every later email of this format imports itself.
        </div>
      )}
    </div>
  );

  const RecordsTable = ({ headers, rows }: { headers: string[]; rows: string[][] }) => (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full text-[11px]">
        <thead className="bg-slate-50 text-left text-slate-500">
          <tr>{headers.map((h, i) => <th key={i} className="whitespace-nowrap px-2 py-1.5 font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.slice(0, 5).map((r, i) => (
            <tr key={i} className="border-t border-slate-100">
              {headers.map((_, j) => <td key={j} className="whitespace-nowrap px-2 py-1.5 text-slate-700">{r[j] || "—"}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const TestResultRow = ({ r }: { r: EmailTestRow }) => (
    <div className="flex items-start gap-2.5 border-b border-slate-100 px-3 py-2 last:border-0">
      <span className="mt-0.5">
        {r.result === "pass" ? <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          : r.result === "fail" ? <XCircle className="h-4 w-4 text-red-500" />
          : r.result === "warning" ? <AlertTriangle className="h-4 w-4 text-amber-500" />
          : <span className="block h-4 w-4 rounded-full border border-slate-300 text-center text-[9px] leading-4 text-slate-400">N/A</span>}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-semibold text-slate-700">{r.id}. {r.name}</p>
        <p className="text-[11px] leading-snug text-slate-500">{r.detail}</p>
      </div>
    </div>
  );

  /** v113 — a Job Feed item reads like an EVENT LOG line: what happened (an
   *  email arrived), who sent it, when, what was attached — each on its own
   *  line — then the chip on the right says what ARYM did with the file. */
  const JobFeedRow = ({ m }: { m: EmailMessageView }) => {
    const att = m.attachments[0];
    const nAtt = m.attachments.length;
    return (
      <button
        className="flex w-full items-center gap-2.5 border-b border-slate-100 px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-slate-50"
        onClick={() => setOpenMessage(m)}
      >
        {att && (att.kind === "xlsx" || att.kind === "xls" || att.kind === "csv")
          ? <FileSpreadsheet className={cn("h-4 w-4 shrink-0", m.status === "processed" ? "text-emerald-600" : m.status === "failed" ? "text-red-500" : "text-violet-500")} />
          : <Mail className={cn("h-4 w-4 shrink-0", m.status === "processed" ? "text-emerald-600" : m.status === "failed" || m.status === "quarantined" ? "text-red-500" : "text-slate-400")} />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-semibold text-slate-700">{m.subject}</span>
          <span className="block truncate text-[10px] text-slate-500">
            Email received from <span className="font-semibold text-slate-600">{m.from}</span> · {fmt(m.received_at)}
            {m.transport === "forwarded" ? " · forwarded to the ARYM address" : ""}
          </span>
          <span className="block truncate text-[10px] text-slate-400">
            {nAtt === 0
              ? "No attachment in this email"
              : att
                ? `Attachment: ${att.name} (${ATTACHMENT_TYPE[att.kind] || att.mime})${nAtt > 1 ? ` + ${nAtt - 1} more file${nAtt > 2 ? "s" : ""}` : ""}`
                : `Attachments: ${m.attachments.map((a) => a.name).join(", ")}`}
          </span>
        </span>
        <span className={cn("shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide", STATUS_CHIP[m.status] || STATUS_CHIP.pending)}>
          {FEED_STATUS_LABEL[m.status] || m.status.replace("_", " ")}
        </span>
      </button>
    );
  };

  const MessageDetail = ({ m }: { m: EmailMessageView }) => (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 text-[12px]">
        <div><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">From</p><p className="text-slate-700">{m.from}</p></div>
        <div><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Client</p><p className="text-slate-700">{clientLabel || client}</p></div>
        <div><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Received</p><p className="text-slate-700">{fmt(m.received_at)}</p></div>
        <div><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Delivery</p><p className="capitalize text-slate-700">{m.transport === "forwarded" ? "forwarded to ARYM" : m.transport} · {m.declares_full_snapshot ? "declares FULL snapshot" : "incremental"}</p></div>
      </div>
      <div>
        <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Subject</p>
        <p className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[12px] font-medium text-slate-700">{m.subject}</p>
      </div>
      <div>
        <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Body</p>
        <pre className="max-h-28 overflow-y-auto whitespace-pre-wrap rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-sans text-[11px] text-slate-600">{m.body}</pre>
      </div>
      {!!m.attachments?.length && (
        <div>
          <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Files ({m.attachments.length}) — each is processed and reported separately</p>
          <div className="space-y-1.5">
            {m.attachments.map((a) => {
              const part = m.result?.parts.find((p) => p.name === a.name);
              return (
                <div key={a.name} className="rounded-md border border-slate-200 px-2.5 py-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[12px] font-semibold text-slate-700">{a.name}</p>
                    <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-500">{ATTACHMENT_TYPE[a.kind] || a.mime}</span>
                  </div>
                  {a.parse_error && <p className="mt-0.5 text-[10px] font-medium text-red-500">{a.parse_error}</p>}
                  {!a.parse_error && a.headers && (
                    <p className="mt-0.5 text-[10px] text-slate-400">{a.headers.length} columns × {a.rows?.length || 0} rows</p>
                  )}
                  {part && (
                    <p className="mt-0.5 text-[10px] font-medium text-emerald-700">
                      {part.added} new · {part.updated} updated · {part.unchanged} unchanged{part.rejected ? ` · ${part.rejected} rejected` : ""}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {m.attachments.some((a) => a.kind === "unsupported") && (
        <p className="rounded-md bg-red-50 px-2.5 py-1.5 text-[11px] font-medium text-red-600">
          Unsupported attachment — job files must be .xlsx, .xls or .csv. Nothing was imported from it and existing jobs were not touched.
        </p>
      )}
      {m.result && (
        <div className={cn("rounded-md border px-2.5 py-2 text-[11px]",
          m.status === "processed" ? "border-emerald-200 bg-emerald-50 text-emerald-700"
            : m.status === "needs_mapping" || m.status === "review" ? "border-violet-200 bg-violet-50 text-violet-700"
            : m.status === "quarantined" ? "border-amber-200 bg-amber-50 text-amber-700"
            : m.status === "duplicate" ? "border-slate-200 bg-slate-50 text-slate-500"
            : "border-red-200 bg-red-50 text-red-600")}>
          <p className="font-bold uppercase tracking-wide text-[9px]">Processing result</p>
          <p className="mt-0.5">{m.result.status_text}</p>
        </div>
      )}
      {m.status === "quarantined" && (
        <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={busy !== null} onClick={() => approveSender(m)}>
          <ShieldCheck className="mr-1.5 h-3.5 w-3.5" /> Approve sender &amp; release
        </Button>
      )}
      {(m.status === "pending" || m.status === "failed") && (
        <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => processMessage(m)}>
          {busy === `process-${m.id}` ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
          Process now
        </Button>
      )}
    </div>
  );

  /** The mapping-approval card — shown in the Job Feed when a NEW or CHANGED
   *  format needs one approval (the only time mapping is ever visible). */
  const MappingReviewCard = ({ m }: { m: EmailMessageView }) => {
    const part = m.attachments?.find((a) => a.headers && a.rows);
    const headers = part?.headers || [];
    const rows = part?.rows || [];
    const [draft, setDraft] = useState<Record<string, string>>({});
    const sug = useMemo(() => (headers.length ? suggestJobFieldMapping(headers, rows.slice(0, 25), "auto") : null), [headers, rows]);
    useEffect(() => {
      if (sug && headers.length) {
        const d: Record<string, string> = {};
        headers.forEach((h) => {
          const idx = headers.indexOf(h);
          d[h] = sug.mapping[idx] || "ignore";
        });
        setDraft(d);
      }
       
    }, [sug, headers]);
    const ready = Object.values(draft).filter((v) => v && v !== "ignore").length > 0;
    return (
      <div className="space-y-2">
        <p className="text-[12px] font-semibold text-violet-700">
          {m.status === "review" ? "Format changed — approve the new mapping version" : "File Found — Approval Needed"}
        </p>
        <p className="text-[11px] text-slate-500">{m.subject} · from {m.from}</p>
        {part?.headers && <RecordsTable headers={part.headers} rows={part.rows || []} />}
        {headers.length > 0 ? (
          <SuggestionTable headers={headers} rows={rows} draft={draft} setDraft={setDraft} suggestion={sug} />
        ) : (
          <p className="text-[11px] text-slate-500">No mappable grid on this email.</p>
        )}
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={!ready || busy !== null}
            className="bg-violet-600 text-white hover:bg-violet-700"
            onClick={async () => {
              const mapping = Object.fromEntries(Object.entries(draft).filter(([, f]) => f && f !== "ignore"));
              const r = await call("/messages/approve-mapping", { message_id: m.id, mapping }, `approve-${m.id}`);
              if (r) {
                toast.success(`Mapping v${r.version} approved — ${r.processed ? "the file imported into jobs" : "the email is queued for the next sync"}`);
                setOpenMessage(null);
                onSaved?.();
              }
            }}
          >
            {busy === `approve-${m.id}` ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <BadgeCheck className="mr-1.5 h-3.5 w-3.5" />}
            Approve &amp; import{rows.length ? ` (${rows.length} rows)` : ""}
          </Button>
        </div>
      </div>
    );
  };

  /* ---------------- render ---------------- */

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] flex-col overflow-hidden sm:max-w-3xl [&>*]:min-w-0">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 border border-emerald-200">
              <Mail className="h-4 w-4 text-emerald-700" />
            </span>
            Email — {clientLabel || client}
          </DialogTitle>
          <DialogDescription>
            Job emails are read automatically and land in this client&apos;s Job Feed.
            <span className="ml-1 rounded bg-amber-50 px-1 py-0.5 text-[10px] font-bold text-amber-700">SANDBOX SIMULATION — no real mailbox is contacted</span>
          </DialogDescription>
        </DialogHeader>

        {loading && !data ? (
          <div className="flex items-center justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>
        ) : !setupDone ? (
          /* ================= SETUP — the simple flow ================= */
          <ScrollArea className="-mx-2 flex-1 px-2">
            <div className="space-y-4 pb-2">
              {/* ---- v112 STEP 1: the TWO ways job emails reach ARYM ---- */}
              {(!wsrc || wsrc.status !== "connected") && (
                <div className="space-y-3 rounded-lg border border-slate-200 p-4">
                  <p className="text-[13px] font-semibold text-slate-800">How should {clientLabel || client}&apos;s job emails reach ARYM?</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {/* OPTION 1 — CONNECT MAIL (secure OAuth, one click) */}
                    <div className="flex flex-col space-y-2.5 rounded-lg border border-emerald-200 bg-white p-3">
                      <div className="flex items-center gap-2">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50">
                          <Mail className="h-4 w-4 text-emerald-700" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[12px] font-bold text-slate-800">Connect mail</p>
                          <p className="text-[10px] text-slate-400">Gmail or Microsoft — one secure sign-in</p>
                        </div>
                      </div>
                      <button
                        className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 text-left transition-colors hover:border-emerald-300 hover:bg-emerald-50/40 disabled:opacity-60"
                        disabled={busy !== null}
                        onClick={() => connectProvider("gmail")}
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white font-bold text-[13px] text-slate-700">G</span>
                        <span className="min-w-0">
                          <span className="block text-[12px] font-bold text-slate-800">Continue with Google</span>
                          <span className="block text-[10px] text-slate-400">Gmail / Google Workspace</span>
                        </span>
                        {busy === "connect-gmail" && <Loader2 className="ml-auto h-4 w-4 shrink-0 animate-spin text-emerald-600" />}
                      </button>
                      <button
                        className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 text-left transition-colors hover:border-sky-300 hover:bg-sky-50/40 disabled:opacity-60"
                        disabled={busy !== null}
                        onClick={() => connectProvider("m365")}
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white font-bold text-[13px] text-sky-700">M</span>
                        <span className="min-w-0">
                          <span className="block text-[12px] font-bold text-slate-800">Continue with Microsoft</span>
                          <span className="block text-[10px] text-slate-400">Outlook / Microsoft 365</span>
                        </span>
                        {busy === "connect-m365" && <Loader2 className="ml-auto h-4 w-4 shrink-0 animate-spin text-sky-600" />}
                      </button>
                    </div>
                    {/* OPTION 2 — FORWARD EMAILS (same pipeline, no extra card) */}
                    <div className="flex flex-col space-y-2.5 rounded-lg border border-sky-200 bg-white p-3">
                      <div className="flex items-center gap-2">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-sky-200 bg-sky-50">
                          <Send className="h-4 w-4 text-sky-700" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[12px] font-bold text-slate-800">Forward emails</p>
                          <p className="text-[10px] text-slate-400">Use an ARYM receiving address</p>
                        </div>
                      </div>
                      {!wsrc?.forwarding_address ? (
                        <>
                          <p className="text-[11px] text-slate-500">
                            Forward the client&apos;s job emails to a unique ARYM address — they land in the same Job Feed.
                          </p>
                          <Button size="sm" variant="outline" className="mt-auto w-full" disabled={busy !== null} onClick={startForwarding}>
                            {busy === "forwarding-init" || busy === "forwarding-start" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1.5 h-3.5 w-3.5" />}
                            Get the ARYM address
                          </Button>
                        </>
                      ) : (
                        <>
                          <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2">
                            <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-slate-800">{wsrc?.forwarding_address}</code>
                            <Button size="sm" variant="outline" className="h-7"
                              onClick={() => { navigator.clipboard?.writeText(wsrc?.forwarding_address || ""); toast.success("Address copied"); }}>
                              <Copy className="mr-1 h-3 w-3" /> Copy
                            </Button>
                          </div>
                          <ol className="list-decimal space-y-0.5 pl-4 text-[11px] text-slate-500">
                            {(data?.forwarding_instructions || []).slice(0, 2).map((s, i) => <li key={i}>{s}</li>)}
                          </ol>
                          <p className="rounded-md bg-sky-50 px-2.5 py-1.5 text-[10px] leading-snug text-sky-800">
                            <b>Why the code?</b> ARYM emails a one-time 6-character code to that address — paste it once to prove forwarding works. Until then, nothing is processed.
                          </p>
                          {!wsrc?.forwarding_verified ? (
                            <div className="flex items-end gap-2">
                              <div className="space-y-1">
                                <Label className="text-[11px]">Verification code</Label>
                                <Input value={verifyCode} onChange={(e) => setVerifyCode(e.target.value)} placeholder="6-character code" className="h-8 w-40 font-mono text-xs" />
                              </div>
                              <Button size="sm" disabled={busy !== null || !verifyCode.trim()} onClick={verifyForwarding} className="bg-emerald-600 text-white hover:bg-emerald-700">
                                {busy === "forwarding-verify" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <BadgeCheck className="mr-1.5 h-3.5 w-3.5" />}
                                Verify
                              </Button>
                            </div>
                          ) : (
                            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700"><ShieldCheck className="h-3.5 w-3.5" /> Forwarding verified — the address is live.</p>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* ---- connected confirmation ---- */}
              {wsrc?.status === "connected" && !setupDone && (
                <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
                  <p className="flex items-center gap-2 text-[13px] font-semibold text-emerald-800">
                    <BadgeCheck className="h-5 w-5" /> Connected
                    {wsrc.oauth_connected && <span className="font-normal text-emerald-700">— {wsrc.oauth_account} ({wsrc.provider_label})</span>}
                    {wsrc.method === "forwarding" && <span className="font-normal text-emerald-700">— {wsrc.forwarding_address}</span>}
                  </p>
                  <p className="text-[12px] text-emerald-700">One last question, then the automation is on.</p>
                </div>
              )}



              {/* ---- STEP 2: sender domains (the ONE question — v113: as MANY
                      domains as the client needs, comma separated, live chips) ---- */}
              {wsrc?.status === "connected" && (
                <div className="space-y-3 rounded-lg border border-slate-200 p-4">
                  <p className="text-[13px] font-semibold text-slate-800">Which email domain(s) do the job orders come from?</p>
                  <p className="text-[12px] text-slate-500">
                    Add <b className="text-slate-700">as many as you need</b>, separated by commas — e.g. <span className="font-mono text-[11px]">@lotusone.com</span>, <span className="font-mono text-[11px]">@aya.com</span>. Only emails from these domains are processed.
                  </p>
                  <Input
                    value={domainsDraft}
                    onChange={(e) => setDomainsDraft(e.target.value)}
                    placeholder="@company.com, @client-vms.com, @third-domain.com"
                    className="h-9 font-mono text-xs"
                  />
                  {draftDomainList.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {draftDomainList.map((d) => (
                        <span key={d} className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">{d}</span>
                      ))}
                      <span className="text-[10px] font-semibold text-slate-500">
                        {draftDomainList.length === 1 ? "1 domain will be approved" : `${draftDomainList.length} domains will be approved`}
                      </span>
                    </div>
                  )}
                  <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={busy !== null} onClick={() => saveDomains(true)}>
                    {busy === "save-domains" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1.5 h-3.5 w-3.5" />}
                    Save &amp; turn on automatic monitoring
                  </Button>
                </div>
              )}
            </div>
          </ScrollArea>
        ) : (
          /* ================= CONSOLE — day-2 ================= */
          <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col gap-3">
            <TabsList className="shrink-0 flex-wrap">
              <TabsTrigger value="overview" className="text-xs">Overview</TabsTrigger>
              <TabsTrigger value="feed" className="text-xs">
                Job Feed{(pendingCount || heldMessages.length) ? ` (${pendingCount + heldMessages.length})` : ""}
              </TabsTrigger>
              {asSuper && <TabsTrigger value="tests" className="text-xs">Tests</TabsTrigger>}
              {asSuper && <TabsTrigger value="technical" className="text-xs">Technical</TabsTrigger>}
            </TabsList>

            <ScrollArea className="-mx-2 min-h-0 flex-1 px-2">
              {/* -------- OVERVIEW (P7 — the admin's day-2 view) -------- */}
              <TabsContent value="overview" className="mt-0 space-y-3 pb-2">
                {src && (
                  <>
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-3">
                      <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                        connected && src.enabled ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : connected ? "border-amber-200 bg-amber-50 text-amber-700"
                          : "border-amber-200 bg-amber-50 text-amber-700")}>
                        {connected ? (src.enabled ? "Email Connected" : "Paused") : "Needs connection"}
                      </span>
                      <span className="text-[12px] font-semibold text-slate-700">
                        {src.method === "mailbox"
                          ? `${src.provider_label} — ${src.oauth_account || "not connected"}`
                          : `ARYM forwarding — ${src.forwarding_address || "not generated"}`}
                      </span>
                      {src.method === "forwarding" && (src.forwarding_verified
                        ? <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700"><ShieldCheck className="h-3.5 w-3.5" /> verified</span>
                        : <span className="flex items-center gap-1 text-[11px] font-semibold text-amber-600"><ShieldAlert className="h-3.5 w-3.5" /> not verified</span>)}
                      <span className={cn("ml-auto rounded-full border px-2 py-0.5 text-[10px] font-bold", HEALTH_CHIP[src.enabled ? (data?.schedule_view?.health || "delayed") : "disconnected"].cls)}>
                        {src.enabled ? HEALTH_CHIP[data?.schedule_view?.health || "delayed"].label : "Paused"}
                      </span>
                    </div>

                    {needsAttention && (
                      <p className="rounded-md bg-red-50 px-2.5 py-1.5 text-[11px] font-medium text-red-600">
                        <AlertTriangle className="mr-1 inline h-3 w-3" />
                        {src.oauth_expires_at && new Date(src.oauth_expires_at).getTime() < Date.now()
                          ? "The mailbox authorization has expired — reconnect to keep processing emails."
                          : src.schedule.last_failure
                            ? `${src.schedule.last_failure} (${ago(src.schedule.last_failure_at)})`
                            : "The connection needs attention."}
                      </p>
                    )}

                    {/* the key facts the admin tracks — no technical internals */}
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {[
                        ["Automatic processing", src.enabled ? "ON" : "PAUSED"],
                        ["Last email received", ago(src.schedule.last_email_received_at)],
                        ["Last successful processing", ago(src.schedule.last_successful_sync_at)],
                        ["Pending approvals", heldMessages.length ? `${heldMessages.length} need approval` : "None"],
                        ["Received but not yet processed", pendingCount ? `${pendingCount} waiting` : "None"],
                        ["Reconnect check", src.oauth_expires_at ? (new Date(src.oauth_expires_at).getTime() < Date.now() ? "Expired — Reconnect needed" : `Valid until ${fmt(src.oauth_expires_at)}`) : "—"],
                      ].map(([k, v]) => (
                        <div key={k} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
                          <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{k}</p>
                          <p className="mt-0.5 text-[12px] font-semibold text-slate-700">{v}</p>
                        </div>
                      ))}
                    </div>

                    {/* approved sender domains (P7) */}
                    <div className="rounded-lg border border-slate-200 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[12px] font-bold text-slate-700">Approved sender domains</p>
                        {!editingDomains && (
                          <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => { setDomainsDraft(domainChipsOf(src.sender_allowlist).join(", ")); setEditingDomains(true); }}>
                            <Settings2 className="mr-1 h-3 w-3" /> Change
                          </Button>
                        )}
                      </div>
                      {editingDomains ? (
                        <div className="mt-2 space-y-2">
                          <Input value={domainsDraft} onChange={(e) => setDomainsDraft(e.target.value)} placeholder="@company.com, @client-vms.com" className="h-8 font-mono text-xs" />
                          {draftDomainList.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {draftDomainList.map((d) => (
                                <span key={d} className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">{d}</span>
                              ))}
                              <span className="text-[10px] font-semibold text-slate-500">
                                {draftDomainList.length === 1 ? "1 domain will be approved" : `${draftDomainList.length} domains will be approved`}
                              </span>
                            </div>
                          )}
                          <div className="flex gap-2">
                            <Button size="sm" className="h-7 bg-emerald-600 text-white hover:bg-emerald-700" disabled={busy !== null} onClick={() => saveDomains(false)}>Save domains</Button>
                            <Button size="sm" variant="ghost" className="h-7" onClick={() => setEditingDomains(false)}>Cancel</Button>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {domainChipsOf(src.sender_allowlist).map((d) => (
                            <span key={d} className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600">{d}</span>
                          ))}
                          {!src.sender_allowlist.length && <span className="text-[11px] text-slate-400">None — add at least one domain so emails are processed.</span>}
                        </div>
                      )}
                      <p className="mt-1.5 text-[10px] text-slate-400">Only these domains are processed — anything else is held for review.</p>
                    </div>

                    {/* recent imported / updated jobs (P7) */}
                    <div className="rounded-lg border border-slate-200 p-3">
                      <p className="mb-1.5 text-[12px] font-bold text-slate-700">Recently imported &amp; updated jobs</p>
                      {recentImports.length ? (
                        <div className="space-y-1">
                          {recentImports.map((h) => (
                            <div key={h.id} className="flex flex-wrap items-center gap-2 rounded-md bg-slate-50/60 px-2 py-1.5 text-[11px]">
                              <span className="min-w-0 flex-1 truncate font-semibold text-slate-700" title={h.subject}>{h.subject}</span>
                              <span className="font-semibold text-emerald-700">{h.added} new</span>
                              <span className="font-semibold text-sky-700">{h.updated} updated</span>
                              {h.rejected ? <span className="text-red-500">{h.rejected} rejected</span> : null}
                              <span className="text-slate-400">{ago(h.at)}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-400">Nothing imported yet — the Job Feed fills as emails arrive.</p>
                      )}
                    </div>

                    {/* simple actions (P7) */}
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={busy !== null} onClick={syncNow}>
                        {busy === "sync" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
                        Sync now
                      </Button>
                      <Button size="sm" variant="outline" disabled={busy !== null} onClick={pauseResume}>
                        {busy === "pause" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          : src.enabled ? <><Pause className="mr-1.5 h-3.5 w-3.5" /> Pause</> : <><Play className="mr-1.5 h-3.5 w-3.5" /> Resume</>}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setTab("feed")}>
                        <Inbox className="mr-1.5 h-3.5 w-3.5" /> Open Job Feed
                      </Button>
                      {src.method === "mailbox" && src.oauth_connected && (
                        <Button size="sm" variant="outline" disabled={busy !== null} onClick={reconnectMailbox}>
                          {busy === "reconnect" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Link2 className="mr-1.5 h-3.5 w-3.5" />}
                          Reconnect
                        </Button>
                      )}
                      {!confirmDisconnect ? (
                        <Button size="sm" variant="ghost" className="ml-auto text-slate-400 hover:text-red-600" onClick={() => setConfirmDisconnect(true)}>
                          <Unplug className="mr-1.5 h-3.5 w-3.5" /> Disconnect
                        </Button>
                      ) : (
                        <span className="ml-auto flex items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-red-600">Revoke access?</span>
                          <Button size="sm" variant="destructive" className="h-7" disabled={busy !== null} onClick={disconnectSource}>Yes, disconnect</Button>
                          <Button size="sm" variant="ghost" className="h-7" onClick={() => setConfirmDisconnect(false)}>Cancel</Button>
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-400">
                      New emails are picked up the moment they arrive — polling every {src.poll_minutes} min is the fallback. (Sandbox simulation.)
                    </p>
                  </>
                )}
              </TabsContent>

              {/* -------- JOB FEED (P3/P4/P6) -------- */}
              <TabsContent value="feed" className="mt-0 space-y-2 pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold text-slate-500">
                    {feedMessages.length ? `Latest ${Math.min(3, feedMessages.length)} of ${feedMessages.length} email${feedMessages.length === 1 ? "" : "s"}` : "No emails yet"}
                  </p>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {asSuper && (
                      <Select value={simScenario} onValueChange={setSimScenario}>
                        <SelectTrigger className="h-7 w-48 text-[11px]"><SelectValue /></SelectTrigger>
                        <SelectContent className="max-h-72">
                          {(data?.fixture_kinds || []).map((f) => <SelectItem key={f.id} value={f.id}>{f.label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    )}
                    <Button size="sm" variant="outline" className="h-7 text-[11px]" disabled={busy !== null} onClick={simulateIncoming}>
                      {busy === "simulate" ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Inbox className="mr-1 h-3 w-3" />}
                      Receive test email (sandbox)
                    </Button>
                  </div>
                </div>
                {heldMessages.length > 0 && (
                  <div className="rounded-lg border border-violet-200 bg-violet-50/70 p-3">
                    <MappingReviewCard m={heldMessages[0]} />
                  </div>
                )}
                {feedMessages.length === 0 ? (
                  <p className="rounded-md border border-dashed border-slate-200 px-3 py-6 text-center text-[12px] text-slate-400">
                    No emails yet — use “Receive test email” (sandbox).
                  </p>
                ) : (
                  <div className="overflow-hidden rounded-lg border border-slate-200">
                    {feedMessages.slice(0, 3).map((m) => <JobFeedRow key={m.id} m={m} />)}
                  </div>
                )}
              </TabsContent>

              {/* -------- TESTS (Super Admin only, P8) -------- */}
              {asSuper && (
                <TabsContent value="tests" className="mt-0 space-y-2 pb-2">
                  <p className="rounded-md bg-sky-50 px-2.5 py-1.5 text-[11px] text-sky-700">
                    Super Admin diagnostics — preview only: nothing is imported, nothing is connected.
                  </p>
                  <div className="flex items-center gap-2">
                    <Select value={testScenario} onValueChange={setTestScenario}>
                      <SelectTrigger className="h-8 w-64 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(data?.fixture_kinds || []).map((f) => <SelectItem key={f.id} value={f.id}>{f.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={runTests}>
                      {busy === "tests" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="mr-1.5 h-3.5 w-3.5" />}
                      Run tests
                    </Button>
                  </div>
                  {testRows && (
                    <div className="overflow-hidden rounded-lg border border-slate-200">
                      {testRows.map((r) => <TestResultRow key={r.key} r={r} />)}
                      <p className="border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-500">{testSummary}</p>
                    </div>
                  )}
                </TabsContent>
              )}

              {/* -------- TECHNICAL (Super Admin only, P8) -------- */}
              {asSuper && src && (
                <TabsContent value="technical" className="mt-0 space-y-3 pb-2">
                  {/* schedule / reconciliation inspection */}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {[
                      ["Polling interval", `every ${src.poll_minutes} min`],
                      ["Push notifications", data?.schedule_view?.push_active ? "Active (sandbox)" : src.push_state === "unavailable" ? "Unavailable — polling fallback" : "Off — polling fallback"],
                      ["Last poll", ago(src.schedule.last_poll_at)],
                      ["Next scheduled poll", fmt(src.schedule.next_poll_at)],
                      ["Last reconciliation", ago(src.schedule.last_reconciliation_at)],
                      ["Consecutive failures", String(src.schedule.consecutive_failures || 0)],
                    ].map(([k, v]) => (
                      <div key={k} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
                        <p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{k}</p>
                        <p className="mt-0.5 text-[12px] font-semibold text-slate-700">{v}</p>
                      </div>
                    ))}
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-lg border border-slate-200 p-3">
                      <p className="text-[12px] font-bold text-slate-700">Polling fallback</p>
                      <p className="mb-2 mt-0.5 text-[10px] text-slate-400">ARYM always polls as the fallback (push is best-effort).</p>
                      <Select value={String(src.poll_minutes)} onValueChange={(v) => call("/source/schedule", { client, poll_minutes: Number(v) }, "settings")}>
                        <SelectTrigger className="h-8 w-32 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {(data?.poll_options || [5, 10, 15]).map((m) => <SelectItem key={m} value={String(m)}>every {m} min</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <p className="text-[12px] font-bold text-slate-700">Push notifications</p>
                      <p className="mb-2 mt-0.5 text-[10px] text-slate-400">Provider webhooks process emails instantly when available.</p>
                      <Switch checked={src.push_enabled} onCheckedChange={(v) => call("/source/schedule", { client, push_enabled: v }, "settings")} />
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <p className="text-[12px] font-bold text-slate-700">Quarantine unrecognized senders</p>
                      <p className="mb-2 mt-0.5 text-[10px] text-slate-400">Emails from non-approved senders are held, never imported.</p>
                      <Switch checked={src.quarantine_unknown} onCheckedChange={(v) => call("/source/schedule", { client, quarantine_unknown: v }, "settings")} />
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <p className="text-[12px] font-bold text-slate-700">Allow full-snapshot closure</p>
                      <p className="mb-2 mt-0.5 text-[10px] text-slate-400">Jobs missing from an email explicitly marked [FULL SNAPSHOT] may be closed. Incremental emails never close anything.</p>
                      <Switch checked={src.allow_snapshot_close} onCheckedChange={(v) => call("/source/schedule", { client, allow_snapshot_close: v }, "settings")} />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-3">
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={retryFailed}>
                      {busy === "retry-failed" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
                      Retry failed processing
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={async () => { const r = await call("/source/push-state", { client, available: false }, "push"); if (r) toast.success("Push marked unavailable — polling fallback takes over (sandbox)"); }}>
                      Simulate push unavailable
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={async () => { const r = await call("/source/expire-token", { client }, "expire"); if (r) toast.success("Token expired (sandbox) — a reconnection alert was raised"); }}>
                      Simulate token expiry
                    </Button>
                  </div>

                  <div className="rounded-lg border border-red-200 bg-red-50/40 p-3">
                    <p className="text-[12px] font-bold text-red-700">Danger zone</p>
                    <p className="mb-2 mt-0.5 text-[10px] text-red-500/80">Revoking disconnects the mailbox and pauses every automatic import for this client.</p>
                    <Button size="sm" variant="destructive" disabled={busy !== null} onClick={disconnectSource}>
                      <Unplug className="mr-1.5 h-3.5 w-3.5" /> Disconnect &amp; revoke access
                    </Button>
                  </div>
                </TabsContent>
              )}
            </ScrollArea>
          </Tabs>
        )}

        {/* job feed item detail dialog */}
        <Dialog open={!!openMessage} onOpenChange={(v) => !v && setOpenMessage(null)}>
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl [&>*]:min-w-0">
            {openMessage && (
              <>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 text-base">
                    <span className={cn("rounded-full border px-1.5 py-0.5 text-[9px] font-bold uppercase", STATUS_CHIP[openMessage.status] || STATUS_CHIP.pending)}>
                      {FEED_STATUS_LABEL[openMessage.status] || openMessage.status.replace("_", " ")}
                    </span>
                    {openMessage.subject}
                  </DialogTitle>
                  <DialogDescription>{openMessage.from} · {fmt(openMessage.received_at)}</DialogDescription>
                </DialogHeader>
                {openMessage.status === "needs_mapping" || openMessage.status === "review" ? (
                  <MappingReviewCard m={openMessage} />
                ) : (
                  <MessageDetail m={openMessage} />
                )}
              </>
            )}
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}
