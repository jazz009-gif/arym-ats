"use client";

/**
 * v94 — ADMIN → CLIENTS (rebuilt: clients, VMS/MSP relationships & job sources)
 *
 * Product USP: "ARYM keeps client/VMS jobs fresh and up to date through the
 * fastest available ingestion method."
 *
 * UI principle (per spec): the Clients page stays CLEAN and COMPACT — no
 * dashboard-style summary cards. Collapsed client rows show only the
 * important information; expanding reveals client info, MSP info, cover
 * sheet, placement summary, job sources, sync health and source config.
 *
 * Sources (priority order — a client can have ANY combination simultaneously):
 *   1. API + Webhook              (event push — preferred)
 *   2. API + Polling              (5/7/10/15/30/60 min, default 7)
 *   3. Email Push / Subscription
 *   4. Email Polling
 *   5. VMS Portal Export          (morning XLSX/CSV/PDF — FULL SNAPSHOT)
 *   6. Manual Upload
 *   +  VMS Portal Login           (optional advanced fallback — secure session)
 *
 * AI cost control: mapping suggestions run ONCE (unknown structure only);
 * the admin confirms; the saved mapping then runs deterministically forever.
 *
 * Mock-first like every admin page: /api/v1/admin/clients-v2/* routes. This
 * component is ONLY rendered for the admin role (AdminClients wrapper in
 * admin-views.tsx) — recruiter/manager surfaces are untouched.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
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
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { format, formatDistanceToNow } from "date-fns";
import {
  AlertTriangle,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  FileCheck2,
  FileSpreadsheet,
  FolderTree,
  Globe,
  History,
  KeyRound,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  Zap,
} from "lucide-react";
// Ingestion engine — pure helpers + types (production-parity code path)
import {
  ADMIN_SOURCE_OPTIONS,
  MAPPING_TARGETS,
  POLLING_INTERVALS,
  PROVIDER_TEMPLATES,
  SOURCE_KIND_META,
  WEBHOOK_EVENT_OPTIONS,
  evaluateFormat,
  extractArray,
  flattenFields,
  normalizeRow,
  parseSpreadsheetFile,
  providerTemplate,
  suggestMapping,
  type AdminSourceOption,
  type FeedMode,
  type FieldMapping,
  type JobSource,
  type ProviderTemplateId,
  type SourceKind,
  type SourcePriority,
} from "@/lib/ingestion";

/* ------------------------------------------------------------------ */
/* Types (client mirrors of the API rows)                              */
/* ------------------------------------------------------------------ */

interface StaleFeedRow {
  source_id: string;
  source_label: string;
  last_feed: string | null;
  expected_frequency_hours: number;
  hours_overdue: number;
  jobs_potentially_stale: number;
}

interface ClientRow {
  id: string;
  name: string;
  relationship: "direct" | "vms" | "msp" | "vms_msp";
  external_client_id: string | null;
  msp_name: string | null;
  msp_fee_pct: number | null;
  notes: string | null;
  created_at: string;
  created_by: string | null;
  coversheet: { file_name: string; uploaded_at: string; uploaded_by: string } | null;
  jobs: number;
  open_jobs: number;
  submissions: number;
  placements: number;
  active_placements: number;
  last_placement_date: string | null;
  sources: JobSource[];
  source_count: number;
  connected_sources: number;
  feed_health: "healthy" | "delayed" | "failed" | null;
  stale_feeds: StaleFeedRow[];
  last_feed_at: string | null;
  last_error: string | null;
}

interface SourceEventRow {
  id: string;
  source_id: string;
  type: string;
  detail: string;
  external_job_id: string | null;
  created_at: string;
}

interface IngestRunRow {
  id: string;
  kind: "api_sync" | "webhook" | "email" | "file_upload";
  received_at: string;
  source_reference: string | null;
  status: string;
  mapping_version: number | null;
  parser_version: string;
  error: string | null;
  message: string;
  stats: Record<string, number>;
}

interface UploadPreviewRow {
  external_job_id: string;
  action: "new" | "update" | "unchanged" | "duplicate" | "invalid";
  changed_fields: string[];
  title: string | null;
  facility: string | null;
  status: string | null;
}

interface UploadPreview {
  rows_detected: number;
  valid: number;
  invalid: number;
  invalid_rows: { row: number; external_job_id: string | null; reason: string }[];
  duplicates_in_file: number;
  new_jobs: number;
  to_update: number;
  unchanged: number;
  jobs_to_close: number;
  detected_fields: string[];
  unmapped_fields: string[];
  preview: UploadPreviewRow[];
  fingerprint: string;
  format: { compatible: boolean; blocking: boolean; missing: string[] };
  feed_mode: string;
  mapping_source: "none" | "saved" | "format_changed" | "saved_partial";
  mapping_version: number | null;
}

const REL_META: Record<ClientRow["relationship"], { label: string; className: string }> = {
  direct: { label: "Direct client", className: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  vms: { label: "VMS", className: "border-sky-200 bg-sky-50 text-sky-700" },
  msp: { label: "MSP", className: "border-violet-200 bg-violet-50 text-violet-700" },
  vms_msp: { label: "VMS + MSP", className: "border-indigo-200 bg-indigo-50 text-indigo-700" },
};

const HEALTH_META: Record<string, { dot: string; label: string; text: string }> = {
  healthy: { dot: "bg-emerald-500", label: "Healthy", text: "text-emerald-600" },
  delayed: { dot: "bg-amber-500", label: "Delayed", text: "text-amber-600" },
  failed: { dot: "bg-red-500", label: "Failed", text: "text-red-600" },
  pending: { dot: "bg-slate-300", label: "Awaiting first sync", text: "text-slate-500" },
  disconnected: { dot: "bg-slate-300", label: "Disconnected", text: "text-slate-400" },
};

const KIND_ICONS: Record<string, React.ElementType> = {
  zap: Zap,
  refresh: RefreshCw,
  mail: Mail,
  file: FileSpreadsheet,
  upload: Upload,
  globe: Globe,
};

const timeAgo = (iso: string | null | undefined) =>
  iso ? formatDistanceToNow(new Date(iso), { addSuffix: true }) : "—";

const timeShort = (iso: string | null | undefined) =>
  iso ? format(new Date(iso), "MMM d, h:mm a") : "—";

function SourceKindChip({ kind }: { kind: SourceKind }) {
  const meta = SOURCE_KIND_META[kind];
  const Icon = KIND_ICONS[meta.icon] || Zap;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
      <Icon className="h-3 w-3" />
      {meta.label}
    </span>
  );
}

function PriorityChip({ priority }: { priority: SourcePriority }) {
  const cls =
    priority === "primary"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : priority === "secondary"
        ? "border-sky-200 bg-sky-50 text-sky-700"
        : "border-slate-200 bg-slate-50 text-slate-500";
  return (
    <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize", cls)}>
      {priority}
    </span>
  );
}

function HealthDot({ health, withLabel = true }: { health: string | null; withLabel?: boolean }) {
  const meta = HEALTH_META[health || "disconnected"] || HEALTH_META.disconnected;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("h-2 w-2 shrink-0 rounded-full", meta.dot)} />
      {withLabel && <span className={cn("text-xs font-semibold", meta.text)}>{meta.label}</span>}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Main page                                                           */
/* ------------------------------------------------------------------ */

