"use client";

/**
 * v97 — ClientFormDialog — the ADD / EDIT client form shared by the admin
 * console's Clients page and the super admin's platform Clients page.
 *
 * Fields (per the user's spec):
 *  - Organization picker (super admin create only)
 *  - Client name*  (the official record name)
 *  - "Client name as shown in the job list" — the EXACT name the client goes
 *    by on the Jobs page / Excel sheets; jobs under this name attach here.
 *  - Website (the only detail field kept — industry/location were removed)
 *  - Status* (active · paused · archived — compulsory, defaults Active)
 *  - Contacts — optional repeater (name · role · email · phone)
 *  - Coversheet upload (create) — 2–3 pages form ONE coversheet; each file
 *    gets a "Make this default" tick; the whole set can be rewritten later
 *    from the client row.
 *
 * The parent owns the network call — onSubmit(values) is awaited; on a thrown
 * error the toast comes from the parent and the dialog stays open so nothing
 * the admin typed is lost.
 */

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { FileText, Loader2, Plus, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ClientFormContact {
  id?: string;
  name: string;
  role: string;
  email: string;
  phone: string;
}

/** One coversheet PAGE picked in the form (before upload). */
export interface ClientFormCover {
  id: string;
  file_name: string;
  data_url: string;
  is_default: boolean;
}

export interface ClientFormValues {
  org_id?: string;
  name: string;
  /** the exact client name used in the job list (empty → same as name) */
  job_list_name: string;
  website: string;
  /** v147 — the client's MSP fee % ("" = none → the deal-type default
   *  applies). Form state is a string; the submit normalizes it to a number
   *  or null. Lives on the CLIENT RECORD — the Deal Sheets calculator picks
   *  it up the moment the client is chosen. */
  msp_fee_pct: string | number | null;
  status: "active" | "paused" | "archived";
  contacts: ClientFormContact[];
  covers: ClientFormCover[];
}

const STATUS_OPTIONS: { value: ClientFormValues["status"]; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "paused", label: "Paused" },
  { value: "archived", label: "Archived" },
];

const emptyContact = (): ClientFormContact => ({ name: "", role: "", email: "", phone: "" });

/** Build a fresh form state from (partial) initial values. */
const seedFrom = (src?: Partial<ClientFormValues>): ClientFormValues => ({
  org_id: src?.org_id || "",
  name: src?.name || "",
  job_list_name: src?.job_list_name || "",
  website: src?.website || "",
  msp_fee_pct: src?.msp_fee_pct != null && src.msp_fee_pct !== "" ? String(src.msp_fee_pct) : "",
  status: src?.status || "active",
  contacts: src?.contacts?.length ? src.contacts.map((c) => ({ ...c })) : [emptyContact()],
  covers: src?.covers ? src.covers.map((c) => ({ ...c })) : [],
});

/** Read File objects picked for the coversheet into data-URL pages. */
async function filesToCovers(files: FileList | null): Promise<ClientFormCover[]> {
  if (!files || !files.length) return [];
  const out: ClientFormCover[] = [];
  for (const f of Array.from(files)) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(f);
    });
    out.push({ id: `c-${Date.now()}-${out.length}`, file_name: f.name, data_url: dataUrl, is_default: false });
  }
  return out;
}

