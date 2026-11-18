"use client";

/**
 * v85 — REFERENCE SHARE-LINK FORM (the referee side of the reference check).
 *
 * Standalone page — opened from the recruiter's share link
 * (…/#/reference/{token}), it works WITHOUT logging in (see src/app/page.tsx —
 * rendered before the auth gate, same as the secure SSN/DOB form).
 *
 * The user's ask: "share link me ek naya page khule for candidate jo refernce
 * pura kre — naam aur employment designation unit work ayr baki ratings aur
 * rehire aur comment and done."
 *
 * The referee fills:
 *   • Name                  (pre-filled from the reference the recruiter added)
 *   • Employment — Designation + Unit Worked
 *   • Ratings — 1-5 stars on the standard categories
 *   • Rehire — Yes / No / Maybe
 *   • Comment
 *   → Done marks the reference COMPLETE: the recruiter's References card swaps
 *     Edit/Delete/Share for the green "Reference Checked" badge (grey while
 *     pending). Completion lives in the localStorage reference store so it is
 *     visible from any tab and survives reloads.
 */

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  REFERENCE_RATING_FIELDS,
  fillReferenceForm,
  getReferenceForm,
  listenReferenceStore,
  type RehireAnswer,
  type ReferenceFormEntry,
} from "@/lib/reference-store";
import { CheckCircle2, Loader2, Lock, Users } from "lucide-react";

const REHIRE_OPTIONS: { value: RehireAnswer; label: string }[] = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
  { value: "maybe", label: "Maybe" },
];

export function ReferenceFormPage({ token }: { token: string }) {
  const [entry, setEntry] = useState<ReferenceFormEntry | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [designation, setDesignation] = useState("");
  const [unit, setUnit] = useState("");
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [rehire, setRehire] = useState<RehireAnswer | "">("");
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);

  function load() {
    const e = getReferenceForm(token);
    setEntry(e);
    if (e) {
      setName((prev) => prev || e.referee_name || "");
      setDesignation((prev) => prev || e.designation || "");
      setUnit((prev) => prev || e.unit || "");
    }
  }

  useEffect(() => {
    load();
    return listenReferenceStore(load);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (entry === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
      </div>
    );
  }

  // invalid / unknown token
  if (!entry) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <Lock className="mx-auto h-8 w-8 text-slate-300" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">This reference link is not valid</h1>
          <p className="mt-1 text-sm text-slate-500">
            Ask the recruiter to send the share link again — every reference gets its own link.
          </p>
        </div>
      </div>
    );
  }

  // ---- already complete: the confirmation only ----
  if (entry.status === "complete" && entry.form) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-md rounded-xl border border-emerald-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100">
            <CheckCircle2 className="h-7 w-7 text-emerald-600" />
          </div>
          <h1 className="mt-4 text-lg font-bold text-slate-900">Reference complete — thank you!</h1>
          <p className="mt-1 text-sm text-slate-500">
            Your feedback for <span className="font-medium text-slate-700">{entry.candidate_name}</span> has been submitted.
          </p>
          <div className="mt-4 rounded-lg border border-slate-100 bg-slate-50 p-3 text-left text-xs text-slate-600">
            <p><span className="font-medium">Reference:</span> {entry.form.name}</p>
            <p><span className="font-medium">Employment:</span> {entry.form.designation || "—"} · Unit: {entry.form.unit || "—"}</p>
            <p><span className="font-medium">Rehire:</span> {entry.form.rehire === "yes" ? "Yes" : entry.form.rehire === "no" ? "No" : "Maybe"}</p>
          </div>
        </div>
      </div>
    );
  }

  const missing: string[] = [];
  if (!name.trim()) missing.push("Name");
  if (!designation.trim()) missing.push("Designation");
  if (!unit.trim()) missing.push("Unit Worked");
  if (REFERENCE_RATING_FIELDS.some((r) => !ratings[r])) missing.push("All ratings");
  if (!rehire) missing.push("Rehire answer");

  function submit() {
    if (missing.length) {
      toast.error(`Complete: ${missing.join(", ")}`);
      return;
    }
    setSaving(true);
    try {
      const updated = fillReferenceForm(token, {
        name: name.trim(),
        designation: designation.trim(),
        unit: unit.trim(),
        ratings,
        rehire: rehire as RehireAnswer,
        comment: comment.trim(),
      });
      if (!updated) {
        toast.error("This reference link is no longer valid");
        setEntry(null);
        return;
      }
      setEntry(updated);
      toast.success("Reference submitted — thank you!");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 py-8">
      <div className="mx-auto w-full max-w-xl px-4">
        {/* header */}
        <div className="rounded-t-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100">
              <Users className="h-5 w-5 text-emerald-600" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-slate-900">Reference check — {entry.candidate_name}</h1>
              <p className="text-xs text-slate-500">
                {entry.hospital ? `Employment at ${entry.hospital}` : "Employment verification"} · takes about 2 minutes
              </p>
            </div>
          </div>
        </div>

        {/* form */}
        <div className="space-y-5 rounded-b-xl border border-t-0 border-slate-200 bg-white p-5 shadow-sm">
          {/* Name */}
          <div>
            <Label className="text-xs">Name *</Label>
            <Input className="h-9 mt-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your full name" />
          </div>

          {/* Employment */}
          <div className="rounded-lg border border-slate-100 bg-slate-50/60 p-3">
            <p className="mb-2 text-xs font-semibold text-slate-700">Employment</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label className="text-xs">Designation *</Label>
                <Input className="h-9 mt-1" value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="Charge Nurse, Nurse Manager…" />
              </div>
              <div>
                <Label className="text-xs">Unit Worked *</Label>
                <Input className="h-9 mt-1" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="ICU, ER, MedSurg…" />
              </div>
            </div>
          </div>

          {/* Ratings */}
          <div>
            <p className="mb-2 text-xs font-semibold text-slate-700">Ratings (1-5 stars) *</p>
            <div className="space-y-2">
              {REFERENCE_RATING_FIELDS.map((r) => (
                <div key={r} className="flex items-center justify-between">
                  <span className="text-xs text-slate-600">{r}</span>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <button
                        key={s}
                        type="button"
                        aria-label={`${r}: ${s} star${s > 1 ? "s" : ""}`}
                        onClick={() => setRatings((p) => ({ ...p, [r]: s }))}
                        className={cn(
                          "text-lg transition-colors",
                          (ratings[r] || 0) >= s ? "text-amber-400" : "text-slate-300 hover:text-amber-300"
                        )}
                      >
                        ★
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Rehire */}
          <div>
            <p className="mb-1.5 text-xs font-semibold text-slate-700">Would you rehire this candidate? *</p>
            <div className="flex gap-2">
              {REHIRE_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => setRehire(o.value)}
                  className={cn(
                    "rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors",
                    rehire === o.value
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700"
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* Comment */}
          <div>
            <Label className="text-xs">Comment</Label>
            <Textarea
              rows={3}
              className="mt-1"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Anything else about working with this candidate…"
            />
          </div>

          {/* Done */}
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <div className="text-[11px] text-slate-400">
              Submitted once — the link cannot be changed afterwards.
            </div>
            <Button onClick={submit} disabled={saving || missing.length > 0} className="bg-emerald-600 font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:opacity-100">
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
              Done
            </Button>
          </div>
          {missing.length > 0 && (
            <Badge variant="outline" className="border-slate-200 text-[10px] text-slate-400">
              Pending: {missing.join(" · ")}
            </Badge>
          )}
        </div>
      </div>
    </div>
  );
}
