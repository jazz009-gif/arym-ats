"use client";

import { useEffect, useState, useCallback } from "react";
import { apiFetch, type Paginated, type Activity } from "@/lib/api-client";
import { useAppStore } from "@/lib/app-store";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  UserPlus,
  FileEdit,
  Mail,
  Send,
  CalendarClock,
  RefreshCw,
  StickyNote,
  Phone,
  PhoneIncoming,
  Briefcase,
  ArrowRight,
  AlertCircle,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";

const ACTIVITY_META: Record<string, { icon: React.ElementType; color: string; label: string }> = {
  candidate_added: { icon: UserPlus, color: "bg-emerald-50 text-emerald-600", label: "Candidate Created" },
  candidate_updated: { icon: FileEdit, color: "bg-blue-50 text-blue-600", label: "Updated" },
  note_added: { icon: StickyNote, color: "bg-yellow-50 text-yellow-600", label: "Note" },
  call_connected: { icon: PhoneIncoming, color: "bg-emerald-50 text-emerald-600", label: "Call · Responded" },
  call_no_response: { icon: Phone, color: "bg-slate-100 text-slate-600", label: "Call · No response" },
  email_sent: { icon: Mail, color: "bg-amber-50 text-amber-600", label: "Email Sent" },
  candidate_submitted: { icon: Send, color: "bg-violet-50 text-violet-600", label: "Submitted" },
  stage_changed: { icon: RefreshCw, color: "bg-cyan-50 text-cyan-600", label: "Stage Changed" },
  interview_scheduled: { icon: CalendarClock, color: "bg-pink-50 text-pink-600", label: "Interview" },
  status_changed: { icon: RefreshCw, color: "bg-slate-50 text-slate-600", label: "Status" },
  job_created: { icon: Briefcase, color: "bg-emerald-50 text-emerald-600", label: "Job Created" },
  job_updated: { icon: FileEdit, color: "bg-blue-50 text-blue-600", label: "Job Updated" },
};

export function Activities() {
  const { navigate } = useAppStore();
  const [data, setData] = useState<Paginated<Activity> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("page_size", "30");
      const result = await apiFetch<Paginated<Activity>>(`/api/v1/activities?${params}`);
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load activities");
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">Activities</h2>
        <p className="text-sm text-muted-foreground">
          Candidate lifecycle — created, notes, calls, emails and submissions
        </p>
      </div>

      <Card className="border-slate-200/80 shadow-sm">
        {error ? (
          <div className="p-8 text-center text-sm text-red-600 flex items-center justify-center gap-2">
            <AlertCircle className="h-4 w-4" /> {error}
          </div>
        ) : loading ? (
          <div className="space-y-3 p-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : !data || data.items.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <RefreshCw className="h-6 w-6 text-slate-400" />
            </div>
            <h3 className="mt-3 text-sm font-medium text-slate-900">No activities yet</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Activities will appear here as you use the ATS
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.items.map((a) => {
              const config = ACTIVITY_META[a.type] || { icon: RefreshCw, color: "bg-slate-50 text-slate-600", label: "Activity" };
              const Icon = config.icon;
              // Submission activities navigate to the pipeline; others to the related record
              const isSubmission = !!a.submission_id;
              return (
                <div
                  key={a.id}
                  className="flex items-start gap-3 p-4 hover:bg-slate-50 cursor-pointer group"
                  onClick={() => {
                    if (isSubmission) navigate("submitted");
                    else if (a.candidate_id) navigate("candidate-detail", { id: a.candidate_id });
                    // v98 — job activities open the Jobs list (the standalone
                    // job-detail page was removed for every role)
                    else if (a.job_id) navigate("jobs");
                  }}
                >
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${config.color}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-slate-900 group-hover:underline">{a.title}</p>
                      {isSubmission && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-auto bg-violet-50 text-violet-700 border-violet-200">
                          Submission
                        </Badge>
                      )}
                    </div>
                    {a.description && (
                      <p className="text-[13px] text-slate-600 mt-0.5">{a.description}</p>
                    )}
                    <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                      {a.user_name && (
                        <Badge variant="outline" className="text-xs font-normal">
                          {a.user_name}
                        </Badge>
                      )}
                      <span>{formatDistanceToNow(new Date(a.created_at), { addSuffix: true })}</span>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-slate-300 group-hover:text-slate-500 shrink-0 mt-2 transition-colors" />
                </div>
              );
            })}
          </div>
        )}

        {data && data.items.length > 0 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3">
            <p className="text-xs text-muted-foreground">
              Page {page} • Showing {data.items.length} of {data.total}
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={data.items.length < data.page_size}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
