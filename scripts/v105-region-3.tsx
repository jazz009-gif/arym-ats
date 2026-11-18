/** v105 — the GLOBAL platform Clients list. RETAINED (cross-org search, the
 *  add/edit-client CRUD and the notification center live here) but it is no
 *  longer the primary workflow: management starts at Organizations →
 *  Organisation Console → Clients. Every technical control is unchanged —
 *  it is the SAME SuperClientCard the org console renders. */
export function SuperClients() {
  const [rows, setRows] = useState<SuperClientRow[]>([]);
  const [orgs, setOrgs] = useState<SuperOrgRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [orgFilter, setOrgFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "paused" | "archived">("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // v95 — platform add/edit client (details; integrations stay separate)
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<"create" | "edit">("create");
  const [editTarget, setEditTarget] = useState<SuperClientRow | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  // v104 — sandbox notifications center
  const [notifications, setNotifications] = useState<SandboxNotificationItem[]>([]);

  const load = useCallback(() =>
    apiFetch<SuperClientRow[]>("/api/v1/super/clients")
      .then(setRows)
      .catch((e: any) => toast.error(e.message || "Failed to load clients"))
      .finally(() => setLoading(false)),
  []);

  const loadOrgs = useCallback(() =>
    apiFetch<SuperOrgRow[]>("/api/v1/super/orgs").then(setOrgs).catch(() => {}),
  []);

  const loadNotifications = useCallback(() =>
    apiFetch<{ items: SandboxNotificationItem[]; unread: number; delivery_mode: string }>("/api/v1/super/ingestion/notifications")
      .then((r) => setNotifications(r.items || []))
      .catch(() => {}),
  []);

  useEffect(() => { load(); loadOrgs(); loadNotifications(); }, [load, loadOrgs, loadNotifications]);

  const demoOrgId = orgs.find((o) => o.is_default)?.id || null;
  const orgs2 = Array.from(new Set(rows.map((r) => r.org_name)));
  const orgOptions = Array.from(new Map(rows.map((r) => [r.org_id, { id: r.org_id, name: r.org_name }])).values());
  const statusOf = (r: SuperClientRow) => r.status || "active";
  const filtered = rows.filter((r) => {
    if (orgFilter !== "all" && r.org_name !== orgFilter) return false;
    if (statusFilter !== "all" && statusOf(r) !== statusFilter) return false;
    if (!q.trim()) return true;
    const needle = q.toLowerCase();
    return `${r.client} ${r.org_name} ${r.client_id || ""}`.toLowerCase().includes(needle);
  });
  const apiOn = rows.filter((r) => r.integrations.api.enabled || r.integrations.webhook.enabled).length;
  const emailOn = rows.filter((r) => r.integrations.email_thread?.enabled || r.integrations.email_inbox?.enabled).length;
  const fileOn = rows.filter((r) => r.integrations.file_feed?.enabled).length;
  const countOf = (s: string) => rows.filter((r) => statusOf(r) === s).length;

  function openCreate() {
    setDialogMode("create");
    setEditTarget(null);
    setDialogOpen(true);
  }
  function openEdit(row: SuperClientRow) {
    setDialogMode("edit");
    setEditTarget(row);
    setDialogOpen(true);
  }

  /** v95 — add (POST) or edit details (PUT) — the dialog stays open on error. */
  async function handleFormSubmit(values: ClientFormValues) {
    setFormBusy(true);
    try {
      if (dialogMode === "create") {
        await apiFetch("/api/v1/super/clients", { method: "POST", body: JSON.stringify(values) });
        toast.success(`${values.name} added to the platform`);
        setDialogOpen(false);
        load();
      } else if (editTarget) {
        await apiFetch("/api/v1/super/clients", {
          method: "PUT",
          body: JSON.stringify({ id: editTarget.id, ...values }),
        });
        toast.success("Client details updated");
        setDialogOpen(false);
        load();
      }
    } catch (e: any) {
      toast.error(e.message || "Could not save the client");
    } finally {
      setFormBusy(false);
    }
  }

  async function resolveNotification(id: string) {
    try {
      await apiFetch("/api/v1/super/ingestion/notifications/resolve", { method: "POST", body: JSON.stringify({ id }) });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, resolved: true, resolved_at: new Date().toISOString() } : n)));
      toast.success("Marked resolved");
    } catch (e: any) {
      toast.error(e.message || "Could not resolve");
    }
  }

  const FILTERS: { key: "all" | "active" | "paused" | "archived"; label: string }[] = [
    { key: "all", label: "All" },
    { key: "active", label: "Active" },
    { key: "paused", label: "Paused" },
    { key: "archived", label: "Archived" },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SuperPageHeader
          title="Clients"
          subtitle="Cross-organization client directory — the primary configuration workflow starts at Organizations → Organisation Console → Clients"
          icon={Building2}
        />
        <div className="mb-5 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5">{rows.length} clients</span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-emerald-700">API · {apiOn} connected</span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-emerald-700">Email · {emailOn} connected</span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-emerald-700">File Import · {fileOn} configured</span>
          <Button size="sm" className="bg-indigo-950 text-white hover:bg-indigo-900" onClick={openCreate}>
            <Plus className="mr-1.5 h-3.5 w-3.5" /> Add client
          </Button>
        </div>
      </div>

      <Card className="mb-4 border-slate-200/80 p-3 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search client, organization or client ID…"
              className="h-9 border-slate-200 pl-9"
            />
          </div>
          <Select value={orgFilter} onValueChange={setOrgFilter}>
            <SelectTrigger className="h-9 w-full text-xs sm:w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All organizations</SelectItem>
              {orgs2.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setStatusFilter(f.key)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                statusFilter === f.key
                  ? "border-indigo-600 bg-indigo-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50",
              )}
            >
              {f.label}
              <span className={cn("ml-1.5 font-bold", statusFilter === f.key ? "text-indigo-100" : "text-slate-400")}>
                {f.key === "all" ? rows.length : countOf(f.key)}
              </span>
            </button>
          ))}
        </div>
      </Card>

      {loading ? (
        <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : (
        <div className="space-y-3">
          {/* ============ SANDBOX NOTIFICATION CENTER (platform-wide) ============ */}
          <IngestionNotificationCenter items={notifications} onResolve={resolveNotification} />

          {filtered.map((row) => (
            <SuperClientCard
              key={row.id}
              row={row}
              demoOrgId={demoOrgId}
              expanded={expandedId === row.id}
              onToggle={() => setExpandedId((prev) => (prev === row.id ? null : row.id))}
              onEdit={() => openEdit(row)}
              onSaved={load}
              onNotificationsChanged={loadNotifications}
              showOrgName
            />
          ))}
          {!filtered.length && (
            <p className="py-10 text-center text-sm text-muted-foreground">No clients match &ldquo;{q}&rdquo;</p>
          )}
        </div>
      )}

      {/* v95 — platform add / edit client (org picker on create) */}
      <ClientFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        mode={dialogMode}
        busy={formBusy}
        orgs={orgOptions}
        initial={
          dialogMode === "edit" && editTarget
            ? {
                name: editTarget.client,
                job_list_name: editTarget.job_list_name || "",
                website: editTarget.website || "",
                status: (editTarget.status || "active") as ClientFormValues["status"],
                contacts: (editTarget.contacts || []).map((ct) => ({ id: ct.id, name: ct.name, role: ct.role, email: ct.email, phone: ct.phone })),
              }
            : { org_id: orgFilter !== "all" ? (orgOptions.find((o) => o.name === orgFilter)?.id || "") : "" }
        }
        onSubmit={handleFormSubmit}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 2c. v105 — ORGANISATION CONSOLE (the PRIMARY management workflow)   */
/* ------------------------------------------------------------------ */
/* Super Admin → Organizations → select an org → ITS console:
 *   Overview                — org snapshot + integration health + alerts
 *   Clients & Integrations  — org-scoped clients → select → manage the
 *                             three integrations (org context everywhere)
 *   Import Health           — per-source status / errors / sync history
 * Clients BELONG to the organisation here: the same client name under two
 * organizations stays two separate records with separate settings. */

type OrgConsoleTab = "overview" | "clients" | "health";

const ORG_SOURCE_ROWS: { key: string; label: string; category: string }[] = [
  { key: "api", label: "API pull", category: "API Integration" },
  { key: "webhook", label: "Webhook push", category: "API Integration" },
  { key: "email_thread", label: "Email thread", category: "Email Integration" },
  { key: "email_inbox", label: "Email forward", category: "Email Integration" },
  { key: "file_feed", label: "File Import", category: "File Import" },
];

export function OrganisationConsole() {
  const { params, navigate } = useAppStore();
  const orgId = params.org_id || "";
  const [org, setOrg] = useState<SuperOrgRow | null>(null);
  const [rows, setRows] = useState<SuperClientRow[]>([]);
  const [notifications, setNotifications] = useState<SandboxNotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<OrgConsoleTab>("overview");
  const [q, setQ] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<"create" | "edit">("create");
  const [editTarget, setEditTarget] = useState<SuperClientRow | null>(null);
  const [formBusy, setFormBusy] = useState(false);

  const load = useCallback(() =>
    apiFetch<SuperClientRow[]>("/api/v1/super/clients")
      .then(setRows)
      .catch((e: any) => toast.error(e.message || "Failed to load clients"))
      .finally(() => setLoading(false)),
  []);

  const loadOrg = useCallback(() =>
    apiFetch<SuperOrgRow[]>("/api/v1/super/orgs")
      .then((list) => {
        const found = list.find((o) => o.id === orgId) || null;
        setOrg(found);
        if (!found) toast.error("Organization not found");
      })
      .catch((e: any) => toast.error(e.message || "Failed to load the organization")),
  [orgId]);

  const loadNotifications = useCallback(() =>
    apiFetch<{ items: SandboxNotificationItem[]; unread: number; delivery_mode: string }>("/api/v1/super/ingestion/notifications")
      .then((r) => setNotifications((r.items || []).filter((n) => !n.org_id || n.org_id === orgId)))
      .catch(() => {}),
  [orgId]);

  useEffect(() => { load(); loadOrg(); loadNotifications(); }, [load, loadOrg, loadNotifications]);

  const demoOrgId = org?.is_default ? org.id : null;
  const orgRows = rows.filter((r) => r.org_id === orgId);
  const filtered = orgRows.filter((r) => {
    if (!q.trim()) return true;
    return `${r.client} ${r.client_id || ""}`.toLowerCase().includes(q.toLowerCase().trim());
  });
  const apiOn = orgRows.filter((r) => r.integrations.api.enabled || r.integrations.webhook.enabled).length;
  const emailOn = orgRows.filter((r) => r.integrations.email_thread?.enabled || r.integrations.email_inbox?.enabled).length;
  const fileOn = orgRows.filter((r) => r.integrations.file_feed?.enabled).length;
  const reviewCount = orgRows.filter((r) => r.integrations.source_state && Object.values(r.integrations.source_state).some((s) => s.mapping_review)).length;
  const openNotes = notifications.filter((n) => !n.resolved).length;

  function openCreate() {
    setDialogMode("create");
    setEditTarget(null);
    setDialogOpen(true);
  }
  function openEdit(row: SuperClientRow) {
    setDialogMode("edit");
    setEditTarget(row);
    setDialogOpen(true);
  }

  async function handleFormSubmit(values: ClientFormValues) {
    setFormBusy(true);
    try {
      if (dialogMode === "create") {
        await apiFetch("/api/v1/super/clients", { method: "POST", body: JSON.stringify({ ...values, org_id: orgId }) });
        toast.success(`${values.name} added to ${org?.name || "the organization"}`);
        setDialogOpen(false);
        load();
      } else if (editTarget) {
        await apiFetch("/api/v1/super/clients", {
          method: "PUT",
          body: JSON.stringify({ id: editTarget.id, ...values }),
        });
        toast.success("Client details updated");
        setDialogOpen(false);
        load();
      }
    } catch (e: any) {
      toast.error(e.message || "Could not save the client");
    } finally {
      setFormBusy(false);
    }
  }

  async function resolveNotification(id: string) {
    try {
      await apiFetch("/api/v1/super/ingestion/notifications/resolve", { method: "POST", body: JSON.stringify({ id }) });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, resolved: true, resolved_at: new Date().toISOString() } : n)));
      toast.success("Marked resolved");
    } catch (e: any) {
      toast.error(e.message || "Could not resolve");
    }
  }

  if (loading && !org) {
    return <div className="space-y-3"><Skeleton className="h-14 w-80" /><Skeleton className="h-40" /></div>;
  }

  const TABS: { key: OrgConsoleTab; label: string }[] = [
    { key: "overview", label: "Overview" },
    { key: "clients", label: `Clients & Integrations (${orgRows.length})` },
    { key: "health", label: "Import Health" },
  ];

  return (
    <div>
      {/* breadcrumb back to Organizations */}
      <button
        className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
        onClick={() => navigate("super-orgs")}
      >
        <ArrowLeft className="h-3.5 w-3.5" /> All organizations
      </button>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <SuperPageHeader
          title={org?.name || "Organization"}
          subtitle="Organisation console — clients, their integration configuration, health and import history"
          icon={Building2}
        />
        {org && (
          <div className="mb-5 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">
            <span className={cn("rounded-full border px-3 py-1.5", PLAN_TONE[org.plan])}>{org.plan}</span>
            <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5">{org.status}</span>
            {org.domain && <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5">{org.domain}</span>}
          </div>
        )}
      </div>

      {/* tabs */}
      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              "rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors",
              tab === t.key
                ? "border-indigo-600 bg-indigo-600 text-white"
                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50",
            )}
          >
            {t.label}
            {t.key === "overview" && openNotes > 0 && (
              <span className={cn("ml-1.5 rounded-full px-1.5 text-[10px] font-bold", tab === t.key ? "bg-white/20 text-white" : "bg-red-500 text-white")}>{openNotes}</span>
            )}
          </button>
        ))}
      </div>

      {/* ============================ OVERVIEW ============================ */}
      {tab === "overview" && org && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            {[
              { label: "Users", value: org.users },
              { label: "Candidates", value: org.candidates },
              { label: "Jobs", value: org.jobs },
              { label: "Open jobs", value: org.open_jobs },
              { label: "Submissions", value: org.submissions },
              { label: "GM profit", value: usd(org.gm_profit) },
            ].map((s) => (
              <Card key={s.label} className="border-slate-200/80 p-4 shadow-sm">
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{s.label}</p>
                <p className="mt-1 text-xl font-bold text-slate-900">{s.value}</p>
              </Card>
            ))}
          </div>

          <Card className="border-slate-200/80 p-4 shadow-sm">
            <p className="text-sm font-bold text-slate-900">Integration health</p>
            <p className="text-xs text-muted-foreground">Configured sources across this organization&apos;s clients — simple states only, the technical detail lives on each client.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-4">
              {[
                { label: "API Integration", on: apiOn, tone: "text-indigo-700" },
                { label: "Email Integration", on: emailOn, tone: "text-sky-700" },
                { label: "File Import", on: fileOn, tone: "text-emerald-700" },
                { label: "Mapping reviews", on: reviewCount, tone: "text-violet-700" },
              ].map((s) => (
                <div key={s.label} className="rounded-lg border border-slate-200 p-3">
                  <p className={cn("text-lg font-bold", s.tone)}>{s.on}</p>
                  <p className="text-[11px] font-semibold text-slate-500">{s.label}</p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[10px] text-slate-400">
              Sandbox note — a configured source is a MOCK configuration; the sandbox never claims a live provider connection.
            </p>
          </Card>

          <IngestionNotificationCenter
            items={notifications}
            onResolve={resolveNotification}
            scopeLabel={`${org.name} only`}
          />

          <div className="flex gap-2">
            <Button size="sm" variant="outline" className="h-8 border-indigo-200 text-indigo-700 hover:bg-indigo-50" onClick={() => setTab("clients")}>
              Manage clients &amp; integrations <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}

      {/* ====================== CLIENTS & INTEGRATIONS ====================== */}
      {tab === "clients" && (
        <div className="space-y-3">
          <Card className="border-slate-200/80 p-3 shadow-sm">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search clients in ${org?.name || "this organization"}…`} className="h-9 border-slate-200 pl-9" />
              </div>
              <Button size="sm" className="h-9 bg-indigo-950 text-white hover:bg-indigo-900" onClick={openCreate}>
                <Plus className="mr-1.5 h-3.5 w-3.5" /> Add client to {org?.name || "organization"}
              </Button>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              Every client here belongs to <b>{org?.name || "this organization"}</b>. The same client name under another
              organization is a SEPARATE record with its own integration settings, mappings and import history.
            </p>
          </Card>

          {loading ? (
            <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
          ) : (
            <>
              {filtered.map((row) => (
                <SuperClientCard
                  key={row.id}
                  row={row}
                  demoOrgId={demoOrgId}
                  expanded={expandedId === row.id}
                  onToggle={() => setExpandedId((prev) => (prev === row.id ? null : row.id))}
                  onEdit={() => openEdit(row)}
                  onSaved={load}
                  onNotificationsChanged={loadNotifications}
                />
              ))}
              {!filtered.length && (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  No clients yet — add the first client to {org?.name || "this organization"}
                </p>
              )}
            </>
          )}

          <ClientFormDialog
            open={dialogOpen}
            onOpenChange={setDialogOpen}
            mode={dialogMode}
            busy={formBusy}
            orgs={org ? [{ id: org.id, name: org.name }] : []}
            initial={
              dialogMode === "edit" && editTarget
                ? {
                    name: editTarget.client,
                    job_list_name: editTarget.job_list_name || "",
                    website: editTarget.website || "",
                    status: (editTarget.status || "active") as ClientFormValues["status"],
                    contacts: (editTarget.contacts || []).map((ct) => ({ id: ct.id, name: ct.name, role: ct.role, email: ct.email, phone: ct.phone })),
                  }
                : { org_id: orgId }
            }
            onSubmit={handleFormSubmit}
          />
        </div>
      )}

      {/* ========================= IMPORT HEALTH ========================= */}
      {tab === "health" && (
        <div className="space-y-3">
          {!orgRows.length && (
            <p className="py-10 text-center text-sm text-muted-foreground">No clients configured yet.</p>
          )}
          {orgRows.map((row) => {
            const states = row.integrations.source_state || {};
            const sources = ORG_SOURCE_ROWS.filter((s) => {
              if (s.key === "api") return row.integrations.api.enabled;
              if (s.key === "webhook") return row.integrations.webhook.enabled;
              if (s.key === "email_thread") return !!row.integrations.email_thread?.enabled;
              if (s.key === "email_inbox") return !!row.integrations.email_inbox?.enabled;
              return !!row.integrations.file_feed?.enabled;
            });
            return (
              <Card key={row.id} className="border-slate-200/80 p-4 shadow-sm">
                <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
                  {row.display_name || row.client}
                  <span className="text-xs font-normal text-muted-foreground">{row.org_name}</span>
                </p>
                {!sources.length ? (
                  <p className="mt-2 text-xs text-muted-foreground">No integrations configured yet.</p>
                ) : (
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[640px] text-[11px]">
                      <thead className="text-left text-slate-400">
                        <tr>
                          <th className="py-1.5 pr-3 font-semibold">Source</th>
                          <th className="py-1.5 pr-3 font-semibold">Status</th>
                          <th className="py-1.5 pr-3 font-semibold">Last test</th>
                          <th className="py-1.5 pr-3 font-semibold">Last attempt</th>
                          <th className="py-1.5 pr-3 font-semibold">Last success</th>
                          <th className="py-1.5 font-semibold">Imported (lifetime)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sources.map((s) => {
                          const st = states[s.key];
                          const status = st?.mapping_review
                            ? { label: "Mapping review required", cls: "text-violet-700" }
                            : st?.last_error
                              ? { label: "Needs attention", cls: "text-amber-700" }
                              : { label: "Connected", cls: "text-emerald-700" };
                          return (
                            <tr key={s.key}>
                              <td className="py-1.5 pr-3">
                                <span className="font-semibold text-slate-700">{s.label}</span>
                                <span className="ml-1.5 text-slate-400">· {s.category}</span>
                              </td>
                              <td className={cn("py-1.5 pr-3 font-semibold", status.cls)}>{status.label}</td>
                              <td className="py-1.5 pr-3 text-slate-500">
                                {st?.last_test ? (st.last_test.ok ? "Passed" : "Failed") + " · " + formatDistanceToNow(new Date(st.last_test.at), { addSuffix: true }) : "—"}
                              </td>
                              <td className="py-1.5 pr-3 text-slate-500">{st?.last_attempt ? formatDistanceToNow(new Date(st.last_attempt), { addSuffix: true }) : "—"}</td>
                              <td className="py-1.5 pr-3 text-slate-500">{st?.last_success ? formatDistanceToNow(new Date(st.last_success), { addSuffix: true }) : "—"}</td>
                              <td className="py-1.5 text-slate-500">{st?.added || st?.updated ? `${st?.added || 0} new · ${st?.updated || 0} updated` : "—"}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                {(Object.values(states).some((s) => s.last_error) || Object.values(states).some((s) => s.mapping_review)) && (
                  <div className="mt-2 space-y-1">
                    {Object.entries(states).filter(([, s]) => s.last_error).map(([k, s]) => (
                      <p key={k} className="rounded bg-red-50 px-2 py-1 text-[10px] font-medium text-red-600">
                        {ORG_SOURCE_ROWS.find((x) => x.key === k)?.label || k}: {s.last_error}
                      </p>
                    ))}
                    {Object.entries(states).filter(([, s]) => s.mapping_review).map(([k]) => (
                      <p key={k} className="rounded bg-violet-50 px-2 py-1 text-[10px] font-medium text-violet-700">
                        {ORG_SOURCE_ROWS.find((x) => x.key === k)?.label || k}: mapping review required — approve the updated mapping on the client.
                      </p>
                    ))}
                  </div>
                )}
                {row.integrations.last_sync_at && (
                  <p className="mt-2 text-[10px] text-slate-400">Last sync {formatDistanceToNow(new Date(row.integrations.last_sync_at), { addSuffix: true })}</p>
                )}
              </Card>
            );
          })}
          <p className="text-[10px] text-slate-400">
            Sandbox note — states, counters and history live in this browser profile only; production integrations will
            replace the mock stores behind the same endpoints.
          </p>
        </div>
      )}
    </div>
  );
}
