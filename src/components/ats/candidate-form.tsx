"use client";

import { useMemo, useState } from "react";
import { useAppStore } from "@/lib/app-store";
import { useAuth } from "@/lib/auth-context";
import { apiFetch, type Candidate } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from "@/components/ui/command";
import { ArrowLeft, Save, Loader2, Check, ChevronDown, Plus, Search, X, Upload, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/* Options (admin can extend via localStorage — recruiters see the base list only) */
/* ------------------------------------------------------------------ */

const US_STATES = ["AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY","DC"];

const PROFESSIONS = ["RN", "LPN/LVN", "Allied", "IT"];

const SPECIALTIES_BY_PROFESSION: Record<string, string[]> = {
  RN: ["MedSurg", "MS/Tele", "Telemetry", "ICU", "PCU", "CVICU", "ER", "L&D", "OB/GYN", "Mother Baby", "PreOp/PACU", "Postpartum", "NICU", "PICU", "Psych", "Rehab", "Cath Lab", "OR", "CVOR", "LTC", "LTAC", "Manager", "DON", "ADON", "Home Health"],
  "LPN/LVN": ["MedSurg", "Tele", "Home Health", "LTC", "LTAC", "Skilled Nursing"],
  Allied: ["Physical Therapist", "Occupational Therapist", "PTA", "COTA", "SLP", "Respiratory Therapist", "CT Tech", "X-Ray Tech", "MRI Tech", "Ultrasound Tech", "Nuclear Medicine", "Interventional Radiology Tech", "Polysomnography", "Cath Lab", "Skilled Nursing"],
  IT: ["Developer", "Data Engineer", "Support Specialist", "Security", "Network Admin", "EHR Specialist"],
};

/** Base certificates + profession-specific extras (searchable multi-select). */
const BASE_CERTS = ["BLS", "ACLS", "PALS", "NIHSS", "TNCC", "ERP", "Other"];
const CERTS_BY_PROFESSION: Record<string, string[]> = {
  RN: ["CPR", "CCRN", "CEN", "RNC", "NRP", "PALS", "ACLS", "BLS", "NIHSS", "TNCC", "ERP", "Other"],
  "LPN/LVN": ["CPR", "BLS", "ACLS", "IV Certification", "Other"],
  Allied: ["CPR", "BLS", "ACLS", "PALS", "NBRC", "ARRT", "APTA", "Other"],
  IT: ["BLS", "CompTIA Security+", "AWS", "Cisco CCNA", "Other"],
};

const AVAILABILITY_OPTIONS = ["Morning", "Afternoon", "Evening"];

const PREFERRED_COMMUNICATION_OPTIONS = ["Call", "Text", "Email"];

const EMPLOYMENT_STATUS_OPTIONS = [
  { value: "currently_working", label: "Currently Working" },
  { value: "unemployed", label: "Unemployed" },
  { value: "staff", label: "Staff" },
  { value: "prn", label: "PRN" },
  { value: "self", label: "Self" },
  { value: "contract", label: "Contract" },
];

/** What the candidate is looking for — Permanent / Travel / Per Diem. */
const LOOKING_FOR_OPTIONS = [
  { value: "Permanent", label: "Permanent" },
  { value: "Travel", label: "Travel" },
  { value: "Per Diem", label: "Per Diem" },
];

const BASE_SOURCES = ["Indeed", "LinkedIn", "Job Board", "TNS", "CareerBuilder", "Referral", "Other"];

/** Admin-managed extra options (mock: localStorage). Recruiters never see the add UI. */
function getAdminExtras(key: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(key) || "[]");
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* Searchable multi-select certificates picker                          */
/* ------------------------------------------------------------------ */

export function CertificatesPicker({
  options, selected, onChange, profession,
}: {
  options: string[];
  selected: string[];
  onChange: (v: string[]) => void;
  profession: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [newCert, setNewCert] = useState("");

  const filtered = useMemo(
    () => options.filter((o) => o.toLowerCase().includes(search.toLowerCase())),
    [options, search],
  );

  function toggle(cert: string) {
    onChange(selected.includes(cert) ? selected.filter((c) => c !== cert) : [...selected, cert]);
  }

  /** "Other" → recruiter types the certificate name; saved into the profile + list. */
  function addTypedCert() {
    const v = newCert.trim();
    if (!v) return;
    if (!selected.includes(v)) onChange([...selected, v]);
    setNewCert("");
    setSearch("");
    toast.success(`Certificate "${v}" saved`);
  }

  return (
    <div className="space-y-2">
      <Label>Certificates {profession ? <span className="text-[11px] font-normal text-slate-500">({profession} list)</span> : null}</Label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline" role="combobox"
            className="h-10 w-full justify-between border-slate-200 font-normal"
            disabled={!profession}
          >
            <span className={cn("truncate", selected.length === 0 && "text-slate-400")}>
              {selected.length === 0
                ? (profession ? "Search & select certificates…" : "Select profession first")
                : selected.join(", ")}
            </span>
            <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[340px] p-0" align="start">
          <Command shouldFilter={false}>
            <div className="flex items-center border-b px-3">
              <Search className="mr-2 h-4 w-4 shrink-0 opacity-50" />
              <CommandInput
                value={search}
                onValueChange={setSearch}
                placeholder="Search certificates…"
                className="flex h-10 w-full bg-transparent py-3 text-sm outline-none placeholder:text-slate-400"
              />
            </div>
            <CommandList>
              <CommandEmpty>No certificate found.</CommandEmpty>
              <CommandGroup>
                {filtered.filter((cert) => cert !== "Other").map((cert) => (
                  <CommandItem key={cert} value={cert} onSelect={() => toggle(cert)}>
                    <Check className={cn("mr-2 h-4 w-4", selected.includes(cert) ? "opacity-100" : "opacity-0")} />
                    {cert}
                  </CommandItem>
                ))}
              </CommandGroup>
              {/* "Other" — recruiter types the certificate name and saves it to the profile */}
              <div className="border-t p-2">
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Other — type certificate</p>
                <div className="flex gap-1.5">
                  <Input
                    value={newCert}
                    onChange={(e) => setNewCert(e.target.value)}
                    placeholder="e.g., CCRN"
                    className="h-8 text-xs"
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTypedCert(); } }}
                  />
                  <Button
                    size="sm" type="button" variant="outline" className="h-8 px-2 text-xs"
                    onClick={addTypedCert}
                  >
                    <Plus className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((cert) => (
            <span key={cert} className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700">
              {cert}
              <button type="button" onClick={() => toggle(cert)} className="text-slate-400 hover:text-slate-900" aria-label={`Remove ${cert}`}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Add Candidate form                                                   */
/* ------------------------------------------------------------------ */

export function CandidateForm() {
  const { navigate } = useAppStore();
  const { user } = useAuth();
  const [saving, setSaving] = useState(false);
  // v48 — managers get the visibility picker (Everyone / Only my team)
  const isManager = user?.role === "manager";

  const [form, setForm] = useState({
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    profession: "",
    specialty: "",
    years_experience: "",
    certificates: [] as string[],
    country: "US",
    country_other: "",
    address: "",
    city: "",
    state: "",
    zipcode: "",
    availability: "Morning",
    employment_status: "",
    looking_for: "",
    preferred_communication: "Call",
    source: "",
    referral_name: "",
    source_other: "",
    notes: "",
    // v48 — direct resume upload + visibility (manager: "only my team")
    resume_file: null as File | null,
    visibility: "everyone" as "everyone" | "team_only",
  });

  const setField = (key: string, value: unknown) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  // Country is finalized when US is picked or a custom country name is typed
  const countryFinal = form.country === "US" ? "US" : (form.country === "Other" && form.country_other.trim() ? form.country_other.trim() : "");
  const isUS = countryFinal === "US";

  // Phone: +1 fixed prefix for US (10 digits max), free entry incl. country code for others (16 max)
  function handlePhoneChange(raw: string) {
    if (isUS) {
      const d = raw.replace(/\D/g, "").slice(0, 10);
      setField("phone", d);
    } else {
      setField("phone", raw.replace(/[^+\d\s-]/g, "").slice(0, 16));
    }
  }
  const phoneDisplay = isUS
    ? (form.phone ? `+1 ${form.phone.replace(/\D/g, "").slice(0, 10).replace(/(\d{3})(\d{3})(\d{0,4})/, "($1) $2-$3")}` : "")
    : form.phone;
  const phoneForSave = isUS ? `+1${form.phone.replace(/\D/g, "").slice(0, 10)}` : form.phone.trim();
  const certOptions = useMemo(() => {
    const base = CERTS_BY_PROFESSION[form.profession] || BASE_CERTS;
    return Array.from(new Set([...base, ...getAdminExtras("ats_admin_certs")]));
  }, [form.profession]);
  const sourceOptions = useMemo(() => Array.from(new Set([...BASE_SOURCES, ...getAdminExtras("ats_admin_sources")])), []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // Compulsory: name, email, phone, profession, specialty, country, state, source, notes
    const missing: string[] = [];
    if (!form.first_name) missing.push("First name");
    if (!form.last_name) missing.push("Last name");
    if (!form.email) missing.push("Email");
    if (!phoneForSave.replace(/\D/g, "").slice(isUS ? 1 : 0).replace(/^0+/, "")) missing.push("Phone");
    if (!form.profession) missing.push("Profession");
    if (!form.specialty) missing.push("Specialty");
    if (!countryFinal) missing.push("Country");
    if (!form.state) missing.push("State");
    if (!form.source) missing.push("Source");
    if (form.source === "Referral" && !form.referral_name.trim()) missing.push("Referral name");
    if (form.source === "Other" && !form.source_other.trim()) missing.push("Source name");
    if (!form.notes.trim()) missing.push("Notes");
    if (missing.length) {
      toast.error(`Required: ${missing.join(", ")}`);
      return;
    }

    setSaving(true);
    try {
      const creatorName = user ? `${user.first_name} ${user.last_name}`.trim() : "Recruiter";
      const payload: Record<string, unknown> = {
        first_name: form.first_name,
        last_name: form.last_name,
        email: form.email,
        phone: phoneForSave,
        profession: form.profession,
        specialty: form.specialty,
        years_experience: form.years_experience ? parseInt(form.years_experience) : null,
        certificates: form.certificates,
        country: countryFinal,
        address: form.address || null,
        city: form.city || null,
        state: form.state,
        zipcode: form.zipcode || null,
        location: form.city ? `${form.city}, ${form.state}` : form.state,
        availability: form.availability.toLowerCase(),
        employment_status: form.employment_status || null,
        looking_for: form.looking_for || null,
        preferred_communication: form.preferred_communication || null,
        source: form.source === "Other" ? form.source_other.trim() : form.source,
        referral_name: form.source === "Referral" ? form.referral_name.trim() : null,
        notes: `Candidate added by ${creatorName}: ${form.notes.trim()}`,
        skills: form.certificates,
        // v48 — visibility picked at creation (manager: Everyone / Only my team)
        visibility: form.visibility,
      };
      const candidate = await apiFetch<Candidate>("/api/v1/candidates", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      // v48 — direct resume upload at creation time (the new upload option)
      if (form.resume_file) {
        try {
          await apiFetch(`/api/v1/candidates/${candidate.id}/upload-document`, {
            method: "POST",
            body: JSON.stringify({
              doc_type: "resume",
              file_name: form.resume_file.name,
              file_size: form.resume_file.size,
              content_type: form.resume_file.type || "application/pdf",
            }),
          });
          toast.success("Resume uploaded with the profile");
        } catch {
          toast.warning("Candidate saved — resume upload failed, add it from the profile");
        }
      }
      toast.success(form.visibility === "team_only"
        ? "Candidate created — visible to your team only"
        : "Candidate created — opening upload screen");
      // Save → straight to the candidate detail (documents upload) screen — no dialog
      navigate("candidate-detail", { id: candidate.id });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to create candidate");
    } finally {
      setSaving(false);
    }
  }

  const inputCls = "h-10 border-slate-200";

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate("candidates")}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Add Candidate</h2>
          <p className="text-sm text-muted-foreground">Create a new candidate profile — it goes straight into your funnel</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Identity — name + email (phone comes after location so country code is known) */}
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="pb-3"><CardTitle className="text-base">Identity</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="first_name">First name *</Label>
              <Input id="first_name" className={inputCls} value={form.first_name} onChange={(e) => setField("first_name", e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="last_name">Last name *</Label>
              <Input id="last_name" className={inputCls} value={form.last_name} onChange={(e) => setField("last_name", e.target.value)} required />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="email">Email *</Label>
              <Input id="email" type="email" className={inputCls} value={form.email} onChange={(e) => setField("email", e.target.value)} required />
            </div>
          </CardContent>
        </Card>

        {/* Location — country first, then address */}
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="pb-3"><CardTitle className="text-base">Location</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Country *</Label>
              <Select value={form.country} onValueChange={(v) => { setField("country", v); setField("phone", ""); }}>
                <SelectTrigger className="h-10 border-slate-200"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="US">US (default)</SelectItem>
                  <SelectItem value="Other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {form.country === "Other" && (
              <div className="space-y-2">
                <Label htmlFor="country_other">Type country *</Label>
                <Input
                  id="country_other" className={inputCls}
                  placeholder="e.g., Canada, India…"
                  value={form.country_other}
                  onChange={(e) => setField("country_other", e.target.value)}
                />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="address">Address {countryFinal ? "" : "(select country first)"}</Label>
              <Input id="address" className={inputCls} disabled={!countryFinal} value={form.address} onChange={(e) => setField("address", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="city">City {countryFinal ? "" : "(select country first)"}</Label>
              <Input id="city" className={inputCls} disabled={!countryFinal} value={form.city} onChange={(e) => setField("city", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>State * {countryFinal ? "" : "(select country first)"}</Label>
              {countryFinal === "US" ? (
                <Select value={form.state} onValueChange={(v) => setField("state", v)} disabled={!countryFinal}>
                  <SelectTrigger className="h-10 border-slate-200"><SelectValue placeholder="Select state" /></SelectTrigger>
                  <SelectContent className="max-h-60">
                    {US_STATES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              ) : (
                <Input className={inputCls} disabled={!countryFinal} placeholder="State / province" value={form.state} onChange={(e) => setField("state", e.target.value)} />
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="zipcode">Zip code {countryFinal ? "" : "(select country first)"}</Label>
              <Input id="zipcode" className={inputCls} disabled={!countryFinal} value={form.zipcode} onChange={(e) => setField("zipcode", e.target.value)} />
            </div>
          </CardContent>
        </Card>

        {/* Contact & Source — phone after country (code known), source simple */}
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="pb-3"><CardTitle className="text-base">Contact & Source</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="phone">Phone *</Label>
              {isUS ? (
                <div className="flex">
                  <span className="inline-flex h-10 items-center rounded-l-md border border-r-0 border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700">+1</span>
                  <Input
                    id="phone"
                    className={cn(inputCls, "rounded-l-none")}
                    placeholder="(555) 000-0000"
                    inputMode="numeric"
                    value={phoneDisplay ? phoneDisplay.replace("+1 ", "") : ""}
                    onChange={(e) => handlePhoneChange(e.target.value)}
                    required
                  />
                </div>
              ) : (
                <Input
                  id="phone" type="tel" className={inputCls}
                  placeholder={countryFinal ? "+country code + number" : "Select country first"}
                  disabled={!countryFinal}
                  value={form.phone}
                  onChange={(e) => handlePhoneChange(e.target.value)}
                  required
                />
              )}
            </div>
            <div className="space-y-2">
              <Label>Source *</Label>
              <Select value={form.source} onValueChange={(v) => setField("source", v)}>
                <SelectTrigger className="h-10 border-slate-200"><SelectValue placeholder="Select source" /></SelectTrigger>
                <SelectContent>
                  {sourceOptions.map((s) => <SelectItem key={s} value={s}>{s === "Other" ? "Other (type)" : s}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {form.source === "Referral" && (
              <div className="space-y-2">
                <Label htmlFor="referral_name">Referred by *</Label>
                <Input
                  id="referral_name" className={inputCls}
                  placeholder="Referrer name"
                  value={form.referral_name}
                  onChange={(e) => setField("referral_name", e.target.value)}
                />
              </div>
            )}
            {form.source === "Other" && (
              <div className="space-y-2">
                <Label htmlFor="source_other">Type source *</Label>
                <Input
                  id="source_other" className={inputCls}
                  placeholder="e.g., Facebook, Walk-in…"
                  value={form.source_other}
                  onChange={(e) => setField("source_other", e.target.value)}
                />
              </div>
            )}
          </CardContent>
        </Card>

        {/* Professional */}
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="pb-3"><CardTitle className="text-base">Professional</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Profession *</Label>
              <Select value={form.profession} onValueChange={(v) => { setField("profession", v); setField("specialty", ""); setField("certificates", []); }}>
                <SelectTrigger className="h-10 border-slate-200"><SelectValue placeholder="Select profession" /></SelectTrigger>
                <SelectContent>
                  {PROFESSIONS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Specialty *</Label>
              <Select value={form.specialty} onValueChange={(v) => setField("specialty", v)} disabled={!form.profession}>
                <SelectTrigger className="h-10 border-slate-200"><SelectValue placeholder={form.profession ? "Select specialty" : "Select profession first"} /></SelectTrigger>
                <SelectContent>
                  {(SPECIALTIES_BY_PROFESSION[form.profession] || []).map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="years_experience">Years of experience</Label>
              <Input id="years_experience" type="number" min="0" max="80" className={inputCls} value={form.years_experience} onChange={(e) => setField("years_experience", e.target.value)} />
            </div>
            <div className="md:col-span-2">
              <CertificatesPicker
                options={certOptions}
                selected={form.certificates}
                onChange={(v) => setField("certificates", v)}
                profession={form.profession}
              />
            </div>
          </CardContent>
        </Card>

        {/* Work preferences */}
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="pb-3"><CardTitle className="text-base">Work Preferences</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Availability</Label>
              <div className="flex gap-1.5">
                {AVAILABILITY_OPTIONS.map((a) => (
                  <button
                    key={a} type="button"
                    onClick={() => setField("availability", a)}
                    className={cn(
                      "rounded-md border px-3 py-2 text-sm font-medium transition-colors",
                      form.availability === a
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-slate-200 text-slate-600 hover:bg-slate-50",
                    )}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label>Employment status</Label>
              <Select value={form.employment_status} onValueChange={(v) => setField("employment_status", v)}>
                <SelectTrigger className="h-10 border-slate-200"><SelectValue placeholder="Select status" /></SelectTrigger>
                <SelectContent>
                  {EMPLOYMENT_STATUS_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Preferred communication</Label>
              <Select value={form.preferred_communication} onValueChange={(v) => setField("preferred_communication", v)}>
                <SelectTrigger className="h-10 border-slate-200"><SelectValue placeholder="Call / Text / Email" /></SelectTrigger>
                <SelectContent>
                  {PREFERRED_COMMUNICATION_OPTIONS.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Looking for</Label>
              <Select value={form.looking_for} onValueChange={(v) => setField("looking_for", v)}>
                <SelectTrigger className="h-10 border-slate-200"><SelectValue placeholder="Permanent / Travel / Per Diem" /></SelectTrigger>
                <SelectContent>
                  {LOOKING_FOR_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        {/* v48 — Resume upload right in the form (the new upload option) */}
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Upload className="h-4 w-4 text-emerald-600" /> Upload Resume (optional)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <label
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-lg border-2 border-dashed p-4 transition-colors",
                form.resume_file ? "border-emerald-300 bg-emerald-50/50" : "border-slate-200 bg-slate-50/50 hover:border-emerald-300 hover:bg-emerald-50/40"
              )}
            >
              <input
                type="file"
                accept=".pdf,.doc,.docx"
                className="sr-only"
                onChange={(e) => setField("resume_file", e.target.files?.[0] || null)}
              />
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white shadow-sm">
                {form.resume_file ? <Check className="h-5 w-5 text-emerald-600" /> : <Upload className="h-5 w-5 text-slate-400" />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-slate-800">
                  {form.resume_file ? form.resume_file.name : "Choose a resume file"}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {form.resume_file
                    ? `${(form.resume_file.size / 1024).toFixed(0)} KB — uploads when you save`
                    : "PDF or Word — attaches to the profile on save"}
                </span>
              </span>
              {form.resume_file && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="ml-auto text-slate-400 hover:text-red-600"
                  onClick={(e) => { e.preventDefault(); setField("resume_file", null); }}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </label>
          </CardContent>
        </Card>

        {/* v48 — Visibility (manager): who can see this candidate */}
        {isManager && (
          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-violet-600" /> Who can see this candidate? *
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid gap-2 sm:grid-cols-2">
                <label
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-all",
                    form.visibility === "everyone" ? "border-emerald-400 bg-emerald-50/60 ring-1 ring-emerald-200" : "border-slate-200 hover:border-slate-300"
                  )}
                  onClick={() => setField("visibility", "everyone")}
                >
                  <Check className={cn("mt-0.5 h-4 w-4 shrink-0", form.visibility === "everyone" ? "text-emerald-600" : "text-slate-300")} />
                  <span>
                    <span className="block text-sm font-semibold text-slate-800">Everyone</span>
                    <span className="block text-xs text-muted-foreground">Whole org — all recruiters can work this candidate</span>
                  </span>
                </label>
                <label
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-all",
                    form.visibility === "team_only" ? "border-violet-400 bg-violet-50/60 ring-1 ring-violet-200" : "border-slate-200 hover:border-slate-300"
                  )}
                  onClick={() => setField("visibility", "team_only")}
                >
                  <Check className={cn("mt-0.5 h-4 w-4 shrink-0", form.visibility === "team_only" ? "text-violet-600" : "text-slate-300")} />
                  <span>
                    <span className="block text-sm font-semibold text-slate-800">Only my team</span>
                    <span className="block text-xs text-muted-foreground">Only your team recruiters see this profile</span>
                  </span>
                </label>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Notes — compulsory */}
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="pb-3"><CardTitle className="text-base">Notes *</CardTitle></CardHeader>
          <CardContent>
            <Textarea
              placeholder="Write a note regarding candidate"
              value={form.notes}
              onChange={(e) => setField("notes", e.target.value)}
              rows={4}
              className="bg-slate-50/50"
              required
            />
          </CardContent>
        </Card>

        {/* Actions */}
        <div className="flex items-center justify-end gap-3">
          <Button variant="outline" type="button" onClick={() => navigate("candidates")}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving} className="bg-emerald-600 font-semibold text-white shadow-sm shadow-emerald-600/25 transition-all hover:bg-emerald-700 hover:shadow-md hover:shadow-emerald-600/30">
            {saving ? (
              <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</>
            ) : (
              <><Save className="mr-2 h-4 w-4" /> Save Candidate</>
            )}
          </Button>
        </div>
      </form>

    </div>
  );
}
