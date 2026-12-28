"use client";

// v178+v179 — the manager's "Share to Freelancer Market" dialog (owner spec:
// the share button lives ON THE JOB, only for managers — "baki kuch nhi
// cherna"). Publishes to the freelancer market: the number of SLOTS (a slot
// is consumed by each freelancer's first submission — no claim step), the
// GROSS WEEKLY RANGE the freelancer sees (never the internal hourly band),
// and the MANDATORY deal terms: commission, the payout promise ("payout kab
// milega") and the Point of Contact (name / phone / email) the freelancer
// sees in the expanded row instead of any deal sheet. Prefills from the
// job's live market state; publishes via POST /api/v1/jobs/{id}/market-share.

import { useEffect, useState } from "react";
import { apiFetch, ApiError } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Loader2, Network } from "lucide-react";

export interface MarketShareJob {
  id: string;
  title: string;
  weekly_pay?: number | null;
  network_visible?: boolean;
  network_commission?: string;
  network_slots?: number;
  weekly_pay_min?: string | null;
  weekly_pay_max?: string | null;
  // v179 — payout promise + point of contact (dialog prefill on update)
  market_payout?: string | null;
  market_poc_name?: string | null;
  market_poc_phone?: string | null;
  market_poc_email?: string | null;
}

function errText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return e instanceof Error ? e.message : "Something went wrong";
}

export function MarketShareDialog({ job, onClose, onDone }: {
  job: MarketShareJob;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [slots, setSlots] = useState("3");
  const [minPay, setMinPay] = useState("");
  const [maxPay, setMaxPay] = useState("");
  const [commission, setCommission] = useState("");
  const [payout, setPayout] = useState("");
  const [pocName, setPocName] = useState("");
  const [pocPhone, setPocPhone] = useState("");
  const [pocEmail, setPocEmail] = useState("");
  const [already, setAlready] = useState(job.network_visible === true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // prefill from the job's live market state (GET /jobs/{id}/market) — the
  // slot count, the range and the deal terms all come from the server
  useEffect(() => {
    let cancelled = false;
    apiFetch<MarketShareJob & { slots_total?: number }>(`/api/v1/jobs/${job.id}/market`)
      .then((s) => {
        if (cancelled || !s) return;
        setSlots(String(s.slots_total ?? 3));
        setMinPay(s.weekly_pay_min ?? "");
        setMaxPay(s.weekly_pay_max ?? "");
        setCommission(s.network_commission ?? "");
        setPayout(s.market_payout ?? "");
        setPocName(s.market_poc_name ?? "");
        setPocPhone(s.market_poc_phone ?? "");
        setPocEmail(s.market_poc_email ?? "");
        setAlready(s.network_visible === true);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [job.id]);

  // v179 — mandatory deal terms (validated client-side AND server-side)
  const missing: string[] = [];
  if (!commission.trim()) missing.push("commission");
  if (!payout.trim()) missing.push("payout");
  if (!pocName.trim() || !pocPhone.trim() || !pocEmail.trim()) missing.push("point of contact (name, number, email)");
  const slotsNum = Math.max(1, Math.min(50, parseInt(slots, 10) || 3));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Network className="h-5 w-5 text-emerald-600" />
            {already ? "Update market share — " : "Share to Freelancer Market — "}
            {job.title}
          </DialogTitle>
          <DialogDescription>
            {already
              ? "Update the slots, the range or the deal terms — freelancers see the change immediately."
              : "Freelancers see this job in their market feed with the weekly range, the slots and your deal terms. Internal pay bands and deal sheets stay hidden."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ms-slots">Slots</Label>
              <Input id="ms-slots" type="number" min={1} max={50} value={slots} onChange={(e) => setSlots(e.target.value)} />
              <p className="text-[11px] text-muted-foreground">kitne freelancers submit kar sakte hain</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-min">Gross weekly — min</Label>
              <Input id="ms-min" value={minPay} onChange={(e) => setMinPay(e.target.value)} placeholder="$1,800" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-max">Gross weekly — max</Label>
              <Input id="ms-max" value={maxPay} onChange={(e) => setMaxPay(e.target.value)} placeholder="$2,400" />
            </div>
          </div>
          {/* v183 — the deal terms are the AGENCY'S proposal: labelled as
              "Proposed by you (the agency)" so the freelancer's appeal later
              reads against it. The commission is expressed against the WHOLE
              CONTRACT (travel agencies pay in a lump, not weekly). */}
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Proposed by you <span className="font-medium normal-case text-slate-400">(the agency)</span>
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ms-commission">Commission *</Label>
              <Input
                id="ms-commission"
                value={commission}
                onChange={(e) => setCommission(e.target.value)}
                placeholder="25% of the whole contract"
                className={!commission.trim() ? "border-red-300" : undefined}
              />
              <p className="text-[11px] text-muted-foreground">Required — this is what freelancers see on the job.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-payout">When will you pay? *</Label>
              <Input
                id="ms-payout"
                value={payout}
                onChange={(e) => setPayout(e.target.value)}
                className={!payout.trim() ? "border-red-300" : undefined}
              />
              <p className="text-[11px] text-muted-foreground">
                Write it yourself — no suggestions. The freelancer sees this exact text on the job.
              </p>
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Point of contact * <span className="font-medium normal-case text-slate-400">— shown on the freelancer's expanded panel</span></p>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ms-poc-name">Name</Label>
                <Input id="ms-poc-name" value={pocName} onChange={(e) => setPocName(e.target.value)} placeholder="Meera Manager" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ms-poc-phone">Number</Label>
                <Input id="ms-poc-phone" value={pocPhone} onChange={(e) => setPocPhone(e.target.value)} placeholder="+1 720 555 0148" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ms-poc-email">Email</Label>
                <Input id="ms-poc-email" type="email" value={pocEmail} onChange={(e) => setPocEmail(e.target.value)} placeholder="manager@agency.com" />
              </div>
            </div>
          </div>
          {missing.length > 0 && (
            <p className="text-xs font-medium text-red-600">Mandatory: {missing.join(", ")}</p>
          )}
        </div>
        {error && <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{error}</div>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            disabled={busy}
            onClick={async () => {
              if (missing.length > 0) {
                setError("Mandatory on the market share: " + missing.join(", "));
                return;
              }
              setBusy(true);
              setError(null);
              try {
                await apiFetch(`/api/v1/jobs/${job.id}/market-share`, {
                  method: "POST",
                  body: JSON.stringify({
                    network_visible: true,
                    slots: slotsNum,
                    weekly_pay_min: minPay.trim() || null,
                    weekly_pay_max: maxPay.trim() || null,
                    commission: commission.trim(),
                    payout: payout.trim(),
                    poc_name: pocName.trim(),
                    poc_phone: pocPhone.trim(),
                    poc_email: pocEmail.trim(),
                  }),
                });
                onDone(already ? "Market share updated." : "Job shared to the Freelancer Market — freelancers can submit now; each one consumes a slot.");
              } catch (e) {
                setError(errText(e));
                setBusy(false);
              }
            }}
          >
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            {already ? "Update share" : "Share to market"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
