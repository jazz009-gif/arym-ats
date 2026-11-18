"use client";

/**
 * v80 — SECURE INFO FORM (candidate side of the secure link).
 *
 * Standalone page — opened from the recruiter's secure link
 * (…/#/secure/{token}), it works WITHOUT logging in: the app shell and the
 * login gate are bypassed for this view (see src/app/page.tsx).
 *
 * The candidate fills SSN / DOB once. The full values are stored masked-at-the
 * boundary: the recruiter can only ever read the last 4 of the SSN and the
 * DOB with the year hidden — even though the candidate submitted everything.
 * After submit the form shows a confirmation and NOTHING else — the values
 * are never echoed back.
 */

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { fillSecureRequest, getSecureRequest, listenSecureStore, maskDob, type SecureRequest } from "@/lib/secure-store";
import { CheckCircle2, Loader2, Lock, ShieldCheck } from "lucide-react";

function formatSsn(digits: string): string {
  const d = digits.replace(/\D/g, "").slice(0, 9);
  if (d.length <= 3) return d;
  if (d.length <= 5) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}`;
}

export function SecureCandidateForm({ token }: { token: string }) {
  const [req, setReq] = useState<SecureRequest | null | undefined>(undefined);
  const [ssn, setSsn] = useState("");
  const [dob, setDob] = useState("");
  const [saving, setSaving] = useState(false);
  const [doneLast4, setDoneLast4] = useState<string | null>(null);
  const [doneDob, setDoneDob] = useState<string | null>(null);

  function load() {
    setReq(getSecureRequest(token));
  }

  useEffect(() => {
    load();
    return listenSecureStore(load);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const needsSsn = useMemo(() => req?.fields.includes("ssn") ?? false, [req]);
  const needsDob = useMemo(() => req?.fields.includes("dob") ?? false, [req]);
  const canSubmit = (!needsSsn || ssn.replace(/\D/g, "").length === 9) && (!needsDob || Boolean(dob));

  function submit() {
    if (!req) return;
    if (needsSsn && ssn.replace(/\D/g, "").length !== 9) {
      toast.error("Enter all 9 digits of the SSN");
      return;
    }
    if (needsDob && !dob) {
      toast.error("Enter the date of birth");
      return;
    }
    setSaving(true);
    try {
      const updated = fillSecureRequest(token, {
        ssn: needsSsn ? ssn.replace(/\D/g, "") : undefined,
        dob: needsDob ? dob : undefined,
      });
      if (!updated) {
        toast.error("This secure link is no longer valid");
        setReq(null);
        return;
      }
      // the confirmation only ever shows the masked forms
      setDoneLast4(updated.ssn_last4);
      setDoneDob(updated.dob_masked);
      setReq(updated);
      toast.success("Submitted securely");
    } finally {
      setSaving(false);
    }
  }

  /* ---------------- states ---------------- */

  if (req === undefined) {
    return (
      <Center>
        <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
        <p className="text-sm text-slate-500">Loading secure request…</p>
      </Center>
    );
  }

  if (req === null) {
    return (
      <Center>
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
            <Lock className="h-5 w-5 text-slate-400" />
          </div>
          <h1 className="mt-4 text-lg font-bold text-slate-900">Secure link not found</h1>
          <p className="mt-1 text-sm text-slate-500">
            This secure link is invalid. Ask your recruiter to send it again.
          </p>
        </div>
      </Center>
    );
  }

  if (req.status === "filled") {
    return (
      <Center>
        <div className="w-full max-w-md rounded-2xl border border-emerald-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100">
            <CheckCircle2 className="h-6 w-6 text-emerald-600" />
          </div>
          <h1 className="mt-4 text-lg font-bold text-slate-900">Already submitted</h1>
          <p className="mt-1 text-sm text-slate-500">
            You already filled this secure request{doneLast4 || req.ssn_last4 ? ` (SSN •••-••-${doneLast4 || req.ssn_last4})` : ""}
            {doneDob || req.dob_masked ? ` — DOB ${doneDob || req.dob_masked}` : ""}. Nothing else is needed.
          </p>
          <div className="mt-4 flex items-center justify-center gap-1.5 text-xs text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" /> Your full details are never shown to the recruiter.
          </div>
        </div>
      </Center>
    );
  }

  /* ---------------- the form ---------------- */

  return (
    <Center>
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-100">
            <Lock className="h-5 w-5 text-emerald-600" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold leading-tight text-slate-900">Secure information request</h1>
            <p className="text-xs text-slate-500">From {req.recruiter_name === "You" ? "your recruiter" : req.recruiter_name} · for {req.candidate_name}</p>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs leading-relaxed text-emerald-800">
          <p className="flex items-start gap-1.5">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              This is a private, one-time form. The recruiter only sees the
              {needsSsn ? " last 4 digits of your SSN" : ""}
              {needsSsn && needsDob ? " and " : ""}
              {needsDob ? " your date of birth with the year hidden" : ""} — never the full values.
            </span>
          </p>
        </div>

        <div className="mt-5 space-y-4">
          {needsSsn && (
            <div>
              <Label>Social Security Number *</Label>
              <Input
                inputMode="numeric"
                autoComplete="off"
                placeholder="XXX-XX-XXXX"
                value={ssn}
                onChange={(e) => setSsn(formatSsn(e.target.value))}
                className="mt-1.5 h-10 font-mono"
              />
            </div>
          )}
          {needsDob && (
            <div>
              <Label>Date of birth *</Label>
              <Input
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className="mt-1.5 h-10"
              />
            </div>
          )}

          <Button
            onClick={submit}
            disabled={saving || !canSubmit}
            className="h-10 w-full bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
          >
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Lock className="mr-2 h-4 w-4" />}
            Submit securely
          </Button>
          <p className="text-center text-[11px] text-slate-400">
            Submit once — this link cannot be used again afterwards.
          </p>
        </div>
      </div>
    </Center>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-emerald-50 via-white to-slate-50 p-4">
      <div className="w-full max-w-md">{children}</div>
    </div>
  );
}

/** Small badge used on the recruiter profile pills to mark secure-link data. */
export function SecureLinkBadge() {
  return (
    <Badge className="border border-emerald-200 bg-emerald-50 text-[9px] font-bold uppercase tracking-wide text-emerald-700 hover:bg-emerald-50">
      <Lock className="mr-0.5 h-2.5 w-2.5" /> secure link
    </Badge>
  );
}
