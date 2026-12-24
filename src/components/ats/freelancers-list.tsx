"use client";

// v172 — the freelancer unit: the external-recruiter bench pool.
// Self-contained list page in the same spirit as the stage lists — server
// pagination + status chips + search against /api/v1/freelancers, an Add
// dialog, and the per-row lifecycle menu (Activate / Pause / Offboard).
// Works against the real FastAPI router (production) AND the localStorage
// mock branch in api-client.ts (sandbox without a backend).

import { useCallback, useEffect, useRef, useState } from "react";
import { Mail, Phone, Plus, Search, UserPlus } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type FreelancerStatus = "active" | "paused" | "offboarded";

interface Freelancer {
  id: string;
  first_name: string;
  last_name: string;
  name: string;
  email: string | null;
  phone: string | null;
  discipline: string | null;
  location: string | null;
  city: string | null;
  state: string | null;
  hourly_rate: string | null;
  status: FreelancerStatus;
  notes: string | null;
  created_by_id: string | null;
  created_at: string | null;
  updated_at: string | null;
}

interface FreelancersResponse {
  items: Freelancer[];
  total: number;
  page: number;
  page_size: number;
  counts: Record<string, number>;
}

const STATUS_META: Record<FreelancerStatus, { label: string; badge: string; chip: string }> = {
  active: { label: "Active", badge: "bg-emerald-50 text-emerald-700 border-emerald-200", chip: "hover:bg-emerald-50" },
  paused: { label: "Paused", badge: "bg-amber-50 text-amber-700 border-amber-200", chip: "hover:bg-amber-50" },
  offboarded: { label: "Offboarded", badge: "bg-slate-100 text-slate-600 border-slate-200", chip: "hover:bg-slate-100" },
};

const STATUS_FILTERS: Array<{ key: "all" | FreelancerStatus; label: string }> = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "paused", label: "Paused" },
  { key: "offboarded", label: "Offboarded" },
];

const PAGE_SIZE = 25;

interface FormState {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  discipline: string;
  city: string;
  state: string;
  hourly_rate: string;
  notes: string;
}

const EMPTY_FORM: FormState = {
  first_name: "",
  last_name: "",
  email: "",
  phone: "",
  discipline: "",
  city: "",
  state: "",
  hourly_rate: "",
  notes: "",
};