export function ClientFormDialog({
  open,
  onOpenChange,
  mode,
  initial,
  orgs,
  onSubmit,
  busy,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  mode: "create" | "edit";
  /** prefilled values (edit mode / create defaults) */
  initial?: Partial<ClientFormValues>;
  /** when provided (super admin), an organization picker is shown for create */
  orgs?: { id: string; name: string }[];
  onSubmit: (values: ClientFormValues) => Promise<void> | void;
  busy?: boolean;
}) {
  const [values, setValues] = useState<ClientFormValues>(() => seedFrom(initial));
  const [errors, setErrors] = useState<{ name?: string; email?: string; covers?: string; msp?: string }>({});

  // Re-open → re-seed from the latest initial values. Done as the documented
  // "adjusting state during render" pattern (guarded by the prev-open chip)
  // instead of an effect — no cascading render, no stale effect deps.
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setValues(seedFrom(initial));
      setErrors({});
    }
  }

  const set = (patch: Partial<ClientFormValues>) => setValues((prev) => ({ ...prev, ...patch }));
  const setContact = (i: number, patch: Partial<ClientFormContact>) =>
    setValues((prev) => ({
      ...prev,
      contacts: prev.contacts.map((c, idx) => (idx === i ? { ...c, ...patch } : c)),
    }));

  /** Only one page can be the default — ticking one unticks the rest. */
  const makeDefault = (id: string) =>
    setValues((prev) => ({ ...prev, covers: prev.covers.map((c) => ({ ...c, is_default: c.id === id })) }));

  async function pickCovers(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = await filesToCovers(e.target.files);
    e.target.value = "";
    if (!picked.length) return;
    setValues((prev) => {
      const covers = [...prev.covers, ...picked].slice(0, 5);
      // first page ever added becomes the default automatically
      return { ...prev, covers: covers.some((c) => c.is_default) ? covers : covers.map((c, i) => ({ ...c, is_default: i === 0 })) };
    });
  }

  function validate(): boolean {
    const errs: { name?: string; email?: string; covers?: string; msp?: string } = {};
    if (!values.name.trim()) errs.name = "Client name is required";
    else if (values.name.trim().length < 2) errs.name = "Name is too short";
    if (!values.status) errs.name = "Status is required";
    // v147 — MSP fee: blank is fine (deal-type default), a typed value must be
    // a non-negative number
    const mspRaw = values.msp_fee_pct == null ? "" : String(values.msp_fee_pct).trim();
    if (mspRaw !== "" && (!Number.isFinite(Number(mspRaw)) || Number(mspRaw) < 0)) {
      errs.msp = "MSP fee must be a number (e.g. 2.5 for 2.5%) — or leave it blank";
    }
    const bad = values.contacts.find((c) => c.email.trim() && !/^\S+@\S+\.\S+$/.test(c.email.trim()));
    if (bad) errs.email = `Enter a valid email for contact "${bad.name || "unnamed"}"`;
    if (values.covers.length > 0 && !values.covers.some((c) => c.is_default)) errs.covers = "Tick which page is the default";
    setErrors(errs);
    return !errs.name && !errs.email && !errs.covers && !errs.msp;
  }

  async function submit() {
    if (!validate()) return;
    const mspRaw = values.msp_fee_pct == null ? "" : String(values.msp_fee_pct).trim();
    await onSubmit({
      ...values,
      name: values.name.trim(),
      job_list_name: values.job_list_name.trim(),
      // v147 — normalized for the record: "" → null (deal-type default)
      msp_fee_pct: mspRaw === "" ? null : Number(mspRaw),
      contacts: values.contacts.filter((c) => c.name.trim() || c.email.trim() || c.phone.trim()),
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{mode === "create" ? "Add client" : `Edit ${initial?.name || "client"}`}</DialogTitle>
          <DialogDescription>
            {mode === "create"
              ? "Create a client record — jobs, coversheets and submissions attach to this name."
              : "Rename cascades everywhere (jobs, coversheets, integrations keep pointing at this client)."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* organization (super admin create only) */}
          {orgs && mode === "create" && (
            <div className="space-y-1.5">
              <Label>Organization</Label>
              <Select value={values.org_id || undefined} onValueChange={(v) => set({ org_id: v })}>
                <SelectTrigger className="h-9"><SelectValue placeholder="Pick an organization" /></SelectTrigger>
                <SelectContent>
                  {orgs.map((o) => (
                    <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* name + the job-list name (replaces the old Client ID field) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Client name <span className="text-red-500">*</span></Label>
              <Input
                value={values.name}
                onChange={(e) => set({ name: e.target.value })}
                placeholder="e.g. Kaiser Permanente"
                className={cn("h-9", errors.name && "border-red-400 focus-visible:ring-red-200")}
              />
              {errors.name && <p className="text-[10px] font-medium text-red-600">{errors.name}</p>}
            </div>
            <div className="space-y-1.5">
              <Label>Client name as shown in the job list</Label>
              <Input
                value={values.job_list_name}
                onChange={(e) => set({ job_list_name: e.target.value })}
                placeholder="Exactly how it appears on jobs"
                className="h-9"
              />
            </div>
          </div>

          {/* website + the client's MSP fee (v147 — the fee lives HERE, on the
              client record; the Deal Sheets calculator reads it) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Website</Label>
              <Input value={values.website} onChange={(e) => set({ website: e.target.value })} placeholder="https://…" className="h-9" />
            </div>
            <div className="space-y-1.5">
              <Label>MSP fee % <span className="text-[10px] font-normal text-slate-400">(optional)</span></Label>
              <div className="relative">
                <Input
                  type="number"
                  step="0.5"
                  min={0}
                  value={values.msp_fee_pct == null ? "" : String(values.msp_fee_pct)}
                  onChange={(e) => set({ msp_fee_pct: e.target.value })}
                  placeholder="e.g. 2.5"
                  className={cn("h-9 pr-9", errors.msp && "border-red-400 focus-visible:ring-red-200")}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
              </div>
              {errors.msp ? (
                <p className="text-[10px] font-medium text-red-600">{errors.msp}</p>
              ) : (
                <p className="text-[10px] text-slate-500">Used by every deal sheet for this client — blank means the deal-type default applies.</p>
              )}
            </div>
          </div>

          {/* status — compulsory */}
          <div className="space-y-1.5">
            <Label>Status <span className="text-red-500">*</span></Label>
            <Select value={values.status} onValueChange={(v) => set({ status: v as ClientFormValues["status"] })}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((s) => (
                  <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[10px] text-slate-500">Paused / archived clients stay in the list but drop out of day-to-day work.</p>
          </div>

          {/* contacts — optional */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Contacts <span className="text-[10px] font-normal text-slate-400">(optional)</span></Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 border-slate-200 text-xs"
                onClick={() => set({ contacts: [...values.contacts, emptyContact()] })}
              >
                <Plus className="mr-1 h-3 w-3" /> Add contact
              </Button>
            </div>
            {errors.email && <p className="text-[10px] font-medium text-red-600">{errors.email}</p>}
            <div className="space-y-2">
              {values.contacts.map((c, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 rounded-lg border border-slate-100 bg-slate-50/40 p-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]">
                  <Input value={c.name} onChange={(e) => setContact(i, { name: e.target.value })} placeholder="Name" className="h-8 text-xs" />
                  <Input value={c.role} onChange={(e) => setContact(i, { role: e.target.value })} placeholder="Role" className="h-8 text-xs" />
                  <Input value={c.email} onChange={(e) => setContact(i, { email: e.target.value })} placeholder="Email" className="h-8 text-xs" />
                  <Input value={c.phone} onChange={(e) => setContact(i, { phone: e.target.value })} placeholder="Phone" className="h-8 text-xs" />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 text-slate-400 hover:text-red-600"
                    aria-label="Remove contact"
                    onClick={() =>
                      set({ contacts: values.contacts.length > 1 ? values.contacts.filter((_, idx) => idx !== i) : [emptyContact()] })
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </div>

          {/* coversheet upload (create mode — edit manages it from the client row) */}
          {mode === "create" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Coversheet <span className="text-[10px] font-normal text-slate-400">(optional)</span></Label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" /> Upload pages
                  <input type="file" accept=".pdf,.doc,.docx" multiple className="hidden" onChange={pickCovers} />
                </label>
              </div>
              {errors.covers && <p className="text-[10px] font-medium text-red-600">{errors.covers}</p>}
              {values.covers.length > 0 && (
                <div className="space-y-1.5">
                  {values.covers.map((c, i) => (
                    <div key={c.id} className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50/40 px-2.5 py-1.5">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-slate-700" title={c.file_name}>
                        Page {i + 1} · {c.file_name}
                      </span>
                      <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                        <Checkbox checked={c.is_default} onCheckedChange={() => makeDefault(c.id)} className="data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600" />
                        Make this default
                      </label>
                      <Button
                        type="button" variant="ghost" size="icon"
                        className="h-6 w-6 shrink-0 text-slate-400 hover:text-red-600"
                        aria-label="Remove page"
                        onClick={() =>
                          setValues((prev) => {
                            const covers = prev.covers.filter((x) => x.id !== c.id);
                            return { ...prev, covers: covers.some((x) => x.is_default) || !covers.length ? covers : covers.map((x, idx) => ({ ...x, is_default: idx === 0 })) };
                          })
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="mt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button
            className="bg-emerald-600 text-white hover:bg-emerald-700"
            onClick={submit}
            disabled={busy || (orgs && mode === "create" ? !values.org_id : false)}
          >
            {busy && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
            {mode === "create" ? "Create client" : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
