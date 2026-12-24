"use client";

// Bench v2 — the poster's inbox. Bench questions and weekly-gross negotiations
// on the jobs I posted land here: the ADMIN/MANAGER DASHBOARD card (this file)
// and the notification bell (real /api/v1/notifications feed in compat_v1).
// The freelancer asks from the Jobs page; the poster answers or accepts /
// declines; the decision lands on the freelancer's bell.

import { useCallback, useEffect, useState } from "react";
import { apiFetch, ApiError } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  BadgeCheck,
  Briefcase,
  Check,
  ChevronDown,
  HelpCircle,
  Inbox,
  Loader2,
  MessagesSquare,
  X,
} from "lucide-react";

interface InboxItem {
  id: string;
  kind: "question" | "negotiation";
  status: string; // open | answered | accepted | declined
  job_id: string | null;
  job_title: string | null;
  freelancer_name: string | null;
  question: string | null;
  current_weekly: string | null;
  proposed_weekly_gross: string | null;
  note: string | null;
  response: string | null;
  created_at: string | null;
}

function errText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return e instanceof Error ? e.message : "Something went wrong";
}

/** The dashboard card. Rendered on the admin overview and the manager
 *  dashboard — each poster sees only the items on THEIR posted jobs. */
export function BenchInboxCard() {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [replyTo, setReplyTo] = useState<InboxItem | null>(null);
  const [responseText, setResponseText] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiFetch<{ items: InboxItem[]; total: number }>("/api/v1/network/inbox");
      setItems(d.items);
      setError(null);
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const respond = async (item: InboxItem, action: "answered" | "accepted" | "declined") => {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/network/inbox/${item.id}/respond`, {
        method: "POST",
        body: JSON.stringify({ action, response: responseText.trim() || null }),
      });
      setReplyTo(null);
      setResponseText("");
      await load();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const open = items.filter((i) => i.status === "open");
  const done = items.filter((i) => i.status !== "open");

  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <MessagesSquare className="h-4 w-4 text-emerald-600" />
          Bench inbox
          {open.length > 0 && (
            <span className="rounded-full bg-red-500 px-2 py-0.5 text-[11px] font-bold text-white">{open.length}</span>
          )}
        </h3>
        <p className="text-xs text-muted-foreground">Questions &amp; weekly-gross negotiations on jobs you posted</p>
      </div>

      <div className="space-y-2 p-3">
        {loading ? (
          <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : error ? (
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{error}</div>
        ) : items.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg border border-dashed border-slate-300 p-4 text-sm text-muted-foreground">
            <Inbox className="h-4 w-4 text-slate-300" /> Nothing yet — freelancer questions and negotiations will land here.
          </div>
        ) : (
          <>
            {open.map((item) => (
              <div key={item.id} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                      {item.kind === "question" ? (
                        <HelpCircle className="h-4 w-4 shrink-0 text-amber-600" />
                      ) : (
                        <Briefcase className="h-4 w-4 shrink-0 text-indigo-600" />
                      )}
                      {item.freelancer_name || "Freelancer"}
                      <span className="text-xs font-normal text-muted-foreground">
                        · {item.kind === "question" ? "question" : "wants to negotiate weekly gross"} ·{" "}
                        {item.created_at ? new Date(item.created_at).toLocaleDateString() : ""}
                      </span>
                    </p>
                    <p className="mt-1 text-sm text-slate-700">
                      {item.kind === "question" ? item.question : (
                        <>
                          <span className="line-through text-muted-foreground">{item.current_weekly || "—"}</span>
                          {" → "}
                          <span className="font-bold text-indigo-700">{item.proposed_weekly_gross}</span>
                          {item.note ? <span className="ml-1 text-xs text-muted-foreground">— {item.note}</span> : null}
                        </>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">on {item.job_title || "a shared job"}</p>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setReplyTo(replyTo?.id === item.id ? null : item);
                        setResponseText("");
                      }}
                    >
                      {replyTo?.id === item.id ? "Close" : item.kind === "question" ? "Answer" : "Respond"}
                    </Button>
                    {item.kind === "negotiation" && (
                      <>
                        <Button size="sm" disabled={busy} onClick={() => respond(item, "accepted")}>
                          {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1 h-3.5 w-3.5" />}
                          Accept
                        </Button>
                        <Button size="sm" variant="destructive" disabled={busy} onClick={() => respond(item, "declined")}>
                          <X className="mr-1 h-3.5 w-3.5" /> Decline
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                {/* answer box — questions (and optional note on negotiations) */}
                {replyTo?.id === item.id && (
                  <div className="mt-2 space-y-2 border-t border-slate-200 pt-2">
                    <Textarea
                      rows={2}
                      value={responseText}
                      onChange={(e) => setResponseText(e.target.value)}
                      placeholder={item.kind === "question" ? "Type your answer — it lands on the freelancer's notifications…" : "Optional note with the decision…"}
                    />
                    <div className="flex justify-end">
                      <Button size="sm" disabled={busy} onClick={() => respond(item, "answered")}>
                        {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
                        Send answer
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))}

            {done.length > 0 && (
              <div>
                <button
                  onClick={() => setShowDone((v) => !v)}
                  className="flex items-center gap-1 px-1 py-1 text-xs font-semibold text-slate-500 hover:text-slate-700"
                >
                  <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", showDone && "rotate-180")} />
                  {done.length} handled
                </button>
                {showDone && (
                  <div className="mt-1 space-y-1.5">
                    {done.map((item) => (
                      <div key={item.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-100 bg-white px-3 py-2 text-sm">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[11px] font-bold",
                            item.status === "accepted" ? "bg-emerald-100 text-emerald-700"
                              : item.status === "declined" ? "bg-red-100 text-red-700"
                              : "bg-blue-100 text-blue-700",
                          )}
                        >
                          {item.status}
                        </span>
                        <span className="text-slate-700">
                          {item.kind === "negotiation" ? `Negotiation ${item.proposed_weekly_gross || ""}` : "Question"}
                        </span>
                        <span className="text-xs text-muted-foreground">on {item.job_title}</span>
                        {item.response && <span className="text-xs text-muted-foreground">— {item.response}</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** The admin's landing page (preview build): welcome + the bench inbox —
 *  freelancer questions/negotiations show HERE per the owner's flow, plus the
 *  bell badge from the same feed. */
export function AdminOverview() {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900">
          <BadgeCheck className="h-6 w-6 text-emerald-600" />
          Welcome back!
        </h2>
        <p className="text-sm text-muted-foreground">Your console — bench questions and negotiations first</p>
      </div>
      <BenchInboxCard />
    </div>
  );
}
