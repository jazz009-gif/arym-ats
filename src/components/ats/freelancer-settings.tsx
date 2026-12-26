"use client";

// v181 — the freelancer's OWN Settings page (owner: "freelancer me setting ka
// bhi option de na bhai end me jaha wo apne payout ka details dale"):
//   • Profile photo — upload from the end of the nav ("koi photo upload krne
//     ka option bhi de"); stored as a resized data URL on the freelancer
//     profile record.
//   • Payout details — where the money lands (bank transfer / UPI / PayPal /
//     Wise), the account holder and the account ID. The agency uses these to
//     send the placements' payouts.
// Data: /api/v1/network/market-profile (read) + /network/my-settings (write)
// — both inside the /network/* freelancer allowlist, nothing else touched.

import { useEffect, useRef, useState } from "react";
import { apiFetch, ApiError } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { BadgeCheck, Camera, CircleDollarSign, Loader2, Save, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface MyProfile {
  agency_name: string | null;
  verified: boolean;
  paid_at: string | null;
  payout_details: string | null;
  photo: string | null;
}

interface PayoutForm {
  method: string;
  holder: string;
  account: string;
  notes: string;
}

const PAYOUT_METHODS = ["Bank transfer", "UPI", "PayPal", "Wise", "Other"];

function parsePayout(raw: string | null): PayoutForm {
  if (!raw) return { method: "", holder: "", account: "", notes: "" };
  try {
    const o = JSON.parse(raw) as Partial<PayoutForm>;
    return {
      method: typeof o.method === "string" ? o.method : "",
      holder: typeof o.holder === "string" ? o.holder : "",
      account: typeof o.account === "string" ? o.account : "",
      notes: typeof o.notes === "string" ? o.notes : "",
    };
  } catch {
    // legacy free-text — keep it visible in the notes field
    return { method: "", holder: "", account: "", notes: raw };
  }
}

/** Downscale the chosen image to a 256px square JPEG data URL (~15-40 KB). */
function fileToSquareDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Not a valid image file"));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas unavailable"));
        // center-crop to a square
        const side = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function FreelancerSettings() {
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [weekly, setWeekly] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingPayout, setSavingPayout] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [form, setForm] = useState<PayoutForm>({ method: "", holder: "", account: "", notes: "" });
  const [photo, setPhoto] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (async () => {
      try {
        const [d, st] = await Promise.all([
          apiFetch<{ profile: MyProfile | null }>("/api/v1/network/market-profile"),
          // v182 — the live earning, so the payout card can say where the money lands
          apiFetch<{ total_weekly_earning: number }>("/api/v1/network/my-stats").catch(() => null),
        ]);
        setProfile(d.profile);
        setForm(parsePayout(d.profile?.payout_details ?? null));
        setPhoto(d.profile?.photo ?? null);
        setWeekly(st ? st.total_weekly_earning : null);
      } catch (e) {
        toast.error(e instanceof ApiError ? e.message : "Could not load your settings");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const savePayout = async () => {
    setSavingPayout(true);
    try {
      const d = await apiFetch<{ profile: MyProfile }>("/api/v1/network/my-settings", {
        method: "POST",
        body: JSON.stringify({ payout_details: JSON.stringify(form) }),
      });
      setProfile((p) => ({ ...(p ?? d.profile), payout_details: d.profile.payout_details }));
      toast.success("Payout details saved");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not save payout details");
    } finally {
      setSavingPayout(false);
    }
  };

  const onPickPhoto = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Choose an image file (JPG or PNG)");
      return;
    }
    setSavingPhoto(true);
    try {
      const dataUrl = await fileToSquareDataUrl(file);
      const d = await apiFetch<{ profile: MyProfile }>("/api/v1/network/my-settings", {
        method: "POST",
        body: JSON.stringify({ photo: dataUrl }),
      });
      setPhoto(d.profile.photo);
      setProfile((p) => ({ ...(p ?? d.profile), photo: d.profile.photo }));
      toast.success("Profile photo updated");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Photo upload failed");
    } finally {
      setSavingPhoto(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const removePhoto = async () => {
    setSavingPhoto(true);
    try {
      const d = await apiFetch<{ profile: MyProfile }>("/api/v1/network/my-settings", {
        method: "POST",
        body: JSON.stringify({ photo: null }),
      });
      setPhoto(null);
      setProfile((p) => ({ ...(p ?? d.profile), photo: null }));
      toast.success("Photo removed");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not remove the photo");
    } finally {
      setSavingPhoto(false);
    }
  };

  const initials = "F";

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Settings</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">Your photo and the account where the agency sends your payouts.</p>
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      ) : (
        <>
          {/* Profile photo */}
          <Card className="p-5">
            <div className="flex flex-wrap items-center gap-5">
              <div className="relative">
                {photo ? (
                  <img src={photo} alt="Profile" className="h-20 w-20 rounded-full border border-slate-200 object-cover" />
                ) : (
                  <div className="flex h-20 w-20 items-center justify-center rounded-full border border-slate-200 bg-slate-100 text-xl font-bold text-slate-500">
                    {initials}
                  </div>
                )}
                {savingPhoto && (
                  <span className="absolute inset-0 flex items-center justify-center rounded-full bg-white/70">
                    <Loader2 className="h-5 w-5 animate-spin text-slate-600" />
                  </span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="font-bold text-slate-900">Profile photo</p>
                  {profile?.verified && (
                    <span className="inline-flex items-center rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
                      <BadgeCheck className="mr-1 h-3 w-3" /> Verified
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  JPG or PNG. It shows on your dashboard and with your submissions.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void onPickPhoto(e.target.files?.[0])}
                  />
                  <Button size="sm" variant="outline" disabled={savingPhoto} onClick={() => fileRef.current?.click()}>
                    <Camera className="mr-1.5 h-4 w-4" /> Upload photo
                  </Button>
                  {photo && (
                    <Button size="sm" variant="ghost" disabled={savingPhoto} onClick={() => void removePhoto()}>
                      <Trash2 className="mr-1.5 h-4 w-4" /> Remove
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </Card>

          {/* Payout details */}
          <Card className="p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                  <Wallet className="h-4 w-4" />
                </span>
                <p className="font-bold text-slate-900">Payout details</p>
              </div>
              <span className={cn(
                "rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                form.method || form.account ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700",
              )}>
                {form.method || form.account ? "Saved" : "Not set"}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Where the agency sends your placement payouts. Keep the account ID exact — wrong details delay payments.
              {weekly != null && weekly > 0 && (
                <> You&apos;re earning <span className="font-bold text-emerald-700">${weekly.toLocaleString()}/wk</span> right now — payouts land in this account.</>
              )}
            </p>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="fp-method">Payout method</Label>
                <Select
                  value={form.method || undefined}
                  onValueChange={(v) => setForm((f) => ({ ...f, method: v }))}
                >
                  <SelectTrigger id="fp-method" className="w-full">
                    <SelectValue placeholder="Select a method" />
                  </SelectTrigger>
                  <SelectContent>
                    {PAYOUT_METHODS.map((m) => (
                      <SelectItem key={m} value={m}>{m}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fp-holder">Account holder name</Label>
                <Input id="fp-holder" value={form.holder} onChange={(e) => setForm((f) => ({ ...f, holder: e.target.value }))} placeholder="Exactly as registered with the bank" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fp-account">Account / ID</Label>
                <Input id="fp-account" value={form.account} onChange={(e) => setForm((f) => ({ ...f, account: e.target.value }))} placeholder="Account number, UPI ID, PayPal email…" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fp-notes">Extra note (optional)</Label>
                <Input id="fp-notes" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Bank name, IFSC, branch…" />
              </div>
            </div>
            <div className="mt-4 flex justify-end">
              <Button size="sm" disabled={savingPayout} onClick={() => void savePayout()}>
                {savingPayout ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
                Save payout details
              </Button>
            </div>
            {profile?.agency_name && (
              <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-muted-foreground">
                Agency on record: <span className="font-semibold text-slate-700">{profile.agency_name}</span>
                {profile.verified ? " — payment received, verified." : " — not verified yet."}
              </p>
            )}
          </Card>

          {/* v182 — "kuch aur bhi kr": the payout process in plain words */}
          <Card className="p-5">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                <CircleDollarSign className="h-4 w-4" />
              </span>
              <p className="font-bold text-slate-900">How you get paid</p>
            </div>
            <ol className="mt-3 space-y-2 text-sm text-slate-700">
              <li className="flex gap-2"><span className="font-bold text-emerald-700">1.</span> Submit a candidate from a job with an open slot — the agency reviews it like any recruiter submission.</li>
              <li className="flex gap-2"><span className="font-bold text-emerald-700">2.</span> When the agency accepts, they set your split — your weekly earning is the placement&apos;s gross weekly × your split.</li>
              <li className="flex gap-2"><span className="font-bold text-emerald-700">3.</span> The agency&apos;s payout promise is printed on every job — hold them to it.</li>
              <li className="flex gap-2"><span className="font-bold text-emerald-700">4.</span> Payouts go to the account above. If an agreed payout runs late, raise it with Ask Question — every message is logged, and repeated delays drop the agency&apos;s rating.</li>
            </ol>
            <p className="mt-3 border-t border-slate-100 pt-3 text-[11px] text-muted-foreground">
              Keep these details current — a wrong account number is the most common reason a payout gets delayed.
            </p>
          </Card>
        </>
      )}
    </div>
  );
}
