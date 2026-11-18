"use client";

/**
 * v49 — ADD / EDIT JOB (manager)
 * Field order exactly as asked:
 *   Job Type* → Profession dropdown → Specialty → Shift (type the time + AM/PM
 *   dropdown — no separate shift dropdown) → Clients (type + add-more option,
 *   the VMS dropdown was removed) → Job ID (the client's own ID for the job —
 *   v100; was "Client ID") →
 *   Facility name → Country → State → City → Zipcode (all typed) →
 *   Guaranteed Hours + BR → Duration* → Start date → Status (Open / Hold / Closed).
 * Required Experience & Required Skills REMOVED. Weekly Pay REMOVED (it comes
 * from the deal sheet).
 * Edit mode: opens the SAME form pre-filled.
 * v98 — EVERY exit (save / back / cancel) returns to the JOBS LIST — the old
 * standalone job-detail page is gone for recruiter, manager and admin alike.
 */

import { useEffect, useState } from "react";
import { useAppStore } from "@/lib/app-store";
import { apiFetch, type Job } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { ArrowLeft, Save, Loader2, Plus, X, Flame } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const PROFESSIONS = ["RN", "Allied", "LPN/LVN", "IT"];
const RN_SPEC = ["MedSurg", "MS/Tele", "Telemetry", "ICU", "PCU", "CVICU", "ER", "L&D", "OB/GYN", "Mother Baby", "PreOp/PACU", "Postpartum", "NICU", "PICU", "Psych", "Rehab", "Cath Lab", "OR", "CVOR", "LTC", "LTAC", "Manager", "DON", "ADON", "Home Health"];
const LPN_SPEC = ["MedSurg", "Tele", "Home Health", "LTC", "LTAC", "Skilled Nursing"];
const ALLIED_SPEC = ["Physical Therapist", "Occupational Therapist", "PTA", "COTA", "SLP", "Respiratory Therapist", "CT Tech", "X-Ray Tech", "MRI Tech", "Ultrasound Tech", "Nuclear Medicine", "Interventional Radiology Tech", "Polysomnography", "Cath Lab", "Skilled Nursing"];
const IT_SPEC = ["Developer", "Data Engineer", "Support Specialist", "Security", "Network Admin", "EHR Specialist"];
function getSpecs(p: string) {
  if (p === "RN") return RN_SPEC;
  if (p === "LPN/LVN") return LPN_SPEC;
  if (p === "Allied") return ALLIED_SPEC;
  if (p === "IT") return IT_SPEC;
  return [];
}

const JOB_TYPES = [
  { value: "travel", label: "Travel" },
  { value: "permanent", label: "Permanent" },
  { value: "contract", label: "Contract" },
  { value: "per_diem", label: "Per Diem" },
];
const DURATIONS = ["Permanent", "13 weeks", "26 weeks", "3 months", "6 months", "1 year", "Per Diem", "Contract"];
const STATUS_OPTIONS = [
  { value: "open", label: "Open" },
  { value: "on_hold", label: "Hold" },
  { value: "closed", label: "Closed" },
];
const AMPM = ["AM", "PM"];

/** "7a-7p" / "7:00 AM - 3:30 PM" → { start, startAmpm, end, endAmpm } */
function parseShiftTime(v?: string | null) {
  const out = { start: "", startAmpm: "AM", end: "", endAmpm: "PM" };
  if (!v) return out;
  const m = v.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([AaPp])\.?[Mm]?\.?\s*[-–]\s*(\d{1,2})(?::(\d{2}))?\s*([AaPp])\.?[Mm]?\.?$/);
  if (!m) return out;
  out.start = m[2] ? `${m[1]}:${m[2]}` : m[1];
  out.startAmpm = m[3].toUpperCase() === "P" ? "PM" : "AM";
  out.end = m[5] ? `${m[4]}:${m[5]}` : m[4];
  out.endAmpm = m[6].toUpperCase() === "P" ? "PM" : "AM";
  return out;
}

