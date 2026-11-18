/* ---------- v105 — SHARED SANDBOX NOTIFICATION CENTER ---------- */

/** v105 — the deduped ingestion notification center, extracted from the
 *  platform Clients page so BOTH it and the per-Organisation console can
 *  render it (the console passes an org-filtered list). */
function IngestionNotificationCenter({
  items,
  onResolve,
  scopeLabel,
}: {
  items: SandboxNotificationItem[];
  onResolve: (id: string) => void;
  scopeLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Card className="border-indigo-200/80 bg-gradient-to-r from-indigo-50/60 to-transparent p-0 shadow-sm">
      <button className="flex w-full items-center gap-3 p-3 text-left" onClick={() => setOpen((o) => !o)}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
          <Bell className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-slate-900">
            Ingestion notifications
            {items.some((n) => !n.resolved) && (
              <span className="ml-2 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{items.filter((n) => !n.resolved).length} open</span>
            )}
          </span>
          <span className="block text-xs text-muted-foreground">
            {scopeLabel ? `${scopeLabel} — ` : ""}mapping reviews · format changes · failed imports · source tests — deduped, resolvable, mock email delivery (no real email is sent)
          </span>
        </span>
        <Inbox className={cn("h-4 w-4 text-slate-400 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="max-h-72 space-y-1.5 overflow-y-auto border-t border-indigo-100 p-3">
          {!items.length && (
            <p className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-muted-foreground">
              No ingestion notifications yet — they appear when a mapping needs review, an import fails or a source test fails.
            </p>
          )}
          {items.map((n) => (
            <div key={n.id} className={cn("rounded-lg border px-3 py-2", n.resolved ? "border-slate-100 bg-slate-50/60 opacity-70" : n.severity === "error" ? "border-red-200 bg-red-50/60" : n.severity === "warning" ? "border-amber-200 bg-amber-50/60" : "border-emerald-200 bg-emerald-50/60")}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn("rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase",
                  n.severity === "error" ? "bg-red-100 text-red-600" : n.severity === "warning" ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700")}>
                  {n.issue_type.replace(/_/g, " ")}
                </span>
                <p className="min-w-0 flex-1 truncate text-[12px] font-semibold text-slate-800">{n.title}</p>
                <span className="text-[10px] text-slate-400">{format(new Date(n.created_at), "MMM d, h:mm a")}</span>
                {!n.resolved && (
                  <Button size="sm" variant="outline" className="h-6 text-[10px]" onClick={() => onResolve(n.id)}>Resolve</Button>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-600">{n.message}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[10px] text-slate-400">
                <span>{n.client} · {n.source_label}</span>
                <span className="inline-flex items-center gap-1">
                  <Mail className="h-3 w-3" />
                  {n.email_delivery === "mock_delivered" ? `Mock email delivered → ${n.email_to} (sandbox — no real email sent)` : n.email_delivery === "mock_queued" ? "Mock email queued (sandbox)" : "Email delivery disabled"}
                </span>
                {n.resolved && <span className="font-semibold text-emerald-600">Resolved</span>}
              </p>
            </div>
          ))}
          {items.length > 0 && (
            <p className="pt-1 text-[10px] text-slate-400">Sandbox note: notifications persist in this browser profile only. Real email delivery plugs into the same adapter in production.</p>
          )}
        </div>
      )}
    </Card>
  );
}

/* ---------- v105 — FILE IMPORT TEST FLOW (Super Admin only) ---------- */

interface FilePlanResult {
  action: "import_saved" | "import_compatible" | "needs_mapping" | "review_required" | "invalid";
  reason: string;
  file_type: string;
  fingerprint: string;
  mapping_version: number | null;
  mapping: Record<string, string> | null;
  headers: string[];
  missing_saved_columns: string[];
  suggestion: { mapping: Record<number, string>; confidence: Record<number, string>; unmapped: string[]; missing_required: string[]; ai_used: boolean } | null;
}

const CONFIDENCE_META: Record<string, { label: string; cls: string }> = {
  exact: { label: "High confidence", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  alias: { label: "High confidence", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  inferred: { label: "Uncertain — review", cls: "border-amber-200 bg-amber-50 text-amber-700" },
  none: { label: "", cls: "" },
};

/** v105 — the File Import test: upload a sample file → structure plan →
 *  confidence-mapped columns → 3-row preview → approve & import (saves the
 *  versioned mapping) or import with the saved mapping. MOVED from the org
 *  admin console — field-mapping administration is a SUPER ADMIN duty. */
function FileImportDialog({
  client,
  clientLabel,
  orgId,
  onClose,
  onSaved,
}: {
  client: string;
  clientLabel: string;
  orgId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [sheets, setSheets] = useState<ParsedJobSheet[] | null>(null);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [fileName, setFileName] = useState("");
  const [parsing, setParsing] = useState(false);
  const [plan, setPlan] = useState<FilePlanResult | null>(null);
  const [planning, setPlanning] = useState(false);
  const [mapping, setMapping] = useState<Record<number, string>>({});
  const [confidence, setConfidence] = useState<Record<number, string>>({});
  const [fullSnapshot, setFullSnapshot] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{ added: number; updated: number; closed: number; invalid: number; duplicates: number; snapshot_id: string | null; feed_mode: string; invalid_rows: { row: number; reason: string }[] } | null>(null);
  const [savedVersion, setSavedVersion] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const sheet: ParsedJobSheet | null = sheets && sheets[sheetIdx] ? sheets[sheetIdx] : null;

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setParsing(true);
    setPlan(null);
    setResult(null);
    setSavedVersion(null);
    try {
      const parsed = await parseJobWorkbook(file);
      if (!parsed.sheets.length) {
        toast.error("Nothing readable in this file — try exporting it as XLSX or CSV");
        return;
      }
      setSheets(parsed.sheets);
      setSheetIdx(0);
      setFileName(file.name);
      await runPlan(parsed.sheets[0], file.name, parsed.sheets.map((s) => s.name));
    } catch (e: any) {
      toast.error(e?.message || "Could not parse the file");
    } finally {
      setParsing(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function runPlan(sh: ParsedJobSheet, fname: string, allSheets: string[]) {
    setPlanning(true);
    try {
      const p = await apiFetch<FilePlanResult>("/api/v1/admin/clients/sources/file-plan", {
        method: "POST",
        body: JSON.stringify({
          client,
          org_id: orgId,
          source: "file_feed",
          filename: fname,
          file_type: (fname.toLowerCase().split(".").pop() || "xlsx").slice(0, 5),
          sheet_names: allSheets,
          headers: sh.headers,
          rows: sh.rows.slice(0, 25),
        }),
      });
      setPlan(p);
      if (p.mapping) {
        const byIdx: Record<number, string> = {};
        const conf: Record<number, string> = {};
        p.headers.forEach((h, i) => {
          const hit = Object.entries(p.mapping!).find(([k]) => k.toLowerCase().replace(/[^a-z0-9]/g, "") === h.toLowerCase().replace(/[^a-z0-9]/g, ""));
          if (hit) { byIdx[i] = hit[1]; conf[i] = "exact"; }
        });
        setMapping(byIdx);
        setConfidence(conf);
      } else if (p.suggestion) {
        setMapping(p.suggestion.mapping);
        setConfidence(p.suggestion.confidence as Record<number, string>);
      } else {
        setMapping({});
        setConfidence({});
      }
    } catch (e: any) {
      toast.error(e?.message || "Could not plan the import");
    } finally {
      setPlanning(false);
    }
  }

  function pickSheet(i: number) {
    setSheetIdx(i);
    setResult(null);
    setSavedVersion(null);
    if (sheets && sheets[i]) void runPlan(sheets[i], fileName, sheets.map((s) => s.name));
  }

  function mappingByHeader(): Record<string, string> {
    const out: Record<string, string> = {};
    if (!sheet) return out;
    Object.entries(mapping).forEach(([idx, field]) => {
      const h = sheet.headers[Number(idx)];
      if (h && field) out[h] = field;
    });
    return out;
  }

  const hasIdentity = Object.values(mapping).includes("job_id");
  const unmappedCols = sheet ? sheet.headers.map((h, i) => ({ h, i })).filter(({ h, i }) => h && !mapping[i]) : [];
  const previewJobs = sheet && hasIdentity
    ? buildImportPreviewJobs(sheet, mapping, { defaultClient: clientLabel || client }, 3)
    : [];

  async function approveAndImport() {
    if (!sheet || !plan) return;
    if (!hasIdentity) {
      toast.error("Map one column to Job ID — jobs are matched by client + Job ID");
      return;
    }
    setImporting(true);
    try {
      const saveRes = await apiFetch<{ version: number }>("/api/v1/admin/clients/sources/file-mapping", {
        method: "POST",
        body: JSON.stringify({
          client,
          org_id: orgId,
          source: "file_feed",
          filename: fileName,
          file_type: plan.file_type,
          sheet_names: sheets?.map((s) => s.name) || [sheet.name],
          headers: sheet.headers,
          mapping: mappingByHeader(),
          source_type: plan.suggestion?.ai_used ? "ai_suggested" : "manual",
        }),
      });
      setSavedVersion(saveRes.version);
      const r = await apiFetch<{ added: number; updated: number; closed: number; invalid: number; duplicates: number; snapshot_id: string | null; feed_mode: string; invalid_rows: { row: number; reason: string }[] }>("/api/v1/admin/clients/sources/file-import", {
        method: "POST",
        body: JSON.stringify({
          client,
          org_id: orgId,
          source: "file_feed",
          filename: fileName,
          sheet_name: sheet.name,
          file_type: plan.file_type,
          headers: sheet.headers,
          rows: sheet.rows,
          mapping: mappingByHeader(),
          feed_mode: fullSnapshot ? "full_snapshot" : "incremental",
          approve_mapping: true,
        }),
      });
      setResult(r);
      toast.success(`${r.added} new · ${r.updated} updated${r.closed ? ` · ${r.closed} closed` : ""}${r.invalid ? ` · ${r.invalid} invalid` : ""} — mapping v${saveRes.version} saved for next time`);
      onSaved();
    } catch (e: any) {
      toast.error(e?.message || "Import failed");
    } finally {
      setImporting(false);
    }
  }

  async function importWithSaved() {
    if (!sheet || !plan) return;
    setImporting(true);
    try {
      const r = await apiFetch<{ added: number; updated: number; closed: number; invalid: number; duplicates: number; snapshot_id: string | null; feed_mode: string; invalid_rows: { row: number; reason: string }[] }>("/api/v1/admin/clients/sources/file-import", {
        method: "POST",
        body: JSON.stringify({
          client,
          org_id: orgId,
          source: "file_feed",
          filename: fileName,
          sheet_name: sheet.name,
          file_type: plan.file_type,
          headers: sheet.headers,
          rows: sheet.rows,
          mapping: plan.mapping || mappingByHeader(),
          feed_mode: fullSnapshot ? "full_snapshot" : "incremental",
          approve_mapping: false,
        }),
      });
      setResult(r);
      setSavedVersion(plan.mapping_version);
      toast.success(`${r.added} new · ${r.updated} updated${r.closed ? ` · ${r.closed} closed` : ""}${r.invalid ? ` · ${r.invalid} invalid` : ""} — saved mapping v${plan.mapping_version} applied`);
      onSaved();
    } catch (e: any) {
      toast.error(e?.message || "Import failed");
    } finally {
      setImporting(false);
    }
  }

  const banner =
    !plan ? null
    : plan.action === "import_saved" ? { cls: "border-emerald-200 bg-emerald-50 text-emerald-800", icon: Check, text: plan.reason }
    : plan.action === "import_compatible" ? { cls: "border-emerald-200 bg-emerald-50 text-emerald-800", icon: Check, text: plan.reason }
    : plan.action === "needs_mapping" ? { cls: "border-violet-200 bg-violet-50 text-violet-800", icon: Sparkles, text: plan.reason }
    : plan.action === "review_required" ? { cls: "border-amber-300 bg-amber-50 text-amber-900", icon: AlertTriangle, text: plan.reason }
    : { cls: "border-red-200 bg-red-50 text-red-700", icon: AlertTriangle, text: plan.reason };

  const BannerIcon = banner?.icon || Check;

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>File Import — {clientLabel || client}</DialogTitle>
          <DialogDescription>
            Drop the client&apos;s job file. The structure is fingerprinted (file type + sheets + columns — the filename does
            not matter), so the same layout never asks twice and a real format change always asks before importing.
          </DialogDescription>
        </DialogHeader>

        {!sheets && (
          <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-slate-200 py-8">
            <FileSpreadsheet className="h-8 w-8 text-slate-300" />
            <p className="text-[13px] font-semibold text-slate-700">Drop the job file</p>
            <p className="text-[11px] text-muted-foreground">XLSX · XLS · CSV — multiple worksheets supported · any layout · any filename</p>
            <div className="flex gap-2">
              <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => handleFile(e.target.files?.[0])} />
              <Button size="sm" onClick={() => fileRef.current?.click()} disabled={parsing}>
                {parsing ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-2 h-3.5 w-3.5" />}Choose file
              </Button>
            </div>
          </div>
        )}

        {sheets && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <b>{fileName}</b> · {sheet?.rows.length || 0} rows · {sheet?.headers.length || 0} columns
              {(sheets?.length || 0) > 1 && (
                <Select value={String(sheetIdx)} onValueChange={(v) => pickSheet(Number(v))}>
                  <SelectTrigger className="h-7 w-44 text-[11px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(sheets || []).map((s, i) => <SelectItem key={s.name} value={String(i)}>Sheet: {s.name} ({s.rows.length} rows)</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
              <button className="ml-auto font-semibold text-indigo-600 hover:underline" onClick={() => { setSheets(null); setPlan(null); setResult(null); }}>choose another file</button>
            </div>

            {planning && <p className="flex items-center gap-2 text-[11px] text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" />Checking the structure against saved mappings…</p>}

            {banner && (
              <p className={cn("flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] font-semibold", banner.cls)}>
                <BannerIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {banner.text}
              </p>
            )}

            {plan && plan.action !== "invalid" && (
              <>
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold text-slate-700">
                    Column mapping {savedVersion ? <span className="font-normal text-emerald-600">— saved as v{savedVersion}</span> : plan.mapping_version ? <span className="font-normal text-slate-400">— from saved v{plan.mapping_version}</span> : ""}
                  </p>
                  <div className="max-h-52 overflow-auto rounded-lg border border-slate-200">
                    <table className="w-full text-[11px]">
                      <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                        <tr><th className="px-2 py-1.5">Column</th><th className="px-2 py-1.5">First row</th><th className="px-2 py-1.5">Confidence</th><th className="px-2 py-1.5">Maps to</th></tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sheet!.headers.map((h, i) => (
                          <tr key={`${h}-${i}`}>
                            <td className="px-2 py-1 font-mono text-slate-700">{h || <span className="text-slate-300">(unnamed)</span>}</td>
                            <td className="max-w-[140px] truncate px-2 py-1 text-slate-500">{String(sheet!.rows[0]?.[i] ?? "—")}</td>
                            <td className="px-2 py-1">
                              {CONFIDENCE_META[confidence[i]]?.label ? (
                                <span className={cn("rounded-full border px-1.5 py-0.5 text-[9px] font-semibold", CONFIDENCE_META[confidence[i]].cls)}>{CONFIDENCE_META[confidence[i]].label}</span>
                              ) : <span className="text-slate-300">—</span>}
                            </td>
                            <td className="px-2 py-1">
                              <Select value={mapping[i] || "__none__"} onValueChange={(v) => setMapping((m) => ({ ...m, [i]: v === "__none__" ? "" : v }))}>
                                <SelectTrigger className="h-7 w-44 text-[11px]"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="__none__">— ignore —</SelectItem>
                                  {EXCEL_FIELD_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}{o.value === "job_id" ? " ★" : ""}</SelectItem>)}
                                </SelectContent>
                              </Select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-slate-500">
                    <span>★ Job ID — jobs are matched by client + Job ID, never by name</span>
                    {unmappedCols.length > 0 && <span className="text-amber-600">{unmappedCols.length} column{unmappedCols.length === 1 ? "" : "s"} left unmapped (they are ignored)</span>}
                    {plan.suggestion?.missing_required?.length ? <span className="text-amber-600">Missing: {plan.suggestion.missing_required.join(", ")}</span> : null}
                  </div>
                </div>

                {hasIdentity && previewJobs.length > 0 && (
                  <div className="rounded-lg border border-slate-200">
                    <p className="border-b border-slate-100 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-400">Preview — first {previewJobs.length} jobs as they will appear in the Jobs list</p>
                    <div className="max-h-44 overflow-auto">
                      <table className="w-full text-[11px]">
                        <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                          <tr>
                            <th className="px-2 py-1">Job ID</th>
                            <th className="px-2 py-1">Profession</th>
                            <th className="px-2 py-1">Facility</th>
                            <th className="px-2 py-1">Shift</th>
                            <th className="px-2 py-1">Weekly Gross</th>
                            <th className="px-2 py-1">BR</th>
                            <th className="px-2 py-1">Start</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {previewJobs.map((p, i) => (
                            <tr key={i}>
                              <td className="px-2 py-1 font-mono">{p.internal_job_id ?? "—"}</td>
                              <td className="px-2 py-1">{[p.profession, p.specialty].filter(Boolean).join(" · ") || "—"}</td>
                              <td className="max-w-[140px] truncate px-2 py-1">{p.facility}{p.location ? ` · ${p.location}` : ""}</td>
                              <td className="px-2 py-1">{p.shift_time || "—"}{p.guaranteed_hours ? ` · ${p.guaranteed_hours}h/wk` : ""}</td>
                              <td className="px-2 py-1">{p.weekly_gross != null ? `$${Math.round(p.weekly_gross).toLocaleString("en-US")}` : "—"}</td>
                              <td className="px-2 py-1">{p.bill_rate != null ? `$${p.bill_rate}/hr` : "—"}</td>
                              <td className="px-2 py-1">{p.start_date || "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <label className="flex items-center gap-2 text-[11px] text-slate-600">
                  <Switch checked={fullSnapshot} onCheckedChange={setFullSnapshot} />
                  This file is a complete, validated FULL SNAPSHOT — close this source&apos;s jobs missing from it (history preserved). Incremental files never close anything.
                </label>

                {result && (
                  <div className="space-y-1.5">
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800">
                      <b>Imported</b> — <b>{result.added} new</b> · {result.updated} updated · <b>{result.closed} closed</b>{result.duplicates ? ` · ${result.duplicates} duplicates` : ""}{result.invalid ? ` · ${result.invalid} invalid` : ""} · {result.feed_mode === "full_snapshot" ? `full snapshot ${result.snapshot_id || ""}` : "incremental (nothing auto-closed)"}
                    </div>
                    {result.invalid_rows?.length > 0 && (
                      <details className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5">
                        <summary className="cursor-pointer text-[11px] font-semibold text-amber-700">{result.invalid_rows.length} skipped row{result.invalid_rows.length === 1 ? "" : "s"} — reasons</summary>
                        <ul className="mt-1 space-y-0.5">
                          {result.invalid_rows.slice(0, 8).map((r, i) => <li key={i} className="text-[10px] text-amber-700">Row {r.row}: {r.reason}</li>)}
                        </ul>
                      </details>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
          {plan && plan.action !== "invalid" && (
            plan.mapping ? (
              <Button onClick={importWithSaved} disabled={importing || planning} className="bg-indigo-950 text-white hover:bg-indigo-900">
                {importing ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-2 h-3.5 w-3.5" />}
                Import with saved mapping{plan.mapping_version ? ` v${plan.mapping_version}` : ""}
              </Button>
            ) : (
              <Button onClick={approveAndImport} disabled={importing || planning || !hasIdentity} className="bg-indigo-950 text-white hover:bg-indigo-900">
                {importing ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-2 h-3.5 w-3.5" />}
                Approve mapping &amp; import
              </Button>
            )
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
