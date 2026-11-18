"use client";

import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Phone,
  Mail,
  MessageSquare,
  FileText,
  Loader2,
  UserPlus,
  Reply,
  ChevronRight,
} from "lucide-react";
import { apiFetch, type ContactLog } from "@/lib/api-client";
import { format, formatDistanceToNow } from "date-fns";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useAppStore } from "@/lib/app-store";

interface NotesHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidateId: string | null;
  candidateName: string;
  onUpdated?: () => void;
}

const NOTES_PER_PAGE = 10;

const METHOD_ICONS: Record<string, React.ElementType> = {
  call: Phone,
  email: Mail,
  sms: MessageSquare,
  mass_call: Phone,
  mass_email: Mail,
  mass_sms: MessageSquare,
  note: FileText,
  status_change: FileText,
};

const OUTCOME_COLORS: Record<string, string> = {
  connected: "bg-emerald-100 text-emerald-700",
  replied: "bg-emerald-100 text-emerald-700",
  contacted: "bg-emerald-100 text-emerald-700",
  in_funnel: "bg-emerald-100 text-emerald-700",
  sent: "bg-blue-100 text-blue-700",
  no_answer: "bg-slate-100 text-slate-600",
  left_voicemail: "bg-blue-100 text-blue-700",
  wrong_number: "bg-red-100 text-red-700",
  wrong_contact_info: "bg-red-100 text-red-700",
  not_available: "bg-amber-100 text-amber-700",
  not_interested: "bg-amber-100 text-amber-700",
  retired: "bg-slate-100 text-slate-600",
  deceased: "bg-red-100 text-red-700",
  do_not_contact: "bg-red-100 text-red-700",
  dnr: "bg-red-100 text-red-700",
  dnh: "bg-orange-100 text-orange-700",
  remove_from_funnel: "bg-slate-100 text-slate-600",
  note: "bg-slate-100 text-slate-600",
  failed: "bg-red-100 text-red-700",
};

/**
 * Activities dialog — opened from the Actions dropdown ("In funnel" / "View notes")
 * and from the "View notes" link in the Last responded column.
 * Shows ONLY the activities list + a compulsory note box with a single
 * "Add candidate to funnel" action at the bottom (no status section, no left add-notes).
 */