export function JobForm() {
  const { navigate, params } = useAppStore();
  const editId = params.id || null;
  const [loadingJob, setLoadingJob] = useState(!!editId);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    employment_type: "",
    profession: "",
    specialty: "",
    shift_start: "",
    shift_start_ampm: "AM",
    shift_end: "",
    shift_end_ampm: "PM",
    clients: [""] as string[],
    client_id: "",
    facility: "",
    country: "United States",
    state: "",
    city: "",
    zipcode: "",
    guaranteed_hours: "",
    bill_rate: "",
    duration: "",
    start_date: "",
    status: "open",
    is_hot: false,
    openings: "1",
    description: "",
  });
  // title is separate — it never pre-fills blank
  const [title, setTitle] = useState("");

  const setField = (key: string, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };
  const setClient = (i: number, v: string) => {
    setForm((prev) => ({ ...prev, clients: prev.clients.map((c, idx) => (idx === i ? v : c)) }));
  };
  const addClient = () => setForm((prev) => ({ ...prev, clients: [...prev.clients, ""] }));
  const removeClient = (i: number) =>
    setForm((prev) => ({
      ...prev,
      clients: prev.clients.length > 1 ? prev.clients.filter((_, idx) => idx !== i) : [""],
    }));

  // EDIT MODE — pull the job and pre-fill every field
  useEffect(() => {
    if (!editId) {
      // v98 — "Add New Job" launched from a client row pre-fills that client
      const presetClient = params.client || "";
      if (presetClient) setForm((prev) => ({ ...prev, clients: [presetClient, ...prev.clients.slice(1)] }));
      return;
    }
    let cancelled = false;
    apiFetch<Job>(`/api/v1/jobs/${editId}`)
      .then((j) => {
        if (cancelled || !j) return;
        const sh = parseShiftTime(j.shift_time);
        const clients = (j.clients && j.clients.length ? j.clients : j.client ? [j.client] : [""]).map(String);
        setTitle(j.title || "");
        setForm((prev) => ({
          ...prev,
          employment_type: j.employment_type === "travel,contract" ? "travel" : (j.employment_type || ""),
          profession: j.profession || "",
          specialty: j.specialty || "",
          shift_start: sh.start, shift_start_ampm: sh.startAmpm,
          shift_end: sh.end, shift_end_ampm: sh.endAmpm,
          clients,
          // v100 — the form's "Job ID" field is the job's Job ID
          client_id: j.internal_job_id != null ? String(j.internal_job_id) : "",
          facility: j.facility || "",
          country: j.country || "United States",
          state: j.state || "",
          city: j.city || "",
          zipcode: j.zipcode || "",
          guaranteed_hours: j.guaranteed_hours != null ? String(j.guaranteed_hours) : "",
          bill_rate: j.bill_rate != null ? String(j.bill_rate) : "",
          duration: j.duration || "",
          start_date: j.start_date ? j.start_date.slice(0, 10) : "",
          status: j.status || "open",
          is_hot: !!j.is_hot,
          openings: j.openings != null ? String(j.openings) : "1",
          description: j.description || "",
        }));
        setLoadingJob(false);
      })
      .catch(() => {
        toast.error("Failed to load the job");
        navigate("jobs");
      });
    return () => { cancelled = true; };
  }, [editId, navigate, params.client]);

  function shiftTimeValue(): string | null {
    if (!form.shift_start.trim()) return null;
    const end = form.shift_end.trim()
      ? `${form.shift_end.trim()} ${form.shift_end_ampm}`
      : `${form.shift_start.trim()} ${form.shift_start_ampm}`;
    return `${form.shift_start.trim()} ${form.shift_start_ampm} - ${end}`;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editId && !title.trim()) { toast.error("Job title is required"); return; }
    if (!form.employment_type) { toast.error("Job type is required"); return; }
    if (!form.profession) { toast.error("Profession is required"); return; }
    if (!form.duration) { toast.error("Duration is required"); return; }
    setSaving(true);
    try {
      const clients = form.clients.map((c) => c.trim()).filter(Boolean);
      const payload: Record<string, unknown> = {
        title: title.trim(),
        client: clients[0] || null,
        clients,
        // v100 — the client's own ID becomes the job's JOB ID (no client IDs)
        ...(Number.isFinite(Number(form.client_id.trim())) && form.client_id.trim() && Number(form.client_id.trim()) > 0
          ? { internal_job_id: Number(form.client_id.trim()) }
          : {}),
        facility: form.facility.trim() || null,
        profession: form.profession || null,
        specialty: form.specialty || null,
        description: form.description || null,
        location: form.city.trim() || null,
        city: form.city.trim() || null,
        state: form.state.trim().toUpperCase() || null,
        zipcode: form.zipcode.trim() || null,
        country: form.country.trim() || null,
        employment_type: form.employment_type,
        shift_time: shiftTimeValue(),
        guaranteed_hours: form.guaranteed_hours ? parseInt(form.guaranteed_hours) : null,
        bill_rate: form.bill_rate ? parseFloat(form.bill_rate) : null,
        duration: form.duration || null,
        start_date: form.start_date || null,
        openings: parseInt(form.openings) || 1,
        status: form.status,
        is_hot: form.is_hot,
      };
      if (editId) {
        await apiFetch<Job>(`/api/v1/jobs/${editId}`, { method: "PATCH", body: JSON.stringify(payload) });
        toast.success("Job updated");
        navigate("jobs");
      } else {
        await apiFetch<Job>("/api/v1/jobs", { method: "POST", body: JSON.stringify(payload) });
        toast.success("Job created successfully");
        navigate("jobs");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save job");
    } finally {
      setSaving(false);
    }
  }

  if (loadingJob) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate("jobs")}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">{editId ? "Edit Job" : "Create Job"}</h2>
          <p className="text-sm text-muted-foreground">
            {editId ? "Job details already entered — change what you need" : "Post a new job opening"}
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Job basics — Job Type FIRST, then Profession */}
        <Card className="border-slate-200/80 shadow-sm">
          <CardHeader><CardTitle className="text-base">Job Details</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {/* v49.1 — "sabse pahle poocho job type complusory": Job Type is THE first field */}
            <div className="space-y-2">
              <Label>Job type *</Label>
              <Select value={form.employment_type} onValueChange={(v) => setField("employment_type", v)} required>
                <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>
                  {JOB_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="title">Job title *</Label>
              <Input id="title" placeholder="e.g., ICU Staff Nurse" value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label>Profession *</Label>
              <Select value={form.profession} onValueChange={(v) => { setField("profession", v); setField("specialty", ""); }}>
                <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>
                  {PROFESSIONS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Specialty</Label>
              <Select value={form.specialty} onValueChange={(v) => setField("specialty", v)} disabled={!form.profession}>
                <SelectTrigger><SelectValue placeholder={form.profession ? "Select" : "Select profession first"} /></SelectTrigger>
                <SelectContent className="max-h-60">
                  {getSpecs(form.profession).map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {/* Shift — TIME likho + AM/PM dropdown (no shift dropdown) */}
            <div className="space-y-2 md:col-span-3">
              <Label>Profession shift time</Label>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-500">From</span>
                <Input
                  type="number" min="1" max="12" placeholder="7"
                  value={form.shift_start}
                  onChange={(e) => setField("shift_start", e.target.value)}
                  className="h-9 w-24"
                  aria-label="Shift start time"
                />
                <Select value={form.shift_start_ampm} onValueChange={(v) => setField("shift_start_ampm", v)}>
                  <SelectTrigger className="h-9 w-[5.5rem]"><SelectValue /></SelectTrigger>
                  <SelectContent>{AMPM.map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent>
                </Select>
                <span className="text-xs font-medium text-slate-500">To</span>
                <Input
                  type="number" min="1" max="12" placeholder="7"
                  value={form.shift_end}
                  onChange={(e) => setField("shift_end", e.target.value)}
                  className="h-9 w-24"
                  aria-label="Shift end time"
                />
                <Select value={form.shift_end_ampm} onValueChange={(v) => setField("shift_end_ampm", v)}>
                  <SelectTrigger className="h-9 w-[5.5rem]"><SelectValue /></SelectTrigger>
                  <SelectContent>{AMPM.map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Clients + Facility */}
        <Card className="border-slate-200/80 shadow-sm">
          <CardHeader><CardTitle className="text-base">Client & Facility</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {/* Clients — type a name + add-more option (the VMS dropdown was removed) */}
            <div className="space-y-2">
              <Label>Clients</Label>
              <div className="space-y-2">
                {form.clients.map((c, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <Input
                      placeholder={i === 0 ? "Client name — e.g., Aya" : "Another client"}
                      value={c}
                      onChange={(e) => setClient(i, e.target.value)}
                      className="h-9"
                    />
                    {form.clients.length > 1 && (
                      <Button type="button" variant="ghost" size="icon" onClick={() => removeClient(i)} aria-label="Remove client" className="h-9 w-9 shrink-0 text-slate-400 hover:text-red-600">
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              <Button type="button" variant="outline" size="sm" onClick={addClient} className="h-8 border-slate-200">
                <Plus className="mr-1 h-3.5 w-3.5" /> Add client
              </Button>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="client_id">Job ID</Label>
                <Input id="client_id" placeholder="Client's ID for this job — e.g., 482913" value={form.client_id} onChange={(e) => setField("client_id", e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="facility">Facility name</Label>
                <Input id="facility" placeholder="e.g., Metro General" value={form.facility} onChange={(e) => setField("facility", e.target.value)} />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Location — country / state / city / zipcode, sab TYPED */}
        <Card className="border-slate-200/80 shadow-sm">
          <CardHeader><CardTitle className="text-base">Location</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor="country">Country</Label>
              <Input id="country" placeholder="United States" value={form.country} onChange={(e) => setField("country", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="state">State</Label>
              <Input id="state" placeholder="e.g., CA" value={form.state} onChange={(e) => setField("state", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="city">City</Label>
              <Input id="city" placeholder="e.g., Los Angeles" value={form.city} onChange={(e) => setField("city", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="zipcode">Zipcode</Label>
              <Input id="zipcode" placeholder="e.g., 90001" value={form.zipcode} onChange={(e) => setField("zipcode", e.target.value)} />
            </div>
          </CardContent>
        </Card>

        {/* Compensation & Schedule — Guaranteed Hours + BR bas */}
        <Card className="border-slate-200/80 shadow-sm">
          <CardHeader><CardTitle className="text-base">Compensation & Schedule</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="bill_rate">BR ($/hr)</Label>
              <Input id="bill_rate" type="number" step="0.01" min="0" placeholder="e.g., 85" value={form.bill_rate} onChange={(e) => setField("bill_rate", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="guaranteed_hours">Guaranteed Hours</Label>
              <Input id="guaranteed_hours" type="number" min="0" max="80" placeholder="e.g., 36" value={form.guaranteed_hours} onChange={(e) => setField("guaranteed_hours", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Duration *</Label>
              <Select value={form.duration} onValueChange={(v) => setField("duration", v)}>
                <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>
                  {DURATIONS.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="start_date">Start date</Label>
              <Input id="start_date" type="date" value={form.start_date} onChange={(e) => setField("start_date", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="openings">Openings</Label>
              <Input id="openings" type="number" min="1" max="1000" value={form.openings} onChange={(e) => setField("openings", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Status</Label>
              <Select value={form.status} onValueChange={(v) => setField("status", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {/* v94 — Hot Job flag: shows a red "Hot Job" chip + the assigned
                recruiter's name under the status badge in the Jobs list */}
            <div className="space-y-2">
              <Label>Hot Job</Label>
              <label
                className={cn(
                  "flex h-9 cursor-pointer items-center justify-between gap-2 rounded-md border px-3 transition-colors",
                  form.is_hot ? "border-red-200 bg-red-50" : "border-slate-200 bg-white hover:bg-slate-50"
                )}
              >
                <span className={cn("flex items-center gap-1.5 text-[13px] font-semibold", form.is_hot ? "text-red-600" : "text-slate-500")}>
                  <Flame className="h-3.5 w-3.5" />
                  {form.is_hot ? "Hot Job" : "Mark as hot"}
                </span>
                <Switch checked={form.is_hot} onCheckedChange={(v) => setForm((prev) => ({ ...prev, is_hot: v }))} aria-label="Mark job as hot" />
              </label>
            </div>
            <div className="space-y-2 md:col-span-3">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                placeholder="Job description, responsibilities, requirements..."
                value={form.description}
                onChange={(e) => setField("description", e.target.value)}
                rows={4}
              />
            </div>
          </CardContent>
        </Card>

        <div className="flex items-center justify-end gap-3">
          <Button variant="outline" type="button" onClick={() => navigate("jobs")}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving} className="bg-emerald-600 font-semibold text-white shadow-sm shadow-emerald-600/25 transition-all hover:bg-emerald-700 hover:shadow-md hover:shadow-emerald-600/30">
            {saving ? (
              <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</>
            ) : (
              <><Save className="mr-2 h-4 w-4" /> {editId ? "Update Job" : "Create Job"}</>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
