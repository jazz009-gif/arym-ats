"use client";

/**
 * v80 — SECURE INFO REQUEST (recruiter side).
 *
 * The recruiter picks SSN and/or DOB, generates a secure link for the
 * candidate, copies/sends it, and watches the status. When the candidate
 * fills the form, the recruiter sees ONLY the masked values — last 4 of the
 * SSN and the DOB with the year hidden — never the full numbers
 * (masking is enforced by the store, see src/lib/secure-store.ts).
 */

import { useEffect, useState } from "react";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  createSecureRequest, listSecureRequests, listenSecureStore,
  secureRequestLink, type SecureRequest, type SecureField,
} from "@/lib/secure-store";
import { Check, CheckCircle2, Copy, ExternalLink, Link2, Loader2 } from "lucide-react";

export function SecureInfoRequestDialog({ open, onOpenChange, candidateId, candidateName }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  candidateId: string;
  candidateName: string;
}) {
  const [wantSsn, setWantSsn] = useState(true);
  const [wantDob, setWantDob] = useState(true);
  const [creating, setCreating] = useState(false);
  const [lastToken, setLastToken] = useState<string | null>(null);
  const [requests, setRequests] = useState<SecureRequest[]>([]);

  function reload() {
    setRequests(listSecureRequests(candidateId));
  }

  useEffect(() => {
    if (!open) return;
    setLastToken(null);
    setWantSsn(true);
    setWantDob(true);
    reload();
    return listenSecureStore(reload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, candidateId]);

  async function generate() {
    const fields: SecureField[] = [...(wantSsn ? ["ssn"] as const : []), ...(wantDob ? ["dob"] as const : [])];
    if (fields.length === 0) {
      toast.error("Pick at least one — SSN or DOB");
      return;
    }
    setCreating(true);
    try {
      const req = createSecureRequest({
        candidate_id: candidateId,
        candidate_name: candidateName,
        recruiter_name: "You",
        fields,
      });
      setLastToken(req.token);
      reload();
      toast.success("Secure link generated — copy it and send it to the candidate");
    } finally {
      setCreating(false);
    }
  }

  function copyLink(token: string) {
    navigator.clipboard.writeText(secureRequestLink(token))
      .then(() => toast.success("Secure link copied — send it to the candidate"))
      .catch(() => toast.error("Copy failed"));
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Link2 className="h-4 w-4 text-emerald-600" /> Secure info request — {candidateName}
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Send the candidate a secure link to fill their SSN / DOB. You only ever see the
            last 4 digits of the SSN and the DOB with the year hidden — even when the
            candidate submits the full values.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Field picker */}
          <div className="space-y-2 rounded-lg border border-slate-200 p-3">
            <p className="text-xs font-semibold text-slate-700">What do you need from the candidate?</p>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <Checkbox checked={wantSsn} onCheckedChange={(v) => setWantSsn(Boolean(v))} /> SSN (you see only the last 4)
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <Checkbox checked={wantDob} onCheckedChange={(v) => setWantDob(Boolean(v))} /> Date of birth (year stays hidden)
            </label>
            <Button
              size="sm"
              onClick={generate}
              disabled={creating}
              className="h-8 bg-emerald-600 text-white hover:bg-emerald-700"
            >
              {creating ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Link2 className="mr-1.5 h-3.5 w-3.5" />}
              Generate secure link
            </Button>
          </div>

          {/* The generated link */}
          {lastToken && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
              <p className="text-xs font-semibold text-emerald-800">Secure link ready</p>
              <div className="mt-2 break-all rounded-md border border-emerald-200 bg-white px-2 py-1.5 font-mono text-[11px] text-slate-700">
                {secureRequestLink(lastToken)}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => copyLink(lastToken)}>
                  <Copy className="mr-1 h-3 w-3" /> Copy link
                </Button>
                <Button
                  size="sm" variant="outline" className="h-7 text-xs"
                  onClick={() => window.open(secureRequestLink(lastToken), "_blank", "noopener,noreferrer")}
                >
                  <ExternalLink className="mr-1 h-3 w-3" /> Open candidate form
                </Button>
              </div>
            </div>
          )}

          {/* Request history — statuses + masked values only */}
          {requests.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">Requests for this candidate</p>
              {requests.map((r) => (
                <div key={r.token} className="rounded-lg border border-slate-200 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      {r.fields.includes("ssn") && <Badge variant="outline" className="text-[10px]">SSN</Badge>}
                      {r.fields.includes("dob") && <Badge variant="outline" className="text-[10px]">DOB</Badge>}
                      <span className="text-[11px] text-slate-400">{format(new Date(r.created_at), "MMM d, h:mm a")}</span>
                    </div>
                    {r.status === "filled" ? (
                      <Badge className="border-0 bg-emerald-100 text-emerald-700 hover:bg-emerald-100">
                        <CheckCircle2 className="mr-1 h-3 w-3" /> Filled
                      </Badge>
                    ) : (
                      <Badge className="border-0 bg-amber-100 text-amber-700 hover:bg-amber-100">Waiting</Badge>
                    )}
                  </div>
                  {r.status === "filled" && (
                    <div className={cn("mt-1.5 flex flex-wrap items-center gap-3 text-xs font-medium text-emerald-700")}>
                      {r.ssn_last4 && <span className="flex items-center gap-1"><Check className="h-3 w-3" /> SSN •••-••-{r.ssn_last4}</span>}
                      {r.dob_masked && <span className="flex items-center gap-1"><Check className="h-3 w-3" /> DOB {r.dob_masked} (year hidden)</span>}
                      <span className="text-[10px] font-normal text-slate-400">filled {r.filled_at ? format(new Date(r.filled_at), "MMM d, h:mm a") : ""}</span>
                    </div>
                  )}
                  {r.status === "pending" && (
                    <div className="mt-1.5 flex gap-2">
                      <Button size="sm" variant="outline" className="h-6 text-[11px]" onClick={() => copyLink(r.token)}>
                        <Copy className="mr-1 h-2.5 w-2.5" /> Copy link again
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