export function AdminClientsV2() {
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editClient, setEditClient] = useState<ClientRow | null>(null);
  const [wizardFor, setWizardFor] = useState<ClientRow | null>(null);
  const [uploadFor, setUploadFor] = useState<JobSource | null>(null);
  const [simFor, setSimFor] = useState<JobSource | null>(null);
  const [portalFor, setPortalFor] = useState<JobSource | null>(null);
  // v94.1 — “Map fields” opens the EDITABLE mapping editor (sample → suggest →
  // confirm). File sources map inside the upload dialog instead.
  const [mappingFor, setMappingFor] = useState<JobSource | null>(null);
  const [eventsFor, setEventsFor] = useState<JobSource | null>(null);
  const [runsFor, setRunsFor] = useState<JobSource | null>(null);
  const [busySource, setBusySource] = useState<string | null>(null);
  const [workerNote, setWorkerNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const rows = await apiFetch<ClientRow[]>("/api/v1/admin/clients-v2");
      setClients(rows);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load clients");
    } finally {
      setLoading(false);
    }
  }, []);

  // Sandbox scheduler pass — the centralized worker finds every due
  // integration (next_sync_at) and processes only those, all clients, one pass.
  const workerTick = useCallback(async () => {
    try {
      const r = await apiFetch<{ ran: number }>("/api/v1/admin/clients-v2/scheduler-tick", { method: "POST" });
      if (r?.ran) {
        setWorkerNote(`${r.ran} scheduled sync${r.ran === 1 ? "" : "s"} ran automatically`);
        await load();
      }
    } catch { /* not signed in yet */ }
  }, [load]);

  useEffect(() => {
    load();
    workerTick();
    const t = setInterval(workerTick, 60000);
    return () => clearInterval(t);
  }, [load, workerTick]);

  async function runSync(s: JobSource) {
    setBusySource(s.id);
    try {
      const r = await apiFetch<{ ok?: boolean; message?: string; needs_mapping?: boolean; schema_changed?: boolean; awaiting_file?: boolean }>(
        `/api/v1/admin/clients-v2/sources/${s.id}/sync`, { method: "POST" },
      );
      if (r?.needs_mapping) {
        toast.message("Mapping needed", { description: "Confirm the field-mapping for this source first." });
        setMappingFor(s);
      } else if (r?.schema_changed) {
        toast.error(r.message || "API schema changed. Review field mapping.");
        setMappingFor(s);
      } else if (r?.awaiting_file) {
        toast.message("File expected", { description: r.message });
        setUploadFor(s);
      } else if (r?.ok) {
        toast.success(r.message || "Sync complete");
      } else if (r?.message) {
        toast.message(r.message);
      }
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Sync failed");
    } finally {
      setBusySource(null);
    }
  }

  async function removeSource(s: JobSource) {
    if (!window.confirm(`Remove "${s.label}"? Existing jobs stay untouched.`)) return;
    setBusySource(s.id);
    try {
      await apiFetch("/api/v1/admin/clients-v2/sources", { method: "DELETE", body: JSON.stringify({ id: s.id }) });
      toast.success("Source removed — existing jobs are untouched");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove source");
    } finally {
      setBusySource(null);
    }
  }

  async function toggleSource(s: JobSource, enabled: boolean) {
    setBusySource(s.id);
    try {
      await apiFetch("/api/v1/admin/clients-v2/sources", { method: "PATCH", body: JSON.stringify({ id: s.id, enabled }) });
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update source");
    } finally {
      setBusySource(null);
    }
  }

  async function deleteClient(c: ClientRow) {
    if (!window.confirm(`Remove client ${c.name}? Existing jobs (${c.jobs}) are NOT deleted.`)) return;
    try {
      await apiFetch("/api/v1/admin/clients-v2", { method: "DELETE", body: JSON.stringify({ id: c.id }) });
      toast.success(`${c.name} removed`);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove client");
    }
  }

  const totalSources = clients.reduce((n, c) => n + c.source_count, 0);
  const attention = clients.filter((c) => c.feed_health === "failed" || c.stale_feeds.length).length;

  return (
    <div>
      {/* Compact header row — deliberately NOT a stats-card strip */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Clients</h1>
          <p className="text-sm text-muted-foreground">
            {clients.length} client{clients.length === 1 ? "" : "s"} · {totalSources} job source{totalSources === 1 ? "" : "s"} · feeds auto-refresh by priority
            {attention > 0 && <span className="ml-2 inline-flex items-center gap-1 font-semibold text-amber-600"><AlertTriangle className="h-3.5 w-3.5" />{attention} need{attention === 1 ? "s" : ""} attention</span>}
          </p>
        </div>
        {workerNote && (
          <span className="flex items-center gap-1.5 rounded-full bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-500" title="Centralized worker pass — one process for all clients">
            <RefreshCw className="h-3 w-3" />{workerNote}
          </span>
        )}
        <Button onClick={() => setAddOpen(true)} className="bg-slate-900 text-white hover:bg-slate-800">
          <Plus className="mr-2 h-4 w-4" />Add client
        </Button>
      </div>

      <Card className="border-slate-200/80">
        <CardContent className="p-0">
          {loading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {clients.map((c) => {
                const open = expandedId === c.id;
                return (
                  <div key={c.id}>
                    {/* ---- collapsed row: the only thing shown by default ---- */}
                    <button
                      onClick={() => setExpandedId(open ? null : c.id)}
                      className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left transition-colors hover:bg-slate-50/70"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-[11px] font-bold text-slate-700">
                        {c.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-[180px] flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-semibold text-slate-900">{c.name}</p>
                          <span className={cn("rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide", REL_META[c.relationship].className)}>
                            {REL_META[c.relationship].label}
                          </span>
                        </div>
                        <p className="font-mono text-[10px] text-muted-foreground" title="Internal ARYM client reference">ref #{c.external_client_id}</p>
                      </div>
                      <div className="hidden min-w-[110px] md:block">
                        {c.msp_name || c.msp_fee_pct !== null ? (
                          <>
                            <p className="text-xs font-semibold text-slate-700">{c.msp_name || "MSP"}</p>
                            <p className="text-[10px] text-muted-foreground">MSP fee {c.msp_fee_pct ?? "—"}%</p>
                          </>
                        ) : (
                          <p className="text-[10px] text-slate-400">No MSP</p>
                        )}
                      </div>
                      <div className="hidden min-w-[130px] md:block">
                        {c.source_count ? (
                          <>
                            <HealthDot health={c.feed_health} />
                            <p className="text-[10px] text-muted-foreground">{c.connected_sources}/{c.source_count} sources connected</p>
                          </>
                        ) : (
                          <p className="text-[10px] text-slate-400">No job sources yet</p>
                        )}
                      </div>
                      <div className="flex min-w-[190px] items-center justify-end gap-4 text-right md:justify-start">
                        <div><p className="text-sm font-bold text-slate-900">{c.jobs}</p><p className="text-[9px] uppercase tracking-wide text-slate-400">Jobs</p></div>
                        <div><p className="text-sm font-bold text-slate-900">{c.open_jobs}</p><p className="text-[9px] uppercase tracking-wide text-slate-400">Open</p></div>
                        <div><p className="text-sm font-bold text-emerald-700">{c.active_placements}</p><p className="text-[9px] uppercase tracking-wide text-slate-400">On assign.</p></div>
                        <div className="hidden lg:block"><p className="text-xs font-semibold text-slate-700">{c.last_placement_date ? format(new Date(c.last_placement_date), "MMM d") : "—"}</p><p className="text-[9px] uppercase tracking-wide text-slate-400">Last plac.</p></div>
                      </div>
                      {open ? <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />}
                    </button>

                    {/* ---- expanded: client info · MSP · coversheet · placements · sources · health ---- */}
                    {open && (
                      <ExpandedClient
                        client={c}
                        onAddSource={() => setWizardFor(c)}
                        onEdit={() => setEditClient(c)}
                        onDelete={() => deleteClient(c)}
                        onUpload={(s) => setUploadFor(s)}
                        onSimulate={(s) => setSimFor(s)}
                        onPortal={(s) => setPortalFor(s)}
                        onMapping={(s) => (s.kind.startsWith("api") ? setMappingFor(s) : setUploadFor(s))}
                        onEvents={(s) => setEventsFor(s)}
                        onRuns={(s) => setRunsFor(s)}
                        onSync={runSync}
                        onToggle={toggleSource}
                        onRemove={removeSource}
                        busySource={busySource}
                        onChanged={load}
                      />
                    )}
                  </div>
                );
              })}
              {!clients.length && (
                <p className="py-10 text-center text-sm text-muted-foreground">No clients yet — add your first client to start ingesting jobs</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <AddClientDialog open={addOpen} onOpenChange={setAddOpen} onSaved={load} />
      {editClient && <AddClientDialog open editClient={editClient} onOpenChange={(o) => !o && setEditClient(null)} onSaved={load} />}
      {wizardFor && <SourceWizard client={wizardFor} onOpenChange={(o) => !o && setWizardFor(null)} onSaved={load} />}
      {uploadFor && <UploadDialog source={uploadFor} onOpenChange={(o) => !o && setUploadFor(null)} onSaved={load} />}
      {simFor && <SimulateDialog source={simFor} onOpenChange={(o) => !o && setSimFor(null)} onDone={load} />}
      {portalFor && <OpenVmsDialog source={portalFor} onOpenChange={(o) => !o && setPortalFor(null)} />}
      {mappingFor && (
        <WizardMappingStep
          created={mappingFor}
          onDone={() => { setMappingFor(null); load(); }}
          onOpenChange={(o) => !o && setMappingFor(null)}
        />
      )}
      {eventsFor && <EventsDialog source={eventsFor} onOpenChange={(o) => !o && setEventsFor(null)} />}
      {runsFor && <RunsDialog source={runsFor} onOpenChange={(o) => !o && setRunsFor(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Expanded client panel                                               */
/* ------------------------------------------------------------------ */

function ExpandedClient({
  client: c, onAddSource, onEdit, onDelete, onUpload, onSimulate, onPortal, onMapping, onEvents, onRuns, onSync, onToggle, onRemove, busySource, onChanged,
}: {
  client: ClientRow;
  onAddSource: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onUpload: (s: JobSource) => void;
  onSimulate: (s: JobSource) => void;
  onPortal: (s: JobSource) => void;
  onMapping: (s: JobSource) => void;
  onEvents: (s: JobSource) => void;
  onRuns: (s: JobSource) => void;
  onSync: (s: JobSource) => Promise<void>;
  onToggle: (s: JobSource, v: boolean) => Promise<void>;
  onRemove: (s: JobSource) => Promise<void>;
  busySource: string | null;
  onChanged: () => Promise<void>;
}) {
  const [coverBusy, setCoverBusy] = useState(false);
  const coverRef = useRef<HTMLInputElement>(null);

  async function uploadCover(file: File | undefined) {
    if (!file) return;
    setCoverBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      await apiFetch("/api/v1/admin/clients-v2/coversheet", { method: "POST", body: JSON.stringify({ client_name: c.name, file_name: file.name, data_url: dataUrl.slice(0, 200000) }) });
      toast.success("Cover sheet attached");
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setCoverBusy(false);
      if (coverRef.current) coverRef.current.value = "";
    }
  }

  const infoBlocks = [
    {
      label: "Client",
      lines: [
        REL_META[c.relationship].label,
        `Client ref: ${c.external_client_id || "—"}`,
        `Added ${format(new Date(c.created_at), "MMM d, yyyy")}${c.created_by ? ` by ${c.created_by}` : ""}`,
      ],
    },
    {
      label: "MSP",
      lines: c.msp_name || c.msp_fee_pct !== null
        ? [`MSP: ${c.msp_name || "—"}`, `MSP fee: ${c.msp_fee_pct ?? "—"}%`, "Used in every deal sheet for this client's jobs"]
        : ["No MSP on this relationship", "MSP fee is set on the client record", "Har client ka fee alag hota hai — edit to set it"],
    },
    {
      label: "Cover sheet",
      lines: c.coversheet
        ? [c.coversheet.file_name, `Uploaded ${format(new Date(c.coversheet.uploaded_at), "MMM d")} · ${c.coversheet.uploaded_by.split("@")[0]}`, "Attached to every submission for this client"]
        : ["No coversheet — auto-generated at submit", "Attach the client's own form (PDF/image)", "Managers see it in their submit flow"],
    },
    {
      label: "Placements",
      lines: [
        `${c.active_placements} active · ${c.placements} total`,
        `Last placement: ${c.last_placement_date ? format(new Date(c.last_placement_date), "MMM d, yyyy") : "—"}`,
        `${c.submissions} active submission${c.submissions === 1 ? "" : "s"} in pipeline`,
      ],
    },
  ];

  return (
    <div className="border-t border-slate-100 bg-slate-50/40 px-4 py-4">
      {/* info blocks */}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {infoBlocks.map((b) => (
          <div key={b.label} className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{b.label}</p>
            <p className="mt-1 truncate text-[13px] font-semibold text-slate-900" title={b.lines[0]}>{b.lines[0]}</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">{b.lines[1]}</p>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground" title={b.lines[2]}>{b.lines[2]}</p>
            {b.label === "Cover sheet" && (
              <>
                <input ref={coverRef} type="file" className="hidden" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" onChange={(e) => uploadCover(e.target.files?.[0])} />
                <Button size="sm" variant="outline" className="mt-2 h-7 text-[11px]" disabled={coverBusy} onClick={() => coverRef.current?.click()}>
                  {coverBusy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Upload className="mr-1 h-3 w-3" />}
                  {c.coversheet ? "Replace" : "Attach"}
                </Button>
              </>
            )}
          </div>
        ))}
      </div>

      {/* sync health + client actions */}
      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
        <ShieldCheck className="h-4 w-4 text-slate-400" />
        <span className="text-xs font-semibold text-slate-700">Sync health:</span>
        {c.source_count ? (
          <>
            <HealthDot health={c.feed_health} />
            <span className="text-[11px] text-muted-foreground">last feed {timeAgo(c.last_feed_at)}</span>
            {c.stale_feeds.map((f) => (
              <span key={f.source_id} className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700" title={`Last feed ${timeShort(f.last_feed)} · expected every ${f.expected_frequency_hours}h · ${f.jobs_potentially_stale} jobs potentially stale`}>
                <AlertTriangle className="h-3 w-3" />
                {f.source_label}: feed overdue by {f.hours_overdue}h
              </span>
            ))}
            {c.last_error && <span className="truncate text-[11px] text-red-500" title={c.last_error}>Last error: {c.last_error}</span>}
          </>
        ) : (
          <span className="text-[11px] text-muted-foreground">No sources yet — add a job source to keep this client's jobs fresh</span>
        )}
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={onEdit}>Edit client</Button>
          <Button size="sm" variant="outline" className="h-7 text-[11px] text-red-500 hover:bg-red-50 hover:text-red-600" onClick={onDelete}>Remove</Button>
        </div>
      </div>

      {/* job sources */}
      <div className="mt-4 flex items-center justify-between">
        <p className="flex items-center gap-1.5 text-[13px] font-bold text-slate-900">
          <FolderTree className="h-4 w-4 text-slate-400" />Job sources
          <span className="text-[11px] font-normal text-muted-foreground">— fastest method wins; multiple can run at once</span>
        </p>
        <Button size="sm" onClick={onAddSource} className="h-8 bg-emerald-600 text-[11px] text-white hover:bg-emerald-700">
          <Plus className="mr-1 h-3.5 w-3.5" />Add job source
        </Button>
      </div>

      <div className="mt-2 space-y-2">
        {c.sources.length === 0 && (
          <p className="rounded-xl border border-dashed border-slate-200 bg-white px-3 py-4 text-center text-xs text-muted-foreground">
            No job sources — jobs for this client arrive only when added manually
          </p>
        )}
        {c.sources.map((s) => {
          const meta = SOURCE_KIND_META[s.kind];
          const Icon = KIND_ICONS[meta.icon] || Zap;
          const isFileKind = s.kind === "portal_export" || s.kind === "manual_upload" || s.kind === "file_feed";
          const stale = c.stale_feeds.find((f) => f.source_id === s.id);
          return (
            <div key={s.id} className={cn("rounded-xl border bg-white p-3", !s.enabled && "opacity-60")}>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100">
                  <Icon className="h-4 w-4 text-slate-600" />
                </div>
                <div className="min-w-[170px] flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-[13px] font-bold text-slate-900">{s.label}</p>
                    <SourceKindChip kind={s.kind} />
                    <PriorityChip priority={s.priority} />
                    <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-semibold", s.feed_mode === "full_snapshot" ? "border-violet-200 bg-violet-50 text-violet-700" : "border-slate-200 bg-slate-50 text-slate-500")}>
                      {s.feed_mode === "full_snapshot" ? "Full snapshot" : "Incremental"}
                    </span>
                    {s.mapping_confirmed_at && (
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700" title={`Mapping saved ${timeShort(s.mapping_confirmed_at)} — syncs run deterministically, no AI calls`}>
                        Mapping saved{s.mapping_versions?.length ? ` · v${s.mapping_versions[s.mapping_versions.length - 1].version}` : ""}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {s.kind === "api_polling" || s.kind === "email_polling"
                      ? `Polls every ${s.polling_interval_min} min · `
                      : s.kind === "api_webhook"
                        ? "Provider pushes events · "
                        : isFileKind
                          ? `Expected every ${s.expected_frequency_hours || 24}h · `
                          : ""}
                    Added {timeAgo(s.created_at)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <HealthDot health={s.health} />
                  <Switch checked={s.enabled} onCheckedChange={(v) => onToggle(s, v)} disabled={busySource === s.id} aria-label={`Toggle ${s.label}`} />
                </div>
              </div>

              {/* health detail line */}
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-2 text-[11px] text-muted-foreground">
                <span>Last sync: <b className="text-slate-700">{timeAgo(s.last_successful_sync)}</b></span>
                <span>Attempted: <b className="text-slate-700">{timeAgo(s.last_attempted_sync)}</b></span>
                {s.next_sync_at && <span>Next: <b className="text-slate-700">{timeAgo(s.next_sync_at)}</b></span>}
                <span className="text-emerald-600">+{s.jobs_added} new</span>
                <span className="text-sky-600">~{s.jobs_updated} updated</span>
                <span className="text-slate-500">−{s.jobs_closed} closed</span>
              </div>
              {s.last_error && <p className="mt-1 text-[11px] font-medium text-red-500">{s.last_error}{s.error_count ? ` — ${s.error_count} consecutive error${s.error_count === 1 ? "" : "s"}` : ""}</p>}
              {!s.last_error && s.last_event && <p className="mt-1 truncate text-[11px] text-slate-500" title={s.last_event}>{s.last_event}</p>}
              {stale && (
                <p className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] font-semibold text-amber-700">
                  <Clock className="h-3.5 w-3.5" />
                  Job feed is overdue — last {timeShort(stale.last_feed)}, expected every {stale.expected_frequency_hours}h ({stale.hours_overdue}h overdue), {stale.jobs_potentially_stale} jobs potentially stale
                </p>
              )}

              {/* actions */}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {(s.kind === "api_polling" || s.kind === "email_polling") && (
                  <Button size="sm" variant="outline" className="h-7 text-[11px]" disabled={busySource === s.id} onClick={() => onSync(s)}>
                    {busySource === s.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <RefreshCw className="mr-1 h-3 w-3" />}Sync now
                  </Button>
                )}
                {s.kind === "api_webhook" && (
                  <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => onSimulate(s)}>
                    <Zap className="mr-1 h-3 w-3" />Simulate event
                  </Button>
                )}
                {s.kind.startsWith("email") && (
                  <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => onSimulate(s)}>
                    <Mail className="mr-1 h-3 w-3" />Simulate email
                  </Button>
                )}
                {isFileKind && (
                  <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => onUpload(s)}>
                    <Upload className="mr-1 h-3 w-3" />Upload file
                  </Button>
                )}
                {s.kind === "portal_login" && (
                  <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => onPortal(s)}>
                    <Globe className="mr-1 h-3 w-3" />Open VMS
                  </Button>
                )}
                {(s.kind.startsWith("api") || isFileKind) && (
                  <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => (s.kind.startsWith("api") ? onMapping(s) : onUpload(s))}>
                    <KeyRound className="mr-1 h-3 w-3" />{s.field_mapping ? "Field mapping" : "Map fields"}
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => onEvents(s)}>
                  <History className="mr-1 h-3 w-3" />Events
                </Button>
                <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => onRuns(s)}>
                  <FileCheck2 className="mr-1 h-3 w-3" />Runs
                </Button>
                <Button size="sm" variant="ghost" className="ml-auto h-7 text-[11px] text-red-500 hover:bg-red-50 hover:text-red-600" disabled={busySource === s.id} onClick={() => onRemove(s)}>
                  <Trash2 className="mr-1 h-3 w-3" />Remove
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Add / edit client dialog — MSP fee is REQUIRED (per-client rate)    */
/* ------------------------------------------------------------------ */

function AddClientDialog({
  open, onOpenChange, onSaved, editClient,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSaved: () => Promise<void>;
  editClient?: ClientRow | null;
}) {
  const [name, setName] = useState(editClient?.name || "");
  const [relationship, setRelationship] = useState<ClientRow["relationship"]>(editClient?.relationship || "direct");
  const [externalId, setExternalId] = useState(editClient?.external_client_id || "");
  const [mspName, setMspName] = useState(editClient?.msp_name || "");
  const [fee, setFee] = useState(editClient?.msp_fee_pct !== null && editClient?.msp_fee_pct !== undefined ? String(editClient.msp_fee_pct) : "");
  const [notes, setNotes] = useState(editClient?.notes || "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && editClient) {
      setName(editClient.name);
      setRelationship(editClient.relationship);
      setExternalId(editClient.external_client_id || "");
      setMspName(editClient.msp_name || "");
      setFee(editClient.msp_fee_pct !== null ? String(editClient.msp_fee_pct) : "");
      setNotes(editClient.notes || "");
    }
  }, [open, editClient]);

  const needsMspName = relationship === "msp" || relationship === "vms_msp";

  async function submit() {
    const feeNum = parseFloat(fee);
    if (!name.trim()) return toast.error("Client name is required");
    if (isNaN(feeNum) || feeNum < 0) return toast.error("MSP fee % is required — every client has its own rate (e.g. 3 for 3%)");
    setSaving(true);
    try {
      if (editClient) {
        await apiFetch("/api/v1/admin/clients-v2", {
          method: "PATCH",
          body: JSON.stringify({ id: editClient.id, name: name.trim(), relationship, external_client_id: externalId.trim(), msp_name: mspName.trim(), msp_fee_pct: feeNum, notes: notes.trim() }),
        });
        toast.success(`${name.trim()} updated`);
      } else {
        await apiFetch("/api/v1/admin/clients-v2", {
          method: "POST",
          body: JSON.stringify({ name: name.trim(), relationship, external_client_id: externalId.trim(), msp_name: mspName.trim(), msp_fee_pct: feeNum, notes: notes.trim() }),
        });
        toast.success(`${name.trim()} added — MSP fee ${feeNum}%`);
      }
      onOpenChange(false);
      await onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save client");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editClient ? "Edit client" : "Add client"}</DialogTitle>
          <DialogDescription>
            {editClient ? "Update the client record, MSP details and fee." : "Direct client, VMS, MSP or VMS+MSP. The MSP fee % is per client and is used in every deal sheet for this client's jobs."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-1">
          <div className="space-y-1.5">
            <Label className="text-[13px]">Client name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. HWL" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[13px]">Relationship</Label>
              <Select value={relationship} onValueChange={(v) => setRelationship(v as ClientRow["relationship"])}>
                <SelectTrigger className="h-9 text-[13px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="direct">Direct client</SelectItem>
                  <SelectItem value="vms">Client using a VMS</SelectItem>
                  <SelectItem value="msp">Client with an MSP</SelectItem>
                  <SelectItem value="vms_msp">VMS + MSP</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[13px]">Client reference <span className="text-slate-400">(internal, optional)</span></Label>
              <Input value={externalId} onChange={(e) => setExternalId(e.target.value)} placeholder="e.g. 1417829" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className={cn("text-[13px]", needsMspName && "after:content-['*'] after:text-red-500")}>MSP name</Label>
              <Input value={mspName} onChange={(e) => setMspName(e.target.value)} placeholder={needsMspName ? "e.g. Medefis" : "e.g. (none)"} className="text-[13px]" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[13px] after:content-['*'] after:text-red-500">MSP fee %</Label>
              <Input type="number" step="0.1" min="0" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="e.g. 3" className="text-[13px]" />
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">Every client has its own MSP fee — it is applied to every deal sheet calculation for this client's jobs.</p>
          {!editClient && (
            <div className="space-y-1.5">
              <Label className="text-[13px]">Notes <span className="text-slate-400">(optional)</span></Label>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything the team should know" />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={saving || !name.trim() || fee === ""} className="bg-slate-900 text-white hover:bg-slate-800">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{editClient ? "Save changes" : "Add client"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Add job source wizard — GENERIC, source-based (§3)                  */
/* The admin answers ONE question: "How do you receive jobs from this   */
/* client?" — API / Email / File·Feed / Portal Export / Manual Upload.  */
/* Technical kinds, provider presets and JSON paths stay behind the     */
/* scenes (provider presets under "Advanced").                          */
/* ------------------------------------------------------------------ */

const OPTION_ICONS: Record<string, React.ElementType> = KIND_ICONS;

function SourceWizard({ client, onOpenChange, onSaved }: { client: ClientRow; onOpenChange: (o: boolean) => void; onSaved: () => Promise<void> }) {
  const [step, setStep] = useState(1);
  const [option, setOption] = useState<AdminSourceOption | null>(null);
  const [kind, setKind] = useState<SourceKind | null>(null);
  const [provider, setProvider] = useState<ProviderTemplateId>("generic_rest");
  const [endpoint, setEndpoint] = useState("");
  const [authMethod, setAuthMethod] = useState("api_key");
  const [apiKey, setApiKey] = useState("");
  const [bearerToken, setBearerToken] = useState("");
  const [oauthId, setOauthId] = useState("");
  const [oauthSecret, setOauthSecret] = useState("");
  const [basicUser, setBasicUser] = useState("");
  const [basicPass, setBasicPass] = useState("");
  const [interval, setIntervalMin] = useState(7);
  const [mailbox, setMailbox] = useState("");
  const [senders, setSenders] = useState("");
  const [feedMode, setFeedMode] = useState<FeedMode>("full_snapshot");
  const [frequency, setFrequency] = useState(24);
  const [portalUrl, setPortalUrl] = useState("");
  const [portalUser, setPortalUser] = useState("");
  const [portalPass, setPortalPass] = useState("");
  const [mfa, setMfa] = useState("none");
  const [label, setLabel] = useState("");
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<JobSource | null>(null);
  const [initResult, setInitResult] = useState<string | null>(null);

  const tpl = providerTemplate(provider);
  const isApi = kind === "api_webhook" || kind === "api_polling";
  const isEmail = kind === "email_push" || kind === "email_polling";
  const isFile = kind === "portal_export" || kind === "manual_upload" || kind === "file_feed";
  const isPortal = kind === "portal_login";
  const needsSubChoice = !!option?.sub_options && !kind;

  function pickOption(opt: AdminSourceOption) {
    setOption(opt);
    if (opt.sub_options) {
      // API / Email — one more plain question on the next screen
      setKind(null);
    } else {
      chooseKind(opt.kinds[0], opt);
    }
    setStep(2);
  }

  function chooseKind(k: SourceKind, opt?: AdminSourceOption | null) {
    setKind(k);
    const useOpt = opt || option;
    if (k === "api_webhook" || k === "api_polling") {
      setProvider("generic_rest");
      setEndpoint("");
      setAuthMethod("api_key");
      setFeedMode("incremental");
    } else if (k.startsWith("email")) {
      setFeedMode("incremental");
      setFrequency(24);
    } else if (k === "file_feed") {
      setFeedMode("incremental");
      setFrequency(24);
    } else if (k === "portal_export") {
      setFeedMode("full_snapshot");
      setFrequency(24);
    } else if (k === "manual_upload") {
      setFeedMode("full_snapshot");
    }
    void useOpt;
  }

  function pickProvider(p: ProviderTemplateId) {
    setProvider(p);
    const t = providerTemplate(p);
    setEndpoint(t.default_endpoint);
    setAuthMethod(t.auth_methods[0]);
    setTestResult(null);
  }

  async function testConnection() {
    setTesting(true);
    setTestResult(null);
    try {
      const r = await apiFetch<{ ok: boolean; message: string }>("/api/v1/admin/clients-v2/sources/test", {
        method: "POST",
        body: JSON.stringify({
          provider, endpoint, kind,
          credentials: { auth_method: authMethod, api_key: apiKey, bearer_token: bearerToken, oauth_client_id: oauthId, oauth_client_secret: oauthSecret, basic_username: basicUser, basic_password: basicPass },
        }),
      });
      setTestResult({ ok: r.ok, message: r.message });
    } catch (e) {
      setTestResult({ ok: false, message: e instanceof Error ? e.message : "Test failed" });
    } finally {
      setTesting(false);
    }
  }

  async function createSource() {
    setSaving(true);
    try {
      const src = await apiFetch<JobSource>("/api/v1/admin/clients-v2/sources", {
        method: "POST",
        body: JSON.stringify({
          client_id: client.id, kind, provider, feed_mode: feedMode, label: label.trim() || undefined,
          endpoint: endpoint.trim() || undefined,
          polling_interval_min: interval,
          expected_frequency_hours: frequency,
          credentials: isApi
            ? { auth_method: authMethod, api_key: apiKey.trim() || undefined, bearer_token: bearerToken.trim() || undefined, oauth_client_id: oauthId.trim() || undefined, oauth_client_secret: oauthSecret.trim() || undefined, basic_username: basicUser.trim() || undefined, basic_password: basicPass.trim() || undefined }
            : isEmail
              ? { auth_method: "none", mailbox: mailbox.trim() || undefined, sender_allowlist: senders.split(",").map((s) => s.trim()).filter(Boolean) }
              : isPortal
                ? { auth_method: "none", portal_url: portalUrl.trim() || undefined, portal_username: portalUser.trim() || undefined, portal_password: portalPass.trim() || undefined, mfa_mode: mfa }
                : { auth_method: "none" },
        }),
      });
      setCreated(src);
      setStep(isApi ? 3 : 4);
      toast.success("Source created — run the initial sync when ready");
      await onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create source");
    } finally {
      setSaving(false);
    }
  }

  if (created && step === 3) {
    return <WizardMappingStep created={created} onDone={() => setStep(4)} onOpenChange={onOpenChange} />;
  }

  if (created && step === 4) {
    return (
      <WizardFinishStep
        created={created}
        initResult={initResult}
        onInitialSync={async () => {
          try {
            const r = await apiFetch<{ message?: string; needs_mapping?: boolean; ok?: boolean }>(`/api/v1/admin/clients-v2/sources/${created.id}/sync`, { method: "POST" });
            setInitResult(r?.needs_mapping ? "No mapping saved yet — confirm the field mapping first, then sync." : r?.message || "Done");
            await onSaved();
          } catch (e) {
            setInitResult(e instanceof Error ? e.message : "Sync failed");
          }
        }}
        onOpenChange={onOpenChange}
      />
    );
  }

  const stepLabel = created ? (isApi ? "3 of 4" : "4 of 4") : step === 1 ? "1 of 2+" : "2 of 4";
  const stepHint = created ? (isApi ? "Field mapping" : "Finish") : step === 1 ? "Pick how the jobs arrive" : needsSubChoice ? "One more question" : "Configure the connection";

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>How do you receive jobs from {client.name}?</DialogTitle>
          <DialogDescription>
            Step {stepLabel} · {stepHint}. ARYM picks the fastest available method automatically — several sources can run at once.
          </DialogDescription>
        </DialogHeader>

        {!created && step === 1 && (
          <div className="space-y-2 py-1">
            {ADMIN_SOURCE_OPTIONS.map((opt) => {
              const Icon = OPTION_ICONS[opt.icon] || Zap;
              return (
                <button key={opt.id} onClick={() => pickOption(opt)} className="flex w-full items-start gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left transition-all hover:border-emerald-300 hover:shadow-sm">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100">
                    <Icon className="h-4 w-4 text-slate-600" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-[13px] font-bold text-slate-900">
                      {opt.label}
                      {opt.id === "api" && <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">Freshest jobs</span>}
                      {opt.id === "manual_upload" && <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-600">Always available</span>}
                    </p>
                    <p className="text-[11px] text-muted-foreground">{opt.blurb}</p>
                  </div>
                  <ChevronRight className="mt-2 h-4 w-4 shrink-0 text-slate-300" />
                </button>
              );
            })}
            <details className="rounded-xl border border-slate-200 bg-slate-50/60">
              <summary className="cursor-pointer px-3 py-2 text-[11px] font-semibold text-slate-500">Advanced — secure portal login (rare fallback)</summary>
              <div className="px-3 pb-2">
                <button onClick={() => { setOption(null); chooseKind("portal_login"); setStep(2); }} className="flex w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-[12px] font-semibold text-slate-700 hover:border-amber-300">
                  <Globe className="h-3.5 w-3.5 text-amber-500" />
                  VMS Portal Login — a secure browser session into the portal (credentials stay in the vault; MFA is never bypassed)
                </button>
              </div>
            </details>
            <p className="text-[11px] text-muted-foreground">No fixed Excel template, no technical setup — the first file or payload teaches ARYM the format once; everything after that is automatic.</p>
          </div>
        )}

        {!created && step === 2 && needsSubChoice && option && (
          <div className="space-y-2 py-1">
            <p className="text-[13px] font-bold text-slate-900">{option.sub_question}</p>
            {option.sub_options!.map((sub) => (
              <button key={sub.kind} onClick={() => chooseKind(sub.kind)} className="flex w-full items-start gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left transition-all hover:border-emerald-300 hover:shadow-sm">
                <div className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                  <span className={cn("h-2.5 w-2.5 rounded-full", sub.kind === "api_webhook" || sub.kind === "email_push" ? "bg-emerald-500" : "bg-sky-500")} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-bold text-slate-900">{sub.label}</p>
                  <p className="text-[11px] text-muted-foreground">{sub.blurb}</p>
                </div>
                <ChevronRight className="mt-2 h-4 w-4 shrink-0 text-slate-300" />
              </button>
            ))}
            <WizardFooter onNext={() => {}} onBack={() => { setStep(1); setKind(null); }} nextLabel="" nextDisabled />
          </div>
        )}

        {!created && step === 2 && kind && isApi && (
          <div className="space-y-3 py-1">
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              {kind === "api_webhook" ? "The system will push job events to ARYM — nothing to schedule." : "ARYM will check the system on a schedule and pick up new and updated jobs."}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-[13px]">Authentication</Label>
                <Select value={authMethod} onValueChange={setAuthMethod}>
                  <SelectTrigger className="h-9 text-[13px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {tpl.auth_methods.map((m) => (
                      <SelectItem key={m} value={m}>{m === "api_key" ? "API key" : m === "bearer" ? "Bearer token" : m === "oauth2" ? "OAuth2" : m === "basic" ? "Basic auth" : m === "custom" ? "Custom headers" : "None"}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {kind === "api_polling" && (
                <div className="space-y-1.5">
                  <Label className="text-[13px]">Check interval</Label>
                  <Select value={String(interval)} onValueChange={(v) => setIntervalMin(Number(v))}>
                    <SelectTrigger className="h-9 text-[13px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {POLLING_INTERVALS.map((m) => <SelectItem key={m} value={String(m)}>{m} minutes{m === 7 ? " (default)" : ""}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
            {authMethod === "api_key" && <CredInput label="API key" value={apiKey} onChange={setApiKey} placeholder="Paste the system's API key" />}
            {authMethod === "bearer" && <CredInput label="Bearer token" value={bearerToken} onChange={setBearerToken} placeholder="Paste the bearer token" />}
            {authMethod === "oauth2" && (
              <div className="grid grid-cols-2 gap-3">
                <CredInput label="Client ID" value={oauthId} onChange={setOauthId} />
                <CredInput label="Client secret" value={oauthSecret} onChange={setOauthSecret} password />
              </div>
            )}
            {authMethod === "basic" && (
              <div className="grid grid-cols-2 gap-3">
                <CredInput label="Username" value={basicUser} onChange={setBasicUser} />
                <CredInput label="Password" value={basicPass} onChange={setBasicPass} password />
              </div>
            )}
            {authMethod === "custom" && <p className="text-[11px] text-muted-foreground">Custom headers are configured after the source is created (Edit source).</p>}
            <div className="space-y-1.5">
              <Label className="text-[13px]">Jobs endpoint</Label>
              <Input value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="https://provider.example/v1/jobs" className="font-mono text-xs" />
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={testConnection} disabled={testing}>
                {testing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Zap className="mr-1.5 h-3.5 w-3.5" />}Test connection
              </Button>
              {testResult && (
                <span className={cn("text-[11px] font-semibold", testResult.ok ? "text-emerald-600" : "text-red-500")}>
                  {testResult.ok ? "✓ " : "✕ "}{testResult.message}
                </span>
              )}
            </div>
            <details className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2">
              <summary className="cursor-pointer text-[11px] font-semibold text-slate-500">Advanced — load a connection preset (optional)</summary>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {PROVIDER_TEMPLATES.map((t) => (
                  <button key={t.id} onClick={() => pickProvider(t.id)} className={cn("rounded-xl border p-2.5 text-left transition-all", provider === t.id ? "border-emerald-400 bg-emerald-50/60 ring-1 ring-emerald-300" : "border-slate-200 bg-white hover:border-slate-300")}>
                    <p className="text-[12px] font-bold text-slate-900">{t.label}</p>
                    <p className="text-[10px] text-muted-foreground">{t.blurb}</p>
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[10px] text-muted-foreground">Presets only pre-fill the endpoint defaults — the Generic REST adapter covers any system, and ARYM detects the response structure automatically.</p>
            </details>
            <WizardFooter onNext={createSource} onBack={() => { setStep(1); setKind(null); }} nextLabel={saving ? "Creating…" : "Create source"} nextDisabled={saving} />
          </div>
        )}

        {!created && step === 2 && kind && isEmail && (
          <div className="space-y-3 py-1">
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              {kind === "email_push" ? "New job emails are forwarded to ARYM as they arrive." : "ARYM checks the shared mailbox on a schedule and reads every job email — body and attachments."}
            </p>
            <div className="space-y-1.5">
              <Label className="text-[13px]">Mailbox to watch</Label>
              <Input value={mailbox} onChange={(e) => setMailbox(e.target.value)} placeholder="jobs+client@arym-agency.com" className="text-[13px]" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[13px]">Sender / domain allowlist <span className="text-slate-400">(comma separated)</span></Label>
              <Input value={senders} onChange={(e) => setSenders(e.target.value)} placeholder="jobs@clientvms.com, @vms-provider.net" className="text-[13px]" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              {kind === "email_polling" && (
                <div className="space-y-1.5">
                  <Label className="text-[13px]">Check interval</Label>
                  <Select value={String(interval)} onValueChange={(v) => setIntervalMin(Number(v))}>
                    <SelectTrigger className="h-9 text-[13px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {POLLING_INTERVALS.map((m) => <SelectItem key={m} value={String(m)}>{m} minutes{m === 7 ? " (default)" : ""}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="space-y-1.5">
                <Label className="text-[13px]">Expected email cadence (stale check)</Label>
                <Select value={String(frequency)} onValueChange={(v) => setFrequency(Number(v))}>
                  <SelectTrigger className="h-9 text-[13px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[4, 8, 12, 24, 48].map((h) => <SelectItem key={h} value={String(h)}>{h === 24 ? "Daily (24h)" : `Every ${h}h`}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">Email bodies are parsed deterministically first ("Job 12345 is now on hold" → structured event). Attachments (XLSX · XLS · CSV · PDF) are extracted and imported automatically. Highly unstructured emails get ONE AI extraction pass — validated before any job is touched, then the mapping is remembered.</p>
            <WizardFooter onNext={createSource} onBack={() => { setStep(1); setKind(null); }} nextLabel={saving ? "Creating…" : "Create source"} nextDisabled={saving} />
          </div>
        )}

        {!created && step === 2 && kind && isFile && (
          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <Label className="text-[13px]">Feed mode</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                <button onClick={() => setFeedMode("full_snapshot")} className={cn("rounded-xl border p-3 text-left", feedMode === "full_snapshot" ? "border-emerald-400 bg-emerald-50/60 ring-1 ring-emerald-300" : "border-slate-200 bg-white")}>
                  <p className="text-[13px] font-bold text-slate-900">Full snapshot {kind !== "file_feed" && <span className="ml-1 rounded-full bg-violet-100 px-1.5 py-0.5 text-[9px] font-bold text-violet-700">Recommended</span>}</p>
                  <p className="text-[11px] text-muted-foreground">The file is the authoritative baseline — jobs that vanish from a new file are closed (history preserved).</p>
                </button>
                <button onClick={() => setFeedMode("incremental")} className={cn("rounded-xl border p-3 text-left", feedMode === "incremental" ? "border-emerald-400 bg-emerald-50/60 ring-1 ring-emerald-300" : "border-slate-200 bg-white")}>
                  <p className="text-[13px] font-bold text-slate-900">Incremental</p>
                  <p className="text-[11px] text-muted-foreground">The file only adds/updates the rows it contains — missing jobs are NEVER closed.</p>
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[13px]">Expected file cadence (stale check)</Label>
              <Select value={String(frequency)} onValueChange={(v) => setFrequency(Number(v))}>
                <SelectTrigger className="h-9 text-[13px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {[4, 8, 12, 24, 48, 72].map((h) => <SelectItem key={h} value={String(h)}>{h === 24 ? "Daily (24h)" : `Every ${h}h`}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <p className="text-[11px] text-muted-foreground">Supported files: XLSX · XLS · CSV · PDF. Different layouts are fine — the field-mapping step appears on first upload and is remembered for every future file of the same format (filenames don't matter).</p>
            <WizardFooter onNext={createSource} onBack={() => { setStep(1); setKind(null); }} nextLabel={saving ? "Creating…" : "Create source"} nextDisabled={saving} />
          </div>
        )}

        {!created && step === 2 && kind && isPortal && (
          <div className="space-y-3 py-1">
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-700">
              Optional advanced fallback — use only when there is no API, no usable email feed and daily export is not realistic.
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-[13px]">VMS provider</Label>
                <Select value={provider} onValueChange={(v) => setProvider(v as ProviderTemplateId)}>
                  <SelectTrigger className="h-9 text-[13px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PROVIDER_TEMPLATES.map((t) => <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-[13px]">MFA</Label>
                <Select value={mfa} onValueChange={setMfa}>
                  <SelectTrigger className="h-9 text-[13px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    <SelectItem value="totp">Authenticator (TOTP)</SelectItem>
                    <SelectItem value="sms">SMS code</SelectItem>
                    <SelectItem value="captcha">CAPTCHA</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[13px]">Portal URL</Label>
              <Input value={portalUrl} onChange={(e) => setPortalUrl(e.target.value)} placeholder="https://desk.provider.com/login" className="font-mono text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <CredInput label="Username / email" value={portalUser} onChange={setPortalUser} />
              <CredInput label="Password" value={portalPass} onChange={setPortalPass} password />
            </div>
            <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              Credentials are stored encrypted and NEVER rendered or exposed to recruiters — they only ever see an "Open VMS" button. MFA/CAPTCHA is never bypassed; automation pauses for authorized-user verification. If the portal blocks automation, ARYM falls back to normal manual access.
            </p>
            <WizardFooter onNext={createSource} onBack={() => { setStep(1); setKind(null); }} nextLabel={saving ? "Creating…" : "Create source"} nextDisabled={saving} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CredInput({ label, value, onChange, password, placeholder }: { label: string; value: string; onChange: (v: string) => void; password?: boolean; placeholder?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="space-y-1.5">
      <Label className="text-[13px]">{label}</Label>
      <div className="relative">
        <Input
          type={password && !show ? "password" : "text"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="pr-9 text-[13px]"
          autoComplete="off"
        />
        {password && (
          <button type="button" onClick={() => setShow(!show)} className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-slate-400 hover:text-slate-600">
            {show ? "HIDE" : "SHOW"}
          </button>
        )}
      </div>
    </div>
  );
}

function WizardFooter({ onNext, onBack, nextLabel, nextDisabled }: { onNext: () => void; onBack: () => void; nextLabel: string; nextDisabled?: boolean }) {
  return (
    <div className="flex items-center justify-between border-t border-slate-100 pt-3">
      <Button variant="outline" size="sm" onClick={onBack}>Back</Button>
      <Button size="sm" onClick={onNext} disabled={nextDisabled} className="bg-slate-900 text-white hover:bg-slate-800">{nextLabel}</Button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Wizard step 3 — sample response + field mapping (API sources)       */
/* ------------------------------------------------------------------ */

function WizardMappingStep({ created, onDone, onOpenChange }: { created: JobSource; onDone: () => void; onOpenChange: (o: boolean) => void }) {
  const [sample, setSample] = useState<{ payload_json: string; fields: string[]; sample_row: Record<string, unknown> | null; provider_label: string; webhook_url: string | null; webhook_secret_masked: string | null } | null>(null);
  const [mapping, setMapping] = useState<FieldMapping>({});
  const [aiNote, setAiNote] = useState<string>("");
  const [aiUsed, setAiUsed] = useState(false);
  const [schemaChange, setSchemaChange] = useState<{ changed: boolean; missing: string[] } | null>(null);
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const s = await apiFetch<typeof sample>(`/api/v1/admin/clients-v2/sources/${created.id}/sample`);
        setSample(s);
        const sug = await apiFetch<{ mapping: FieldMapping; ai_used: boolean; ai_note: string; saved_mapping: FieldMapping | null; saved: boolean; schema_change?: { changed: boolean; missing: string[] } | null; fingerprint?: string; mapping_version?: number | null }>(`/api/v1/admin/clients-v2/sources/${created.id}/suggest-mapping`);
        setMapping(sug.saved ? (sug.saved_mapping as FieldMapping) : sug.mapping);
        setAiUsed(sug.ai_used && !sug.saved);
        setAiNote(sug.saved ? `Saved mapping${sug.mapping_version ? ` (v${sug.mapping_version})` : ""} loaded — this source runs deterministically, no AI calls.` : sug.ai_note);
        setSchemaChange(sug.schema_change?.changed ? sug.schema_change : null);
        setFingerprint(sug.fingerprint || null);
        setSaved(sug.saved);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Could not fetch sample");
      } finally {
        setLoading(false);
      }
    })();
  }, [created.id]);

  async function confirm() {
    if (!Object.values(mapping).includes("external_job_id")) {
      toast.error("Map one field to external_job_id — identity is client + integration + external job id");
      return;
    }
    setConfirming(true);
    try {
      await apiFetch(`/api/v1/admin/clients-v2/sources/${created.id}/mapping`, {
        method: "POST",
        body: JSON.stringify({ mapping, source_type: aiUsed ? "ai_suggested" : "manual", fingerprint }),
      });
      setSaved(true);
      toast.success("Mapping saved — future syncs run deterministically (no AI calls)");
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save mapping");
    } finally {
      setConfirming(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Field mapping — {created.label}</DialogTitle>
          <DialogDescription>
            Sample response fetched and the JSON structure detected. {schemaChange ? "The API schema CHANGED — review the mapping below." : "Confirm the mapping once; every future sync then uses it without any AI call."}
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className="space-y-2 py-4"><Skeleton className="h-24" /><Skeleton className="h-40" /></div>
        ) : (
          <div className="space-y-3 py-1">
            {sample?.payload_json && (
              <details className="rounded-lg border border-slate-200 bg-slate-50/60 p-2">
                <summary className="cursor-pointer text-[11px] font-semibold text-slate-600">Sample response ({sample.provider_label})</summary>
                <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap break-all text-[10px] leading-relaxed text-slate-600">{sample.payload_json}</pre>
              </details>
            )}
            {schemaChange && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-700">
                API schema changed. Missing fields: {schemaChange.missing.join(", ")}. Review and re-confirm the mapping — an AI suggestion was refreshed.
              </p>
            )}
            <div className={cn("rounded-lg border px-3 py-2 text-[11px]", aiUsed ? "border-violet-200 bg-violet-50 text-violet-700" : "border-emerald-200 bg-emerald-50 text-emerald-700")}>
              {aiUsed ? "AI suggested " : ""}{aiNote}
            </div>
            <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-[11px]">
                <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                  <tr>
                    <th className="px-2 py-1.5">API field</th>
                    <th className="px-2 py-1.5">Sample value</th>
                    <th className="px-2 py-1.5">Maps to</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(sample?.fields || []).map((f) => {
                    const val = sample?.sample_row ? sample.sample_row[f.split(".")[0]] : null;
                    const display = typeof val === "object" ? JSON.stringify(val) : String(val ?? "");
                    return (
                      <tr key={f}>
                        <td className="px-2 py-1.5 font-mono text-slate-700">{f}</td>
                        <td className="max-w-[140px] truncate px-2 py-1.5 text-slate-500" title={display}>{display || "—"}</td>
                        <td className="px-2 py-1.5">
                          <Select
                            value={mapping[f] || "__none__"}
                            onValueChange={(v) => setMapping((m) => ({ ...m, [f]: v === "__none__" ? "" : v }))}
                          >
                            <SelectTrigger className="h-7 w-40 text-[11px]"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">— ignore —</SelectItem>
                              {MAPPING_TARGETS.map((t) => <SelectItem key={t} value={t}>{t}{t === "external_job_id" ? " ★" : ""}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-muted-foreground">★ external_job_id is mandatory — jobs are matched by client + integration + external job ID, never by facility/specialty/shift. Different IDs for Day and Night shifts stay separate jobs.</p>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onDone}>{saved ? "Next" : "Skip for now"}</Button>
          <Button onClick={confirm} disabled={confirming} className="bg-slate-900 text-white hover:bg-slate-800">
            {confirming && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{saved ? "Save updated mapping" : "Confirm & save mapping"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Wizard step 4 — finish + initial sync                               */
/* ------------------------------------------------------------------ */

function WizardFinishStep({ created, initResult, onInitialSync, onOpenChange }: { created: JobSource; initResult: string | null; onInitialSync: () => Promise<void>; onOpenChange: (o: boolean) => void }) {
  const meta = SOURCE_KIND_META[created.kind];
  const [syncing, setSyncing] = useState(false);
  // §27 — configuration-driven demo/onboarding checklist (no code changes
  // per customer; each step happens in this UI)
  const checklist =
    created.kind === "api_webhook" ? [
      "Share the webhook URL + signature secret with the provider",
      "Send one test event (Simulate event) — verify it lands",
      "Connection becomes ACTIVE — jobs stay fresh automatically",
    ] : created.kind === "api_polling" ? [
      "Confirm the field mapping (step 3) — one time only",
      "Run the initial sync — review how many jobs were detected",
      "Connection becomes ACTIVE — ARYM checks on the schedule",
    ] : created.kind.startsWith("email") ? [
      "Send/test a sample email (Simulate email)",
      "ARYM detects the format — review and approve the mapping",
      "Connection becomes ACTIVE — every future email runs deterministically",
    ] : created.kind === "portal_login" ? [
      "Open VMS to verify the secure session works",
      "If automation is blocked, use the daily manual export instead",
      "Credentials stay encrypted — recruiters never see them",
    ] : [
      "Upload the first real sample file",
      "ARYM detects the columns — review and approve the mapping",
      "Re-test with a renamed/reordered file — verify it imports without asking again",
    ];
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Source created</DialogTitle>
          <DialogDescription>{meta.label} is configured for {created.client_name}.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-1">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <p className="text-[13px] font-bold text-emerald-800">{created.label}</p>
            <p className="mt-0.5 text-[11px] text-emerald-700">
              {meta.label} · {created.priority} · {created.feed_mode === "full_snapshot" ? "full snapshot" : "incremental"}
              {(created.kind === "api_polling" || created.kind === "email_polling") && ` · polls every ${created.polling_interval_min} min`}
            </p>
            {created.kind === "api_webhook" && (
              <p className="mt-1.5 break-all font-mono text-[10px] text-emerald-800">Webhook: POST {created.webhook_url}</p>
            )}
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Setup checklist</p>
            <ol className="mt-1.5 space-y-1">
              {checklist.map((c, i) => (
                <li key={i} className="flex items-start gap-1.5 text-[11px] text-slate-600">
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[9px] font-bold text-slate-500">{i + 1}</span>
                  {c}
                </li>
              ))}
            </ol>
          </div>
          {initResult && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">{initResult}</div>
          )}
          {(created.kind === "api_polling") && (
            <Button className="w-full bg-emerald-600 text-white hover:bg-emerald-700" onClick={async () => { setSyncing(true); await onInitialSync(); setSyncing(false); }} disabled={syncing}>
              {syncing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}Run initial sync now
            </Button>
          )}
          {created.kind === "api_webhook" && (
            <p className="text-[11px] text-muted-foreground">Webhook sources are event-driven — send a test event with “Simulate event” on the source row whenever you like.</p>
          )}
          {(created.kind === "portal_export" || created.kind === "manual_upload" || created.kind === "file_feed") && (
            <p className="text-[11px] text-muted-foreground">Upload the first job file (XLSX / XLS / CSV / PDF) from the source row — “Upload file”.</p>
          )}
          {(created.kind === "email_push" || created.kind === "email_polling") && (
            <p className="text-[11px] text-muted-foreground">Test the parser with “Simulate email” on the source row — deterministic first, AI only for unstructured mail.</p>
          )}
          {created.kind === "portal_login" && (
            <p className="text-[11px] text-muted-foreground">Open a secure portal session with “Open VMS” on the source row. Credentials stay hidden; MFA is never bypassed.</p>
          )}
        </div>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} className="bg-slate-900 text-white hover:bg-slate-800">Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Upload dialog — portal export / manual upload (XLSX·XLS·CSV·PDF)    */
/* ------------------------------------------------------------------ */

function UploadDialog({ source, onOpenChange, onSaved }: { source: JobSource; onOpenChange: (o: boolean) => void; onSaved: () => Promise<void> }) {
  const [fileInfo, setFileInfo] = useState<{ name: string; headers: string[]; rows: Record<string, unknown>[] } | null>(null);
  const [mapping, setMapping] = useState<FieldMapping>({});
  const [mappingSource, setMappingSource] = useState<"saved" | "suggested" | null>(null);
  const [autoClose, setAutoClose] = useState(source.feed_mode === "full_snapshot");
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<UploadPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [result, setResult] = useState<{ added: number; updated: number; closed: number; total: number; invalid?: number; duplicates?: number; snapshot_id?: string; feed_mode?: string; mapping_version?: number | null; invalid_rows?: { row: number; reason: string }[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  /** Decide the starting mapping: a SAVED mapping whose columns are still
   *  present is reused deterministically (§10 — filenames never matter);
   *  renamed identity columns trigger the format-change banner (§12). */
  function initialMapping(headers: string[], rows: Record<string, unknown>[]): { mapping: FieldMapping; mode: "saved" | "suggested" | "format_changed" } {
    const saved = source.field_mapping || null;
    if (saved && Object.keys(saved).length) {
      const fmt = evaluateFormat(saved, headers);
      if (!fmt.blocking) {
        // tolerant reuse — remap the saved columns onto this file's headers
        const m: FieldMapping = {};
        for (const h of headers) {
          const hit = Object.entries(saved).find(([k]) => k === h || k.toLowerCase().replace(/[^a-z0-9]+/g, "") === h.toLowerCase().replace(/[^a-z0-9]+/g, ""));
          if (hit) m[h] = hit[1];
        }
        if (Object.values(m).includes("external_job_id")) return { mapping: m, mode: "saved" };
      }
      const sug = suggestMapping(headers, rows[0]);
      return { mapping: sug.mapping, mode: "format_changed" };
    }
    const sug = suggestMapping(headers, rows[0]);
    return { mapping: sug.mapping, mode: "suggested" };
  }

  // Server-side preview — the SAME matching math the commit runs (§19),
  // recomputed whenever the file or the mapping changes.
  const refreshPreview = useCallback(async (info: { name: string; headers: string[]; rows: Record<string, unknown>[] }, m: FieldMapping, close: boolean) => {
    setPreviewBusy(true);
    try {
      const r = await apiFetch<UploadPreview>(`/api/v1/admin/clients-v2/sources/${source.id}/upload-preview`, {
        method: "POST",
        body: JSON.stringify({ mapping: m, rows: info.rows, feed_mode: source.feed_mode, close_missing: close, filename: info.name }),
      });
      setPreview(r);
    } catch {
      setPreview(null);
    } finally {
      setPreviewBusy(false);
    }
  }, [source.id, source.feed_mode]);

  useEffect(() => {
    if (fileInfo) void refreshPreview(fileInfo, mapping, autoClose);
  }, [fileInfo, mapping, autoClose, refreshPreview]);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setParsing(true);
    setResult(null);
    setPreview(null);
    try {
      const { headers, rows } = await parseSpreadsheetFile(file);
      if (!rows.length) {
        toast.error("No rows detected — for PDFs check the table layout, or export XLSX/CSV");
        return;
      }
      const init = initialMapping(headers, rows);
      setFileInfo({ name: file.name, headers, rows });
      setMapping(init.mapping);
      setMappingSource(init.mode === "saved" ? "saved" : "suggested");
      if (init.mode === "format_changed") {
        toast.warning("Source format changed. Review field mapping.", { description: "The columns this source mapped are no longer all present. Confirm a new mapping — the old version is kept." });
      } else if (init.mode === "suggested") {
        toast.message("Mapping suggested", { description: "Review it once — the next file of this format imports without asking." });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not parse the file");
    } finally {
      setParsing(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function loadDemo() {
    setParsing(true);
    setResult(null);
    setPreview(null);
    try {
      const r = await apiFetch<{ filename: string; headers: string[]; rows: Record<string, unknown>[] }>(`/api/v1/admin/clients-v2/sources/sample-rows?provider=${source.provider}`);
      const init = initialMapping(r.headers, r.rows);
      setFileInfo({ name: r.filename, headers: r.headers, rows: r.rows });
      setMapping(init.mapping);
      setMappingSource(init.mode === "saved" ? "saved" : "suggested");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load the demo file");
    } finally {
      setParsing(false);
    }
  }

  async function commit() {
    if (!fileInfo) return;
    if (!Object.values(mapping).includes("external_job_id")) {
      toast.error("Map a column to external_job_id first");
      return;
    }
    setImporting(true);
    try {
      const r = await apiFetch<{ added: number; updated: number; closed: number; total: number; invalid?: number; duplicates?: number; snapshot_id?: string; feed_mode?: string; mapping_version?: number | null; invalid_rows?: { row: number; reason: string }[] }>(
        `/api/v1/admin/clients-v2/sources/${source.id}/upload`,
        { method: "POST", body: JSON.stringify({ mapping, rows: fileInfo.rows, feed_mode: source.feed_mode, close_missing: autoClose, filename: fileInfo.name }) },
      );
      setResult(r);
      toast.success(`${r.added} new · ${r.updated} updated · ${r.closed} closed${r.invalid ? ` · ${r.invalid} invalid` : ""}${r.feed_mode === "full_snapshot" ? " (snapshot reconciliation)" : ""}`);
      await onSaved();
      await refreshPreview(fileInfo, mapping, autoClose);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Import failed");
    } finally {
      setImporting(false);
    }
  }

  const mappingState =
    preview?.mapping_source === "saved" ? { label: `Saved mapping${preview?.mapping_version ? ` · v${preview.mapping_version}` : ""} — format recognized, deterministic`, cls: "border-emerald-200 bg-emerald-50 text-emerald-700" }
    : preview?.mapping_source === "saved_partial" ? { label: "Saved mapping (tolerated column difference) — deterministic", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" }
    : preview?.mapping_source === "format_changed" ? { label: "Source format changed. Review field mapping.", cls: "border-amber-300 bg-amber-50 text-amber-800" }
    : preview?.mapping_source === "none" ? { label: "New format — confirm the mapping once, then it is saved", cls: "border-violet-200 bg-violet-50 text-violet-700" }
    : mappingSource === "saved" ? { label: "Saved mapping — no AI needed", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" }
    : { label: "Suggested — confirm once, then it is saved", cls: "border-violet-200 bg-violet-50 text-violet-700" };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Upload job file — {source.label}</DialogTitle>
          <DialogDescription>
            {source.feed_mode === "full_snapshot"
              ? "This source is a FULL SNAPSHOT — the file becomes the authoritative baseline; jobs missing from it are closed with their history preserved."
              : "This source is INCREMENTAL — the file only adds/updates the rows it contains; missing jobs are never closed."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-1">
          {!fileInfo && (
            <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-slate-200 py-8">
              <FileSpreadsheet className="h-8 w-8 text-slate-300" />
              <p className="text-[13px] font-semibold text-slate-700">Drop in the job file</p>
              <p className="text-[11px] text-muted-foreground">XLSX · XLS · CSV · PDF — any layout, no fixed template, filename doesn't matter</p>
              <div className="flex gap-2">
                <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv,.pdf" className="hidden" onChange={(e) => handleFile(e.target.files?.[0])} />
                <Button size="sm" onClick={() => fileRef.current?.click()} disabled={parsing}>
                  {parsing ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-2 h-3.5 w-3.5" />}Choose file
                </Button>
                <Button size="sm" variant="outline" onClick={loadDemo} disabled={parsing}>Load sample export (demo)</Button>
              </div>
            </div>
          )}

          {fileInfo && (
            <>
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <b>{fileInfo.name}</b> · {fileInfo.rows.length} rows · {fileInfo.headers.length} columns
                <button className="ml-auto font-semibold text-emerald-600 hover:underline" onClick={() => { setFileInfo(null); setResult(null); setPreview(null); }}>choose another file</button>
              </div>

              <div className={cn("rounded-lg border px-3 py-2 text-[11px] font-semibold", mappingState.cls)}>{mappingState.label}</div>

              <div>
                <p className="mb-1.5 text-[11px] font-semibold text-slate-700">
                  Column mapping
                </p>
                <div className="max-h-44 overflow-auto rounded-lg border border-slate-200">
                  <table className="w-full text-[11px]">
                    <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                      <tr><th className="px-2 py-1.5">Column</th><th className="px-2 py-1.5">First row value</th><th className="px-2 py-1.5">Maps to</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {fileInfo.headers.map((h) => (
                        <tr key={h}>
                          <td className="px-2 py-1 font-mono text-slate-700">{h}</td>
                          <td className="max-w-[160px] truncate px-2 py-1 text-slate-500">{String(fileInfo.rows[0]?.[h] ?? "—")}</td>
                          <td className="px-2 py-1">
                            <Select value={mapping[h] || "__none__"} onValueChange={(v) => setMapping((m) => ({ ...m, [h]: v === "__none__" ? "" : v }))}>
                              <SelectTrigger className="h-7 w-36 text-[11px]"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__none__">— ignore —</SelectItem>
                                {MAPPING_TARGETS.map((t) => <SelectItem key={t} value={t}>{t}{t === "external_job_id" ? " ★" : ""}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* ---------- IMPORT PREVIEW (§19) ---------- */}
              {preview && (
                <div className="rounded-xl border border-slate-200 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2">
                    <p className="text-[11px] font-bold text-slate-800">Import preview</p>
                    {previewBusy && <span className="flex items-center gap-1 text-[10px] text-slate-400"><Loader2 className="h-3 w-3 animate-spin" />updating…</span>}
                  </div>
                  <div className="grid grid-cols-3 gap-px bg-slate-100 sm:grid-cols-6">
                    {[
                      { label: "Rows detected", value: preview.rows_detected, tone: "text-slate-800" },
                      { label: "New", value: preview.new_jobs, tone: "text-emerald-600" },
                      { label: "To update", value: preview.to_update, tone: "text-sky-600" },
                      { label: "Unchanged", value: preview.unchanged, tone: "text-slate-500" },
                      { label: "Duplicates", value: preview.duplicates_in_file, tone: "text-amber-600" },
                      { label: "Invalid", value: preview.invalid, tone: "text-red-500" },
                    ].map((s) => (
                      <div key={s.label} className="bg-white px-2 py-1.5 text-center">
                        <p className={cn("text-[15px] font-bold leading-none", s.tone)}>{s.value}</p>
                        <p className="mt-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-400">{s.label}</p>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1.5 px-3 py-2">
                    {preview.feed_mode === "full_snapshot" && (
                      <p className="text-[11px] text-slate-600">Jobs this snapshot would close: <b className={preview.jobs_to_close ? "text-red-500" : "text-slate-500"}>{preview.jobs_to_close}</b></p>
                    )}
                    {preview.unmapped_fields.length > 0 && (
                      <p className="text-[11px] text-slate-500">
                        Detected fields: {preview.detected_fields.length} · Unmapped: {preview.unmapped_fields.slice(0, 6).join(", ")}{preview.unmapped_fields.length > 6 ? ` +${preview.unmapped_fields.length - 6} more` : ""}
                      </p>
                    )}
                    {preview.invalid_rows.length > 0 && (
                      <details className="rounded-lg border border-red-100 bg-red-50/60 px-2 py-1.5">
                        <summary className="cursor-pointer text-[11px] font-semibold text-red-600">{preview.invalid_rows.length} invalid row{preview.invalid_rows.length === 1 ? "" : "s"} — reasons</summary>
                        <ul className="mt-1 space-y-0.5">
                          {preview.invalid_rows.slice(0, 8).map((r) => (
                            <li key={r.row} className="text-[10px] text-red-600">Row {r.row}: {r.reason}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                    <div className="max-h-40 overflow-auto rounded-lg border border-slate-100">
                      <table className="w-full text-[11px]">
                        <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                          <tr><th className="px-2 py-1.5">Ext ID</th><th className="px-2 py-1.5">Action</th><th className="px-2 py-1.5">Title</th><th className="px-2 py-1.5">Facility</th><th className="px-2 py-1.5">Changes</th></tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {preview.preview.map((p, i) => (
                            <tr key={i}>
                              <td className="px-2 py-1 font-mono">{p.external_job_id || "—"}</td>
                              <td className="px-2 py-1">
                                <span className={cn("rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase",
                                  p.action === "new" ? "bg-emerald-100 text-emerald-700" :
                                  p.action === "update" ? "bg-sky-100 text-sky-700" :
                                  p.action === "duplicate" ? "bg-amber-100 text-amber-700" :
                                  p.action === "invalid" ? "bg-red-100 text-red-600" : "bg-slate-100 text-slate-500")}>
                                  {p.action}
                                </span>
                              </td>
                              <td className="max-w-[130px] truncate px-2 py-1">{p.title || "—"}</td>
                              <td className="max-w-[120px] truncate px-2 py-1">{p.facility || "—"}</td>
                              <td className="px-2 py-1 text-[10px] text-slate-500">{p.changed_fields.join(", ") || "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {source.feed_mode === "full_snapshot" && (
                <label className="flex items-center gap-2 text-[11px] text-slate-600">
                  <Switch checked={autoClose} onCheckedChange={setAutoClose} />
                  Close jobs missing from this snapshot (authoritative reconciliation — history preserved)
                </label>
              )}

              {result && (
                <div className="space-y-1.5">
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800">
                    <b>Imported successfully</b> — <b>{result.added} new</b> · {result.updated} updated · <b>{result.closed} closed</b>{result.duplicates ? ` · ${result.duplicates} duplicates` : ""}{result.invalid ? ` · ${result.invalid} invalid` : ""} — {result.total} rows processed
                    {result.snapshot_id ? ` · snapshot ${result.snapshot_id}` : " · incremental (nothing auto-closed)"}
                    {result.mapping_version ? ` · mapping v${result.mapping_version}` : ""}
                  </div>
                  {result.invalid_rows && result.invalid_rows.length > 0 && (
                    <details className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5">
                      <summary className="cursor-pointer text-[11px] font-semibold text-amber-700">{result.invalid_rows.length} skipped row{result.invalid_rows.length === 1 ? "" : "s"} — correct and re-upload</summary>
                      <ul className="mt-1 space-y-0.5">
                        {result.invalid_rows.slice(0, 8).map((r) => (
                          <li key={r.row} className="text-[10px] text-amber-700">Row {r.row}: {r.reason}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
          <Button onClick={commit} disabled={!fileInfo || importing || !Object.values(mapping).includes("external_job_id")} className="bg-emerald-600 text-white hover:bg-emerald-700">
            {importing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Import {preview?.new_jobs != null ? `${preview.new_jobs} new` : (preview?.valid || "")} {preview?.to_update ? `+ ${preview.to_update} update${preview.to_update === 1 ? "" : "s"}` : ""} job{(preview?.new_jobs || 0) + (preview?.to_update || 0) === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Simulate dialog — webhook events / incoming emails (verify path)    */
/* ------------------------------------------------------------------ */

const WEBHOOK_SAMPLES: Record<ProviderTemplateId, string[]> = {
  aya: ["AY-774201", "AY-774202", "AY-774203", "AY-774204", "AY-774205"],
  hwl: ["HWL-784521", "HWL-784522", "HWL-784523", "HWL-784524", "HWL-784525"],
  medefis: ["MD-302911", "MD-302912", "MD-302913", "MD-302914"],
  generic_rest: ["GEN-1001", "GEN-1002", "GEN-1003"],
};

function SimulateDialog({ source, onOpenChange, onDone }: { source: JobSource; onOpenChange: (o: boolean) => void; onDone: () => Promise<void> }) {
  const isWebhook = source.kind === "api_webhook";
  const [eventId, setEventId] = useState(isWebhook ? "job.on_hold" : "");
  const [extId, setExtId] = useState(WEBHOOK_SAMPLES[source.provider]?.[0] || "");
  const [sampleIdx, setSampleIdx] = useState(0);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [samples, setSamples] = useState<{ subject: string; body: string; note: string }[]>([]);
  // §7 — simulate the SAME email WITH the demo attachment (jobs.xlsx) so the
  // attachment pipeline (extract → detect → map → import) can be verified
  const [withAttachment, setWithAttachment] = useState(false);

  useEffect(() => {
    apiFetch<{ subject: string; body: string; note: string }[]>("/api/v1/admin/clients-v2/email-samples")
      .then(setSamples)
      .catch(() => {});
  }, []);

  async function send() {
    setBusy(true);
    setResult(null);
    try {
      let attachments: { filename: string; headers: string[]; rows: Record<string, unknown>[] }[] | undefined;
      if (!isWebhook && withAttachment) {
        try {
          const f = await apiFetch<{ filename: string; headers: string[]; rows: Record<string, unknown>[] }>(`/api/v1/admin/clients-v2/sources/sample-rows?provider=${source.provider}`);
          attachments = [{ filename: "jobs.xlsx", headers: f.headers, rows: f.rows }];
        } catch { /* demo file unavailable — body-only */ }
      }
      const r = await apiFetch<{ applied: boolean; detail: string; mode?: string; message?: string; attachments?: { filename: string; action: string; reason?: string; added?: number; updated?: number }[] }>(
        isWebhook
          ? `/api/v1/admin/clients-v2/sources/${source.id}/webhook`
          : `/api/v1/admin/clients-v2/sources/${source.id}/email`,
        {
          method: "POST",
          body: JSON.stringify(
            isWebhook
              ? { event_id: eventId, external_job_id: extId }
              : { subject: samples[sampleIdx]?.subject, body: samples[sampleIdx]?.body, attachments },
          ),
        },
      );
      if (!isWebhook && r.attachments?.length) {
        const parts = r.attachments.map((a) => `${a.filename}: ${a.action}${a.added != null ? ` (${a.added} new · ${a.updated} updated)` : ""}${a.reason ? ` — ${a.reason}` : ""}`);
        setResult(`${r.detail || r.message || "Processed"}${r.mode ? ` (${r.mode})` : ""} — ${parts.join(" · ")}`);
      } else {
        setResult(`${r.detail}${!isWebhook && r.mode ? ` (${r.mode})` : ""}${r.message && !r.detail ? r.message : ""}${r.applied ? "" : " — logged as a warning, no job touched"}`);
      }
      if (r.applied) toast.success("Event applied");
      else toast.warning("Event ignored — see the result detail");
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send");
    } finally {
      setBusy(false);
    }
  }

  const knownIds = WEBHOOK_SAMPLES[source.provider] || [];

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isWebhook ? "Simulate webhook event" : "Simulate incoming email"}</DialogTitle>
          <DialogDescription>
            {isWebhook
              ? "Exercises the real pipeline: validate → identify integration → resolve external job ID → normalize → update job → record event."
              : "Exercises the email pipeline: idempotency → attachments → parse (deterministic first, AI only when unstructured) → validate → apply → record."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-1">
          {isWebhook ? (
            <>
              <div className="space-y-1.5">
                <Label className="text-[13px]">Event</Label>
                <Select value={eventId} onValueChange={setEventId}>
                  <SelectTrigger className="h-9 text-[13px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {WEBHOOK_EVENT_OPTIONS.filter((e) => !source.webhook_events?.length || source.webhook_events.includes(e.id)).map((e) => (
                      <SelectItem key={e.id} value={e.id}>{e.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-[13px]">External job ID</Label>
                <Input value={extId} onChange={(e) => setExtId(e.target.value)} className="font-mono text-xs" placeholder="e.g. AY-774201" />
                {knownIds.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {knownIds.map((id) => (
                      <button key={id} onClick={() => setExtId(id)} className={cn("rounded-full border px-2 py-0.5 font-mono text-[10px]", extId === id ? "border-emerald-300 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-500 hover:border-slate-300")}>
                        {id}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label className="text-[13px]">Email sample</Label>
                {samples.map((s, i) => (
                  <button key={i} onClick={() => setSampleIdx(i)} className={cn("w-full rounded-xl border p-2.5 text-left", sampleIdx === i ? "border-emerald-400 bg-emerald-50/60 ring-1 ring-emerald-300" : "border-slate-200 bg-white hover:border-slate-300")}>
                    <p className="text-[12px] font-bold text-slate-900">{s.subject}</p>
                    <p className="text-[10px] text-muted-foreground">{s.note}</p>
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-[11px] text-slate-600">
                <Switch checked={withAttachment} onCheckedChange={setWithAttachment} />
                Attach the demo job file (jobs.xlsx) — runs the attachment pipeline
              </label>
            </>
          )}
          {result && <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">{result}</div>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
          <Button onClick={send} disabled={busy || (!isWebhook && !samples.length)} className="bg-slate-900 text-white hover:bg-slate-800">
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Send{isWebhook ? " event" : " email"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Open VMS — secure portal session (credentials never exposed)        */
/* ------------------------------------------------------------------ */

function OpenVmsDialog({ source, onOpenChange }: { source: JobSource; onOpenChange: (o: boolean) => void }) {
  const [state, setState] = useState<{ status: string; steps: string[]; message: string } | null>(null);
  const [busy, setBusy] = useState(true);
  const [shownSteps, setShownSteps] = useState(0);

  useEffect(() => {
    apiFetch<{ status: string; steps: string[]; message: string }>(`/api/v1/admin/clients-v2/sources/${source.id}/open-portal`, { method: "POST" })
      .then((r) => {
        setState(r);
        setBusy(false);
      })
      .catch((e) => {
        setState({ status: "error", steps: [], message: e instanceof Error ? e.message : "Could not start the session" });
        setBusy(false);
      });
  }, [source.id]);

  useEffect(() => {
    if (!state) return;
    if (shownSteps >= state.steps.length) return;
    const t = setTimeout(() => setShownSteps((n) => n + 1), 550);
    return () => clearTimeout(t);
  }, [state, shownSteps]);

  const statusMeta: Record<string, { cls: string; label: string }> = {
    session_ready: { cls: "border-emerald-200 bg-emerald-50 text-emerald-800", label: "Secure session ready" },
    mfa_required: { cls: "border-amber-200 bg-amber-50 text-amber-800", label: "MFA verification required" },
    manual_fallback: { cls: "border-red-200 bg-red-50 text-red-700", label: "Automation unavailable — manual fallback" },
    error: { cls: "border-red-200 bg-red-50 text-red-700", label: "Error" },
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Open VMS portal — {source.label}</DialogTitle>
          <DialogDescription>Secure browser session. Stored credentials never leave the encrypted vault and are never displayed.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-1">
          {busy ? (
            <div className="flex items-center justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div>
          ) : state && (
            <>
              <div className="space-y-1.5">
                {state.steps.slice(0, shownSteps).map((s, i) => (
                  <p key={i} className="flex items-start gap-2 text-[12px] text-slate-700">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    {s}
                  </p>
                ))}
                {shownSteps < state.steps.length && <Loader2 className="ml-1 h-3.5 w-3.5 animate-spin text-slate-400" />}
              </div>
              {shownSteps >= state.steps.length && (
                <div className={cn("rounded-lg border px-3 py-2 text-[11px] font-semibold", statusMeta[state.status]?.cls)}>
                  {state.message}
                </div>
              )}
              {state.status === "manual_fallback" && (
                <p className="text-[11px] text-muted-foreground">Use “Upload file” on this source to bring in the latest portal export — the ingestion pipeline picks it up from there.</p>
              )}
              <p className="flex items-start gap-1.5 text-[10px] text-slate-400">
                <ShieldCheck className="mt-0.5 h-3 w-3 shrink-0" />
                Recruiters only ever see an “Open VMS” button — never username/password fields. MFA and CAPTCHA are never bypassed.
              </p>
            </>
          )}
        </div>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} className="bg-slate-900 text-white hover:bg-slate-800">Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Events dialog — the source's event log                              */
/* ------------------------------------------------------------------ */

const EVENT_STYLES: Record<string, string> = {
  new: "border-emerald-200 bg-emerald-50 text-emerald-700",
  updated: "border-sky-200 bg-sky-50 text-sky-700",
  hold: "border-amber-200 bg-amber-50 text-amber-700",
  reopened: "border-sky-200 bg-sky-50 text-sky-700",
  filled: "border-violet-200 bg-violet-50 text-violet-700",
  cancelled: "border-red-200 bg-red-50 text-red-600",
  closed: "border-slate-200 bg-slate-50 text-slate-600",
  status_changed: "border-indigo-200 bg-indigo-50 text-indigo-700",
  error: "border-red-200 bg-red-50 text-red-600",
  warning: "border-amber-200 bg-amber-50 text-amber-700",
  info: "border-slate-200 bg-slate-50 text-slate-500",
};

function EventsDialog({ source, onOpenChange }: { source: JobSource; onOpenChange: (o: boolean) => void }) {
  const [events, setEvents] = useState<SourceEventRow[] | null>(null);

  useEffect(() => {
    apiFetch<SourceEventRow[]>(`/api/v1/admin/clients-v2/sources/${source.id}/events`)
      .then(setEvents)
      .catch(() => setEvents([]));
  }, [source.id]);

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Source events — {source.label}</DialogTitle>
          <DialogDescription>Newest first — every job the feed created, updated, held or closed.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5 py-1">
          {events === null && <Skeleton className="h-40" />}
          {events?.length === 0 && (
            <p className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-[11px] text-muted-foreground">No events yet — run a sync, upload a file or send a test event</p>
          )}
          {events?.map((e) => (
            <div key={e.id} className="flex items-start gap-2 rounded-lg border border-slate-100 bg-white px-2.5 py-2">
              <span className={cn("mt-0.5 shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-bold uppercase", EVENT_STYLES[e.type] || EVENT_STYLES.info)}>
                {e.type.replace("_", " ")}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] text-slate-700">{e.detail}</p>
                <p className="text-[10px] text-slate-400">{timeShort(e.created_at)}{e.external_job_id ? ` · ${e.external_job_id}` : ""}</p>
              </div>
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} className="bg-slate-900 text-white hover:bg-slate-800">Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Runs dialog — RAW SOURCE RETENTION (§21): every ingestion event with */
/* reference, status, import statistics and mapping/parser versions.    */
/* ------------------------------------------------------------------ */

const RUN_STATUS_STYLES: Record<string, string> = {
  processed: "border-emerald-200 bg-emerald-50 text-emerald-700",
  partial: "border-amber-200 bg-amber-50 text-amber-700",
  failed: "border-red-200 bg-red-50 text-red-600",
  needs_mapping: "border-violet-200 bg-violet-50 text-violet-700",
  duplicate: "border-slate-200 bg-slate-50 text-slate-500",
  info: "border-slate-200 bg-slate-50 text-slate-500",
};

const RUN_KIND_LABELS: Record<string, string> = {
  api_sync: "API sync",
  webhook: "Webhook",
  email: "Email",
  file_upload: "File upload",
};

function RunsDialog({ source, onOpenChange }: { source: JobSource; onOpenChange: (o: boolean) => void }) {
  const [runs, setRuns] = useState<IngestRunRow[] | null>(null);

  useEffect(() => {
    apiFetch<IngestRunRow[]>(`/api/v1/admin/clients-v2/sources/${source.id}/runs`)
      .then(setRuns)
      .catch(() => setRuns([]));
  }, [source.id]);

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Ingestion runs — {source.label}</DialogTitle>
          <DialogDescription>Newest first — every ingestion attempt with its raw source reference, status and import statistics (no credentials are stored).</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5 py-1">
          {runs === null && <Skeleton className="h-40" />}
          {runs?.length === 0 && (
            <p className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-[11px] text-muted-foreground">No runs yet — sync, upload a file, or send a test event/email</p>
          )}
          {runs?.map((r) => (
            <div key={r.id} className="rounded-lg border border-slate-100 bg-white px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={cn("rounded-full border px-1.5 py-0.5 text-[9px] font-bold uppercase", RUN_STATUS_STYLES[r.status] || RUN_STATUS_STYLES.info)}>{r.status.replace("_", " ")}</span>
                <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-600">{RUN_KIND_LABELS[r.kind] || r.kind}</span>
                <span className="ml-auto text-[10px] text-slate-400">{timeShort(r.received_at)}</span>
              </div>
              {r.source_reference && <p className="mt-1 truncate font-mono text-[10px] text-slate-500" title={r.source_reference}>ref: {r.source_reference}</p>}
              <p className="text-[11px] text-slate-700">{r.message || r.error}</p>
              <p className="mt-0.5 text-[10px] text-slate-400">
                {Object.entries(r.stats || {}).length > 0
                  ? Object.entries(r.stats).map(([k, v]) => `${k}: ${v}`).join(" · ")
                  : "no import stats"}
                {` · parser ${r.parser_version}${r.mapping_version ? ` · mapping v${r.mapping_version}` : ""}`}
              </p>
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} className="bg-slate-900 text-white hover:bg-slate-800">Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