export function FreelancersList() {
  const [rows, setRows] = useState<Freelancer[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<"all" | FreelancerStatus>("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Debounced search — the same 300ms rhythm the other lists use.
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE) });
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (debouncedSearch) params.set("q", debouncedSearch);
      const data = await apiFetch<FreelancersResponse>(`/api/v1/freelancers?${params.toString()}`);
      setRows(data.items || []);
      setCounts(data.counts || {});
      setTotal(data.total || 0);
    } catch (e: any) {
      setError(e?.message || "Could not load freelancers");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, debouncedSearch]);

  useEffect(() => {
    void load();
  }, [load]);

  const setStatusFor = async (row: Freelancer, status: FreelancerStatus) => {
    if (row.status === status) return;
    setBusyId(row.id);
    try {
      await apiFetch<Freelancer>(`/api/v1/freelancers/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await load();
    } catch (e: any) {
      setError(e?.message || "Status change failed");
    } finally {
      setBusyId(null);
    }
  };

  const submitNew = async () => {
    if (!form.first_name.trim() || !form.last_name.trim()) {
      setFormError("First and last name are required");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await apiFetch<Freelancer>("/api/v1/freelancers", {
        method: "POST",
        body: JSON.stringify(form),
      });
      setAddOpen(false);
      setForm(EMPTY_FORM);
      setPage(1);
      setStatusFilter("all");
      await load();
    } catch (e: any) {
      setFormError(e?.message || "Could not save the freelancer");
    } finally {
      setSaving(false);
    }
  };

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const chipCount = (key: "all" | FreelancerStatus) => counts?.[key] ?? 0;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Freelancers</h1>
          <p className="text-sm text-muted-foreground">
            External recruiters on your bench — add partners, keep their rate handy, offboard when done.
          </p>
        </div>
        <Button onClick={() => { setForm(EMPTY_FORM); setFormError(null); setAddOpen(true); }}>
          <Plus className="mr-1.5 h-4 w-4" />
          Add Freelancer
        </Button>
      </div>

      {/* Filter chips + search */}
      <div className="flex flex-wrap items-center gap-2">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => { setStatusFilter(f.key); setPage(1); }}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
              statusFilter === f.key
                ? "border-slate-900 bg-slate-900 text-white"
                : `border-slate-200 bg-white text-slate-600 ${STATUS_META[f.key as FreelancerStatus]?.chip || "hover:bg-slate-50"}`
            }`}
          >
            {f.label}
            <span className={`ml-1.5 ${statusFilter === f.key ? "text-slate-300" : "text-slate-400"}`}>
              {chipCount(f.key)}
            </span>
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, specialty…"
            className="pl-8"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <th className="px-4 py-3">Freelancer</th>
              <th className="px-4 py-3">Contact</th>
              <th className="hidden px-4 py-3 md:table-cell">Specialty</th>
              <th className="hidden px-4 py-3 lg:table-cell">Location</th>
              <th className="hidden px-4 py-3 lg:table-cell">Rate</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading &&
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={`sk-${i}`} className="border-b border-slate-100">
                  <td colSpan={7} className="px-4 py-3.5">
                    <Skeleton className="h-5 w-full" />
                  </td>
                </tr>
              ))}
            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-14 text-center">
                  <UserPlus className="mx-auto h-10 w-10 text-slate-300" />
                  <p className="mt-3 text-sm font-medium text-slate-600">
                    {debouncedSearch || statusFilter !== "all"
                      ? "No freelancers match this filter."
                      : "Your bench is empty — add the first freelance recruiter."}
                  </p>
                </td>
              </tr>
            )}
            {!loading &&
              rows.map((row) => (
                <tr key={row.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{row.name}</p>
                    {row.notes && (
                      <p className="mt-0.5 max-w-[22rem] truncate text-xs text-muted-foreground">{row.notes}</p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {row.email && (
                      <p className="flex items-center gap-1.5 text-slate-600">
                        <Mail className="h-3 w-3 shrink-0 text-slate-400" />{row.email}
                      </p>
                    )}
                    {row.phone && (
                      <p className="mt-0.5 flex items-center gap-1.5 text-slate-600">
                        <Phone className="h-3 w-3 shrink-0 text-slate-400" />{row.phone}
                      </p>
                    )}
                    {!row.email && !row.phone && <span className="text-slate-400">—</span>}
                  </td>
                  <td className="hidden px-4 py-3 text-slate-600 md:table-cell">{row.discipline || "—"}</td>
                  <td className="hidden px-4 py-3 text-slate-600 lg:table-cell">{row.location || "—"}</td>
                  <td className="hidden px-4 py-3 text-slate-600 lg:table-cell">
                    {row.hourly_rate ? `$${row.hourly_rate}/hr` : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant="outline" className={STATUS_META[row.status]?.badge}>
                      {STATUS_META[row.status]?.label || row.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="sm" disabled={busyId === row.id}>
                          {busyId === row.id ? "Saving…" : "Set status"}
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => void setStatusFor(row, "active")}>
                          Activate
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => void setStatusFor(row, "paused")}>
                          Pause
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-red-600 focus:text-red-600"
                          onClick={() => void setStatusFor(row, "offboarded")}
                        >
                          Offboard
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {pages > 1 && (
        <div className="flex items-center justify-between text-sm text-slate-600">
          <span>Page {page} of {pages} — {total} freelancer{total === 1 ? "" : "s"}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              Previous
            </Button>
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => Math.min(pages, p + 1))}>
              Next
            </Button>
          </div>
        </div>
      )}

      {/* Add dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Add Freelancer</DialogTitle>
            <DialogDescription>
              An external recruiter your agency works with — no login, just the partnership record.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="fl-first">First name *</Label>
                <Input id="fl-first" value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} placeholder="Freya" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fl-last">Last name *</Label>
                <Input id="fl-last" value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} placeholder="Fontenot" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="fl-email">Email</Label>
                <Input id="fl-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="freya@example.com" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fl-phone">Phone</Label>
                <Input id="fl-phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="555-0101" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="fl-discipline">Specialty</Label>
                <Input id="fl-discipline" value={form.discipline} onChange={(e) => setForm({ ...form, discipline: e.target.value })} placeholder="RN" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fl-city">City</Label>
                <Input id="fl-city" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Austin" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fl-state">State</Label>
                <Input id="fl-state" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} placeholder="TX" maxLength={4} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fl-rate">Hourly rate ($/hr)</Label>
              <Input id="fl-rate" value={form.hourly_rate} onChange={(e) => setForm({ ...form, hourly_rate: e.target.value })} placeholder="45" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fl-notes">Notes</Label>
              <Textarea id="fl-notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="ICU background, prefers night shifts…" rows={2} />
            </div>
            {formError && <p className="text-sm text-red-600">{formError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={() => void submitNew()} disabled={saving}>
              {saving ? "Saving…" : "Add Freelancer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
