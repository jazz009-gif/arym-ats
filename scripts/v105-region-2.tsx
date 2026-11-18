/* ---------- v105 — ONE CLIENT CARD (global page + organisation console) ---------- */

const STATUS_CHIP_CLIENT: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700",
  paused: "bg-amber-50 text-amber-700",
  archived: "bg-slate-100 text-slate-500",
};

/** v105 — the single client card both Super Admin surfaces render: the row
 *  summary (three category chips) + the expandable technical panel with the
 *  THREE integration categories. All sandbox logic (tests, simulations,
 *  webhook inside API, email forwarding inside Email, file-import mapping
 *  flow) lives here and nowhere else. */
export function SuperClientCard({
  row,
  demoOrgId,
  expanded,
  onToggle,
  onEdit,
  onSaved,
  onNotificationsChanged,
  showOrgName,
}: {
  row: SuperClientRow;
  demoOrgId: string | null;
  expanded: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onSaved: () => void;
  onNotificationsChanged: () => void;
  showOrgName?: boolean;
}) {
  const [draft, setDraft] = useState<ClientIntegrations | null>(null);
  const [saving, setSaving] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [testing, setTesting] = useState<string | null>(null); // `${row.id}|${source}`
  const [testResult, setTestResult] = useState<{ key: string; ok: boolean; message: string; detail: string } | null>(null);
  const [emailScenario, setEmailScenario] = useState<string>("");
  const [fileImportOpen, setFileImportOpen] = useState(false);
  const prevExp = useRef(false);

  // Seed the editable draft when the card EXPANDS (not on every reload —
  // in-progress edits must survive an unrelated background refresh).
  useEffect(() => {
    if (expanded && !prevExp.current) {
      const d = JSON.parse(JSON.stringify(row.integrations)) as ClientIntegrations;
      if (!d.email_thread) d.email_thread = { enabled: false, address: "" };
      if (!d.email_inbox) d.email_inbox = { enabled: false, address: "" };
      if (!d.file_feed) d.file_feed = { enabled: false };
      if (!d.api_sandbox) d.api_sandbox = { source_name: `${row.display_name || row.client} — job orders API`, provider: "generic_rest", base_url: "", endpoint_path: "", auth_type: "api_key", credential_masked: "sk_test_••••demo", sample_json: "", external_id_field: "id", pagination: "none", page_size: 25, scenario: "success" };
      if (!d.email_sandbox) d.email_sandbox = { source_name: `${row.display_name || row.client} — job-order emails`, sender_allowlist: "", forward_address: "", sample_subject: "", sample_body: "", process_attachments: true, external_id_field: "Job ID" };
      if (!d.source_state) d.source_state = {};
      setDraft(d);
      setShowKey(false);
      setShowSecret(false);
      setTestResult(null);
      setEmailScenario("");
    }
    if (!expanded) setDraft(null);
    prevExp.current = expanded;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);

  async function save() {
    if (!draft) return;
    if (draft.webhook.enabled && !draft.webhook.url.trim()) {
      toast.error("Webhook URL is required to enable the webhook");
      return;
    }
    if (draft.email_thread?.enabled && !draft.email_thread.address.trim()) {
      toast.error("Email thread address is required to enable the email integration");
      return;
    }
    setSaving(true);
    try {
      const d = await apiFetch<{ success: boolean; integrations: ClientIntegrations }>("/api/v1/super/clients", {
        method: "PATCH",
        body: JSON.stringify({ id: row.id, integrations: draft }),
      });
      setDraft(d.integrations);
      toast.success(`${row.client} integrations saved`);
      onSaved();
    } catch (e: any) {
      toast.error(e.message || "Could not save the integrations");
    } finally {
      setSaving(false);
    }
  }

  /** TEST CONNECTION in sandbox simulation mode. A passed mock test NEVER
   *  claims a real provider was contacted. */
  async function testSource(source: string, scenario?: string) {
    const key = `${row.id}|${source}`;
    setTesting(key);
    setTestResult(null);
    try {
      const r = await apiFetch<{ ok: boolean; message: string; detail: string; sandbox: boolean }>("/api/v1/admin/clients/sources/test", {
        method: "POST",
        body: JSON.stringify({ client: row.job_list_name || row.client, org_id: row.org_id, source, scenario: scenario || draft?.api_sandbox?.scenario || "success" }),
      });
      setTestResult({ key, ok: r.ok, message: r.message, detail: r.detail });
      if (r.ok) toast.success(`Test passed — ${r.message}`);
      else toast.error(`Test failed — ${r.message}`);
      onNotificationsChanged();
      onSaved();
    } catch (e: any) {
      toast.error(e.message || "Test failed");
    } finally {
      setTesting(null);
    }
  }

  /** TEST IMPORT: run the mock provider payload through the SHARED pipeline. */
  async function testImport(source: string) {
    const key = `${row.id}|${source}`;
    setTesting(key);
    setTestResult(null);
    try {
      const r = await apiFetch<{ message: string; added: number; updated: number; unchanged: number; invalid: number; sandbox: boolean; provider: string }>("/api/v1/admin/clients/sources/test-import", {
        method: "POST",
        body: JSON.stringify({ client: row.job_list_name || row.client, org_id: row.org_id, source }),
      });
      setTestResult({ key, ok: true, message: `${r.added} new · ${r.updated} updated · ${r.unchanged} unchanged`, detail: r.message });
      toast.success(`Test import — ${r.added} new · ${r.updated} updated (sandbox)`);
      onNotificationsChanged();
      onSaved();
    } catch (e: any) {
      toast.error(e.message || "Test import failed");
    } finally {
      setTesting(null);
    }
  }

  /** simulate an incoming email (6 sandbox scenarios). */
  async function simulateEmail(source: string, scenario: string) {
    const key = `${row.id}|${source}`;
    setTesting(key);
    setTestResult(null);
    try {
      const r = await apiFetch<{ message: string; sandbox: boolean; applied?: boolean; duplicate?: boolean; added?: number }>("/api/v1/admin/clients/sources/email-simulate", {
        method: "POST",
        body: JSON.stringify({ client: row.job_list_name || row.client, org_id: row.org_id, source, scenario }),
      });
      setTestResult({ key, ok: r.applied !== false, message: r.duplicate ? "Duplicate — skipped" : r.applied ? "Applied" : "Logged", detail: r.message });
      if (r.applied === false) toast.warning(r.message.slice(0, 140));
      else toast.success(r.message.slice(0, 140));
      onNotificationsChanged();
      onSaved();
    } catch (e: any) {
      toast.error(e.message || "Simulation failed");
    } finally {
      setTesting(null);
    }
  }

  function copyText(text: string, what: string) {
    navigator.clipboard?.writeText(text).then(
      () => toast.success(`${what} copied`),
      () => toast.error("Copy failed"),
    );
  }

  const apiOn = !!row.integrations.api.enabled || !!row.integrations.webhook.enabled;
  const emailOn = !!row.integrations.email_thread?.enabled || !!row.integrations.email_inbox?.enabled;
  const fileOn = !!row.integrations.file_feed?.enabled;
  const mappingReview = !!(row.integrations.source_state && Object.values(row.integrations.source_state).some((s) => s.mapping_review));
  const st = (k: string) => row.integrations.source_state?.[k];
  const inDemoOrg = row.org_id === demoOrgId;

  return (
    <Card className={cn("border-slate-200/80 transition-colors", expanded && "border-indigo-200")}>
      <button
        className="flex w-full flex-wrap items-center gap-4 p-4 text-left hover:bg-slate-50/60"
        onClick={onToggle}
      >
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-[11px] font-bold text-indigo-700">
          {row.client.slice(0, 2).toUpperCase()}
        </div>
        <div className="min-w-[180px] flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-slate-900">
            {row.display_name || row.client}
            <span className={cn("rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide", PLAN_TONE[(row.org_plan as SuperPlan) || "growth"])}>{row.org_plan}</span>
            <span className={cn("rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide", STATUS_CHIP_CLIENT[(row.status || "active") as "active" | "paused" | "archived"])}>{row.status || "active"}</span>
          </p>
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            {showOrgName && <><span>{row.org_name}</span><span className="text-slate-300">·</span></>}
            <span>
              {row.integrations?.last_sync_at
                ? `Last sync ${formatDistanceToNow(new Date(row.integrations.last_sync_at), { addSuffix: true })}`
                : "Never synced"}
            </span>
            {(row.contacts_count || 0) > 0 && (
              <>
                <span className="text-slate-300">·</span>
                <span>{row.contacts_count} contact{row.contacts_count === 1 ? "" : "s"}</span>
              </>
            )}
            {(row.integrations?.faults || []).length > 0 && (
              <>
                <span className="text-slate-300">·</span>
                <span className="inline-flex items-center gap-1 font-semibold text-amber-600">
                  <AlertTriangle className="h-3 w-3" /> {row.integrations!.faults![0]}
                </span>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {/* v105 — the THREE integration categories (webhook folded into API) */}
          <IntegrationChip on={apiOn} label="API" />
          <IntegrationChip on={emailOn} label="Email" />
          <IntegrationChip on={fileOn} label="File Import" />
          {mappingReview && (
            <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700" title="A source's structure changed — approve the updated mapping">
              <AlertTriangle className="h-3 w-3" /> Mapping review
            </span>
          )}
        </div>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-slate-400 transition-transform", expanded && "rotate-180")} />
      </button>

      {expanded && draft && (
        <div className="border-t border-slate-100 p-4">
          {/* client details (job-list name / website / contacts) */}
          <div className="mb-4 rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold text-slate-900">Client details</p>
              <Button size="sm" variant="outline" className="h-8" onClick={onEdit}>
                <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit details
              </Button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">In job list as</p>
                <p className="font-medium text-slate-700">{row.job_list_name || row.client}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Website</p>
                <p className="truncate font-medium text-slate-700">{row.website || "—"}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Last sync</p>
                <p className="font-medium text-slate-700">
                  {row.integrations?.last_sync_at ? formatDistanceToNow(new Date(row.integrations.last_sync_at), { addSuffix: true }) : "—"}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Contacts</p>
                <p className="font-medium text-slate-700">{row.contacts_count ? `${row.contacts_count} on file` : "—"}</p>
              </div>
            </div>
            {!!(row.contacts || []).length && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {row.contacts!.map((ct) => (
                  <span key={ct.id} className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600" title={[ct.role, ct.email, ct.phone].filter(Boolean).join(" · ")}>
                    {ct.name || ct.email}
                  </span>
                ))}
              </div>
            )}
          </div>

          {!inDemoOrg && (
            <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-800">
              <b>Sandbox limit</b> — live job data exists only in the demo workspace. This organisation&apos;s settings, mappings
              and statuses save per organisation, but job imports and email simulations only run for the demo organisation&apos;s clients.
            </p>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* ============ 1. API INTEGRATION (pull + webhook push inside) ============
                The technical configuration lives HERE and nowhere else.
                The Agency Admin only sees a green "API" status chip. */}
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/30 p-4 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <FlaskConical className="h-4 w-4 text-indigo-600" /> API Integration
                  <span className="rounded-full border border-indigo-200 bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-indigo-700">Sandbox Simulation</span>
                  <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-500">Mock Connection</span>
                  <span className="hidden rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-500 sm:inline">Not Connected to Live Provider</span>
                </p>
                <Switch
                  checked={draft.api.enabled}
                  onCheckedChange={(v) => setDraft({ ...draft, api: { ...draft.api, enabled: v } })}
                />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Configure the client&apos;s job-orders API, then verify it with mock scenarios. A passed test proves the PIPELINE works — it never proves a real provider was contacted. The Agency Admin only sees &ldquo;API connected&rdquo;.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs">Source name</Label>
                  <Input
                    value={draft.api_sandbox?.source_name || ""}
                    onChange={(e) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, source_name: e.target.value } })}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Base URL</Label>
                    <Input
                      value={draft.api_sandbox?.base_url || ""}
                      onChange={(e) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, base_url: e.target.value } })}
                      placeholder="https://api.client.com"
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Endpoint path</Label>
                    <Input
                      value={draft.api_sandbox?.endpoint_path || ""}
                      onChange={(e) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, endpoint_path: e.target.value } })}
                      placeholder="/v2/job-orders"
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Auth type</Label>
                    <Select value={draft.api_sandbox?.auth_type || "api_key"} onValueChange={(v) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, auth_type: v } })}>
                      <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="api_key">API key</SelectItem>
                        <SelectItem value="bearer">Bearer token</SelectItem>
                        <SelectItem value="oauth2">OAuth2</SelectItem>
                        <SelectItem value="basic">Basic auth</SelectItem>
                        <SelectItem value="none">None</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Placeholder credentials</Label>
                    <Input
                      value={draft.api_sandbox?.credential_masked || ""}
                      onChange={(e) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, credential_masked: e.target.value } })}
                      placeholder="sk_test_••••1234"
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">External Job ID field</Label>
                    <Input
                      value={draft.api_sandbox?.external_id_field || ""}
                      onChange={(e) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, external_id_field: e.target.value } })}
                      placeholder="positionId"
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Pagination</Label>
                    <Select value={draft.api_sandbox?.pagination || "none"} onValueChange={(v) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, pagination: v as any } })}>
                      <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">None</SelectItem>
                        <SelectItem value="page">Page / limit</SelectItem>
                        <SelectItem value="cursor">Cursor</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Sample JSON response (what the sandbox returns)</Label>
                  <textarea
                    value={draft.api_sandbox?.sample_json || ""}
                    onChange={(e) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, sample_json: e.target.value } })}
                    placeholder='{ "jobs": [ { "id": "12345", "title": "RN ICU", … } ] }'
                    className="h-16 w-full resize-y rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-700 outline-none focus:border-indigo-300"
                  />
                  <p className="text-[10px] text-slate-400">Leave empty to use the built-in provider template payload (Aya / HWL / Medefis / Generic REST).</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-indigo-100 bg-white px-3 py-2">
                <Label className="text-xs font-semibold">Test scenario</Label>
                <Select value={draft.api_sandbox?.scenario || "success"} onValueChange={(v) => setDraft({ ...draft, api_sandbox: { ...draft.api_sandbox!, scenario: v } })}>
                  <SelectTrigger className="h-8 w-52 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {API_SCENARIOS.map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Button size="sm" variant="outline" className="h-8" disabled={testing === `${row.id}|api`} onClick={() => testSource("api")}>
                  {testing === `${row.id}|api` ? <Loader2 className="mr-1.5 h-3 w-3 animate-spin" /> : <Zap className="mr-1.5 h-3 w-3" />}Test connection
                </Button>
                <Button size="sm" variant="outline" className="h-8" disabled={testing === `${row.id}|api`} onClick={() => testImport("api")}>
                  {testing === `${row.id}|api` ? <Loader2 className="mr-1.5 h-3 w-3 animate-spin" /> : <FlaskConical className="mr-1.5 h-3 w-3" />}Test import
                </Button>
                {(st("api")?.last_test) && (
                  <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", st("api")!.last_test!.ok ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-600")}>
                    {st("api")!.last_test!.ok ? "Test Passed" : "Test Failed"} · {formatDistanceToNow(new Date(st("api")!.last_test!.at), { addSuffix: true })}
                  </span>
                )}
              </div>
              {testResult?.key === `${row.id}|api` && (
                <div className={cn("mt-2 rounded-lg border px-3 py-2 text-[11px]", testResult.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700")}>
                  <b>{testResult.message}</b> — {testResult.detail}
                </div>
              )}
              {st("api")?.last_attempt && (
                <p className="mt-1.5 text-[10px] text-slate-400">
                  Last import attempt {formatDistanceToNow(new Date(st("api")!.last_attempt!), { addSuffix: true })}
                  {st("api")!.last_success ? ` · last successful import ${formatDistanceToNow(new Date(st("api")!.last_success!), { addSuffix: true })}` : ""}
                  {st("api")!.added ? ` · ${st("api")!.added} jobs added / ${st("api")!.updated} updated lifetime` : ""}
                </p>
              )}

              {/* ---- Webhook (push) — INSIDE the API Integration ---- */}
              <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-2 text-[13px] font-bold text-slate-900">
                    <Webhook className="h-3.5 w-3.5 text-violet-600" /> Webhook (push)
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[9px] font-semibold text-slate-500">part of this API integration</span>
                  </p>
                  <Switch
                    checked={draft.webhook.enabled}
                    onCheckedChange={(v) => setDraft({ ...draft, webhook: { ...draft.webhook, enabled: v } })}
                  />
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Job events POST to this URL in real time. The signing secret stays here — admins never see it.
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Payload URL</Label>
                    <Input
                      value={draft.webhook.url}
                      onChange={(e) => setDraft({ ...draft, webhook: { ...draft.webhook, url: e.target.value } })}
                      placeholder="https://api.arym-ats.com/v1/hooks/jobs/…"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Signing secret</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        readOnly
                        value={showSecret ? draft.webhook.secret : `${draft.webhook.secret.slice(0, 8)}${"•".repeat(8)}`}
                        className="h-8 flex-1 font-mono text-xs"
                      />
                      <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => setShowSecret((s) => !s)} title={showSecret ? "Hide" : "Reveal"}>
                        {showSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </Button>
                      <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => copyText(draft.webhook.secret, "Signing secret")} title="Copy">
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="outline" className="h-8" disabled={testing === `${row.id}|webhook`} onClick={() => testSource("webhook")}>
                        {testing === `${row.id}|webhook` ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Zap className="mr-1 h-3 w-3" />}Test
                      </Button>
                    </div>
                  </div>
                </div>
                {testResult?.key === `${row.id}|webhook` && (
                  <p className={cn("mt-2 rounded-lg border px-2.5 py-1.5 text-[11px]", testResult.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700")}>
                    <b>{testResult.message}</b> — {testResult.detail}
                  </p>
                )}
              </div>
            </div>

            {/* ============ 2. EMAIL INTEGRATION (thread + forwarding inside) ============ */}
            <div className="rounded-xl border border-sky-200 bg-sky-50/30 p-4">
              <div className="flex items-center justify-between">
                <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Mail className="h-4 w-4 text-sky-600" /> Email Integration
                  <span className="hidden rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-500 sm:inline">Sandbox Simulation</span>
                </p>
                <Switch
                  checked={draft.email_thread.enabled}
                  onCheckedChange={(v) => setDraft({ ...draft, email_thread: { ...draft.email_thread, enabled: v } })}
                />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                One email integration: the thread mailbox(es) the client&apos;s job orders arrive on, plus email forwarding —
                approved senders, parsing and attachments all live here. Simulations run through the SAME pipeline as every other source.
              </p>
              <div className="mt-3 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Source name</Label>
                    <Input value={draft.email_sandbox?.source_name || ""} onChange={(e) => setDraft({ ...draft, email_sandbox: { ...draft.email_sandbox!, source_name: e.target.value } })} className="h-8 text-xs" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Approved senders / domain</Label>
                    <Input value={draft.email_sandbox?.sender_allowlist || ""} onChange={(e) => setDraft({ ...draft, email_sandbox: { ...draft.email_sandbox!, sender_allowlist: e.target.value } })} placeholder="@medefis.com, jobs@client.com" className="h-8 text-xs" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Thread mailbox (primary)</Label>
                    <Input value={draft.email_thread.address || ""} onChange={(e) => setDraft({ ...draft, email_thread: { ...draft.email_thread, address: e.target.value } })} placeholder="jobs@client.com" className="h-8 font-mono text-xs" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">External Job ID field in emails</Label>
                    <Input value={draft.email_sandbox?.external_id_field || ""} onChange={(e) => setDraft({ ...draft, email_sandbox: { ...draft.email_sandbox!, external_id_field: e.target.value } })} placeholder="Job ID" className="h-8 text-xs" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Sample email subject</Label>
                    <Input value={draft.email_sandbox?.sample_subject || ""} onChange={(e) => setDraft({ ...draft, email_sandbox: { ...draft.email_sandbox!, sample_subject: e.target.value } })} className="h-8 text-xs" />
                  </div>
                  <div className="flex items-end gap-2 pb-0.5">
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
                      <input
                        type="checkbox"
                        checked={draft.email_sandbox?.process_attachments !== false}
                        onChange={(e) => setDraft({ ...draft, email_sandbox: { ...draft.email_sandbox!, process_attachments: e.target.checked } })}
                        className="h-3.5 w-3.5 accent-sky-600"
                      />
                      Process attachments
                    </label>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Sample email body</Label>
                  <textarea
                    value={draft.email_sandbox?.sample_body || ""}
                    onChange={(e) => setDraft({ ...draft, email_sandbox: { ...draft.email_sandbox!, sample_body: e.target.value } })}
                    className="h-14 w-full resize-y rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-700 outline-none focus:border-sky-300"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-100 bg-white px-3 py-2">
                  <Label className="text-xs font-semibold">Simulate</Label>
                  <Select value={emailScenario} onValueChange={setEmailScenario}>
                    <SelectTrigger className="h-8 w-56 text-xs"><SelectValue placeholder="Pick a scenario…" /></SelectTrigger>
                    <SelectContent>
                      {EMAIL_SCENARIOS.map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button
                    size="sm" variant="outline" className="h-8"
                    disabled={!emailScenario || testing === `${row.id}|email_thread`}
                    onClick={() => simulateEmail("email_thread", emailScenario)}
                  >
                    {testing === `${row.id}|email_thread` ? <Loader2 className="mr-1.5 h-3 w-3 animate-spin" /> : <Send className="mr-1.5 h-3 w-3" />}Run
                  </Button>
                  <span className="text-[10px] text-slate-400">Sandbox — no real mailbox, SMTP, IMAP or Graph API is touched</span>
                </div>
                {testResult?.key === `${row.id}|email_thread` && (
                  <p className={cn("rounded-lg border px-2.5 py-1.5 text-[11px]", testResult.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800")}>
                    <b>{testResult.message}</b> — {testResult.detail}
                  </p>
                )}
                {st("email_thread")?.last_attempt && (
                  <p className="text-[10px] text-slate-400">
                    Last attempt {formatDistanceToNow(new Date(st("email_thread")!.last_attempt!), { addSuffix: true })}
                    {st("email_thread")!.last_success ? ` · last successful import ${formatDistanceToNow(new Date(st("email_thread")!.last_success!), { addSuffix: true })}` : ""}
                    {st("email_thread")!.added ? ` · ${st("email_thread")!.added} jobs added / ${st("email_thread")!.updated} updated lifetime` : ""}
                  </p>
                )}

                {/* ---- Email forwarding (forward inbox) — INSIDE the Email Integration ---- */}
                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <div className="flex items-center justify-between">
                    <p className="flex items-center gap-2 text-[13px] font-bold text-slate-900">
                      <Inbox className="h-3.5 w-3.5 text-sky-600" /> Email forwarding (forward inbox)
                      <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[9px] font-semibold text-slate-500">part of this email integration</span>
                    </p>
                    <Switch
                      checked={!!draft.email_inbox?.enabled}
                      onCheckedChange={(v) => setDraft({ ...draft, email_inbox: { ...(draft.email_inbox || { address: "" }), enabled: v } })}
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    The client forwards job-order emails to this dedicated ARYM inbox; every forwarded email is parsed the same way.
                  </p>
                  <div className="mt-2 space-y-1.5">
                    <Label className="text-xs">Forwarding address (placeholder)</Label>
                    <Input value={draft.email_inbox?.address || ""} onChange={(e) => setDraft({ ...draft, email_inbox: { enabled: !!draft.email_inbox?.enabled, address: e.target.value } })} placeholder="jobs+client@arym-ats.com" className="h-8 font-mono text-xs" />
                  </div>
                </div>
              </div>
            </div>

            {/* ============ 3. FILE IMPORT (automatic file/feed source) ============ */}
            <div className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between">
                <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> File Import
                  <span className="hidden rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-500 sm:inline">Sandbox Simulation</span>
                </p>
                <Switch
                  checked={!!draft.file_feed?.enabled}
                  onCheckedChange={(v) => setDraft({ ...draft, file_feed: { enabled: v } })}
                />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Ongoing job files in any layout. The structure is fingerprinted (file type + sheets + columns — never the
                filename); the versioned mapping then runs deterministically. This is the AUTOMATIC feed — a manual Excel/CSV
                upload stays a plain action in the Jobs workflow, not a connection.
              </p>
              {!!st("file_feed")?.mapping_review && (
                <p className="mt-2 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-[11px] font-semibold text-violet-700">
                  Mapping review required — the file structure changed. Approve the updated mapping before the next import.
                </p>
              )}
              {st("file_feed")?.last_test && (
                <p className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", st("file_feed")!.last_test!.ok ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-600")}>
                    {st("file_feed")!.last_test!.ok ? "Test Passed" : "Test Failed"}
                  </span>
                  {st("file_feed")!.last_test!.message}
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" className="h-8" onClick={() => setFileImportOpen(true)}>
                  <Upload className="mr-1.5 h-3.5 w-3.5" /> Test with a sample file
                </Button>
                <span className="text-[10px] text-slate-400">Upload → structure plan → mapping approval → 3-row preview → import</span>
              </div>
              {st("file_feed")?.last_attempt && (
                <p className="mt-1.5 text-[10px] text-slate-400">
                  Last attempt {formatDistanceToNow(new Date(st("file_feed")!.last_attempt!), { addSuffix: true })}
                  {st("file_feed")!.last_success ? ` · last successful import ${formatDistanceToNow(new Date(st("file_feed")!.last_success!), { addSuffix: true })}` : ""}
                  {st("file_feed")!.added ? ` · ${st("file_feed")!.added} jobs added / ${st("file_feed")!.updated} updated lifetime` : ""}
                </p>
              )}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-end gap-2">
            <Button
              variant="outline" size="sm"
              onClick={() => setDraft(JSON.parse(JSON.stringify(row.integrations)))}
            >
              Reset
            </Button>
            <Button
              size="sm" className="bg-indigo-950 text-white hover:bg-indigo-900"
              disabled={saving}
              onClick={() => save()}
            >
              {saving ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="mr-2 h-3.5 w-3.5" />}
              Save integrations
            </Button>
          </div>
        </div>
      )}

      {fileImportOpen && (
        <FileImportDialog
          client={row.job_list_name || row.client}
          clientLabel={row.display_name || row.client}
          orgId={row.org_id}
          onClose={() => setFileImportOpen(false)}
          onSaved={() => { onSaved(); onNotificationsChanged(); }}
        />
      )}
    </Card>
  );
}

/* ---------- v105 — GLOBAL PLATFORM CLIENTS (retained, secondary) ---------- */