export function NotesHistoryDialog({
  open,
  onOpenChange,
  candidateId,
  candidateName,
  onUpdated,
}: NotesHistoryDialogProps) {
  const { navigate } = useAppStore();
  const [logs, setLogs] = useState<ContactLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [newNote, setNewNote] = useState("");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (open && candidateId) {
      setLoading(true);
      apiFetch<{ items: ContactLog[] }>(`/api/v1/candidates/${candidateId}/contact-log`)
        .then((d) => setLogs(d.items))
        .catch(() => setLogs([]))
        .finally(() => setLoading(false));
    }
    if (!open) {
      setNewNote("");
    }
  }, [open, candidateId]);

  async function reloadLogs() {
    if (!candidateId) return;
    const d = await apiFetch<{ items: ContactLog[] }>(`/api/v1/candidates/${candidateId}/contact-log`);
    setLogs(d.items);
  }

  /**
   * Single bottom action — saves the (compulsory) note and puts the candidate
   * in the recruiter's funnel: note log + in_funnel status change + status → assigned.
   */
  async function addToFunnel() {
    if (!candidateId || !newNote.trim()) {
      toast.error("Note is compulsory");
      return;
    }
    setAdding(true);
    try {
      await apiFetch(`/api/v1/candidates/${candidateId}/contact-log`, {
        method: "POST",
        body: JSON.stringify({
          method: "note",
          outcome: "note",
          note: newNote.trim(),
        }),
      });
      await apiFetch(`/api/v1/candidates/${candidateId}/contact-log`, {
        method: "POST",
        body: JSON.stringify({
          method: "status_change",
          outcome: "in_funnel",
          note: newNote.trim(),
        }),
      });
      await apiFetch(`/api/v1/candidates/${candidateId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "assigned" }),
      });
      toast.success(`${candidateName} added to your funnel`);
      setNewNote("");
      await reloadLogs();
      onUpdated?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to add candidate to funnel");
    } finally {
      setAdding(false);
    }
  }

  // Show ALL activities (calls, emails, sms, notes, status changes) — latest first
  const sortedLogs = [...logs].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const visibleLogs = sortedLogs.slice(0, NOTES_PER_PAGE);
  const hasMore = sortedLogs.length > NOTES_PER_PAGE;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="w-[60vw] sm:max-w-4xl max-h-[90vh] flex flex-col"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle className="text-lg pr-8">
            Activities — {candidateName}
          </DialogTitle>
        </DialogHeader>

        {/* Activities — the only scrolling section */}
        <div className="flex-1 flex flex-col min-h-0">
          <p className="text-xs text-muted-foreground mb-2 shrink-0">
            Latest {visibleLogs.length} of {sortedLogs.length} activities (calls, emails, texts, notes, status changes)
          </p>
          <div className="flex-1 overflow-y-auto pr-1 max-h-[400px]">
            {loading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
              </div>
            ) : visibleLogs.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                No activities yet
              </div>
            ) : (
              <div className="space-y-2">
                {visibleLogs.map((log) => {
                  const Icon = METHOD_ICONS[log.method] || FileText;
                  const isResponse = log.outcome === "replied" || log.outcome === "connected";
                  return (
                    <div key={log.id} className="flex items-start gap-3 rounded-lg border border-slate-100 p-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100">
                        {isResponse ? <Reply className="h-4 w-4 text-emerald-600" /> : <Icon className="h-4 w-4 text-slate-600" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {isResponse && (
                            <Badge className="text-[10px] px-1.5 py-0 bg-emerald-100 text-emerald-700">
                              Response
                            </Badge>
                          )}
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 capitalize">
                            {log.method.replace(/_/g, " ")}
                          </Badge>
                          {log.outcome && log.outcome !== "note" && (
                            <Badge className={cn("text-[10px] px-1.5 py-0", OUTCOME_COLORS[log.outcome] || "bg-slate-100 text-slate-600")}>
                              {log.outcome.replace(/_/g, " ")}
                            </Badge>
                          )}
                          <span className="text-xs font-medium text-slate-700">{log.user_name}</span>
                        </div>
                        {log.note && (
                          <p className="mt-1 text-sm text-slate-700 whitespace-pre-wrap">{log.note}</p>
                        )}
                        <p className="mt-1 text-xs text-muted-foreground">
                          {format(new Date(log.created_at), "MMM d, yyyy 'at' h:mm a")} •{" "}
                          {formatDistanceToNow(new Date(log.created_at), { addSuffix: true })}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* "View more" link → jump to candidate profile Activities tab */}
          {hasMore && candidateId && (
            <button
              className="shrink-0 mt-2 w-full text-center text-xs font-medium text-blue-600 hover:text-blue-800 inline-flex items-center justify-center gap-1"
              onClick={() => {
                onOpenChange(false);
                navigate("candidate-detail", { id: candidateId, tab: "activities" });
              }}
            >
              View all {sortedLogs.length} activities on candidate profile
              <ChevronRight className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Compulsory note + single funnel action — fixed at bottom, full width */}
        <div className="shrink-0 border-t border-slate-200 pt-4 space-y-2">
          <Label>
            Add a note <span className="text-red-500">*</span>
          </Label>
          <Textarea
            rows={2}
            placeholder="Add a quick note about this candidate... (required)"
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
          />
          <div className="flex justify-end">
            <Button
              size="sm"
              onClick={addToFunnel}
              disabled={adding || !newNote.trim()}
              className="bg-emerald-600 hover:bg-emerald-700"
            >
              {adding ? (
                <><Loader2 className="mr-1 h-3 w-3 animate-spin" /> Adding...</>
              ) : (
                <><UserPlus className="mr-1 h-3 w-3" /> Add candidate to funnel</>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
