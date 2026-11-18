#!/usr/bin/env python3
"""v105 — Agency Admin status-only rework in admin-views.tsx.

1. FEED_META + helpers -> 3 integration categories (API / Email / File Import)
2. Remove ClientFeedDialog + ClientFeedPreviewDialog + copyFeedValue
3. Remove syncFeed / detachFeed / importPreview + their state
4. Tile chips -> the 3 categories (green only when configured)
5. Expanded panel -> read-only status rows (no attach/sync/edit/detach),
   Manual Add job + Excel upload kept
6. Remove FileFeedDialog + FilePlanResult + CONFIDENCE_META + MappingSuggestionResult
7. Import cleanup
"""
import re

P = "/home/z/my-project/src/components/ats/admin-views.tsx"

with open(P, "r", encoding="utf-8") as f:
    src = f.read()

def cut(src, start_anchor, end_anchor, include_start=True, include_end=False, replacement=""):
    """Replace src[start_anchor..end_anchor) with replacement."""
    i = src.index(start_anchor)
    j = src.index(end_anchor, i + len(start_anchor))
    if not include_start:
        i += len(start_anchor)
    if include_end:
        j += len(end_anchor)
    return src[:i] + replacement + src[j:]

# ------------------------------------------------------------------
# 1. FEED_META + helpers -> three categories
# ------------------------------------------------------------------
OLD_META_START = "/** The attachable feeds — 2 API ways + 2 email ways + File/Feed + the"
OLD_META_END = "/** v101 — every email thread address of a client (primary first, deduped). */"

NEW_META = '''/** v105 — THREE integration categories. The underlying config still carries
 *  the API pull + webhook push (both inside API Integration) and the thread
 *  mailboxes + forward inbox (both inside Email Integration) — the ADMIN
 *  only ever sees the three simple categories, never the sub-methods.
 *  Manual Excel/CSV upload is NOT here: it is a plain upload action, not a
 *  connection. WhatsApp has been removed from the product. */
export type FeedKind = "api" | "email" | "file_feed";

const FEED_META: { kind: FeedKind; label: string; chip: string; blurb: string }[] = [
  { kind: "api", label: "API Integration", chip: "API", blurb: "Pull + webhook push from the client's system — configured and tested by your Super Admin" },
  { kind: "email", label: "Email Integration", chip: "Email", blurb: "Thread mailboxes + email forwarding — configured by your Super Admin" },
  { kind: "file_feed", label: "File Import", chip: "File", blurb: "Ongoing job files in any layout — the approved mapping imports them automatically" },
];

const feedIconOf = (kind: FeedKind) =>
  kind === "api" ? KeyRound : kind === "email" ? Mail : FileSpreadsheet;

function feedEnabled(f: ClientFeeds | undefined, kind: FeedKind): boolean {
  if (!f) return false;
  if (kind === "api") return f.api.enabled || f.webhook.enabled;
  if (kind === "email") return f.email_thread.enabled || f.email_inbox.enabled;
  return !!f.file_feed?.enabled;
}

/** the per-category source state (whichever sub-method carries it). */
function feedStateOf(f: ClientFeeds | undefined, kind: FeedKind): FeedSourceState | undefined {
  const ss = f?.source_state || {};
  if (kind === "api") return ss.api || ss.webhook;
  if (kind === "email") return ss.email_thread || ss.email_inbox;
  return ss.file_feed;
}

/** simple, NON-TECHNICAL summary per category — no URLs, no addresses, no paths. */
function feedSummaryOf(f: ClientFeeds | undefined, kind: FeedKind): string {
  if (!f) return "";
  if (kind === "api") {
    if (f.api.enabled && f.webhook.enabled) return "Client API + webhook push — set up by your Super Admin";
    if (f.api.enabled) return "Client API — set up by your Super Admin";
    return "Webhook push — set up by your Super Admin";
  }
  if (kind === "email") {
    const threads = (f.email_thread.addresses || []).filter(Boolean).length || (f.email_thread.address ? 1 : 0);
    const parts: string[] = [];
    if (f.email_thread.enabled) parts.push(threads > 1 ? `${threads} thread mailboxes` : "thread mailbox");
    if (f.email_inbox.enabled) parts.push("forward inbox");
    return parts.length ? `${parts.join(" + ")} — set up by your Super Admin` : "not configured";
  }
  const m = f.file_feed_mapping;
  return m ? `Mapping v${m.version} approved · ${m.file_type.toUpperCase()} structure` : "No mapping approved yet — the Super Admin reviews the first file";
}

'''

src = cut(src, OLD_META_START, OLD_META_END, replacement=NEW_META)

# threadAddressesOf is now unused — drop it (it sat between the new meta end anchor)
src = cut(
    src,
    "/** v101 — every email thread address of a client (primary first, deduped). */",
    "const ROLE_TONE: Record<string, string> = {",
    replacement="",
)

# ------------------------------------------------------------------
# 2. remove copyFeedValue + ClientFeedDialog + ClientFeedPreviewDialog
# ------------------------------------------------------------------
src = cut(
    src,
    "/** v99 — copy helper for the feed dialogs (webhook URL / secret / inbox). */",
    "export function AdminClients() {",
    replacement="",
)

# ------------------------------------------------------------------
# 3. remove syncFeed / detachFeed / importPreview + the v95 note comment
# ------------------------------------------------------------------
src = cut(
    src,
    "  /** v95 — inline client-notes editor REMOVED in v98 (user: notes hata do) —",
    "  function ConnChip({ on, label }: { on: boolean; label: string }) {",
    replacement="",
)

# ------------------------------------------------------------------
# 4. remove feed-related state lines in AdminClients
# ------------------------------------------------------------------
src = cut(
    src,
    "  // v99 — job feeds: attach/edit dialog + the sync preview (client + data)",
    "  const load = useCallback(",
    replacement="",
)

# ------------------------------------------------------------------
# 5. ConnChip titles (no more "sync from the expanded view")
# ------------------------------------------------------------------
src = src.replace(
    'title={on ? `${label} attached — sync from the expanded view` : `${label} not attached`}',
    'title={on ? `${label} — configured` : `${label} — not configured`}',
)

# ------------------------------------------------------------------
# 6. tile chips -> always the 3 categories
# ------------------------------------------------------------------
OLD_TILES_START = "                      {/* v99/v100 — ONLY the ATTACHED feeds show on the tile"
OLD_TILES_END = "                      {/* v97 — the coversheet is THE green indicator on the tile */}"
NEW_TILES = '''                      {/* v105 — the THREE integration categories on the tile;
                          green only when the sandbox state supports it */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {FEED_META.map((m) => (
                          <ConnChip key={m.kind} on={feedEnabled(c.feeds, m.kind)} label={m.chip} />
                        ))}
                      </div>
'''
src = cut(src, OLD_TILES_START, OLD_TILES_END, replacement=NEW_TILES)

# ------------------------------------------------------------------
# 7. expanded panel — the whole "Job feeds" card becomes read-only statuses
#    + the manual actions stay on the right
# ------------------------------------------------------------------
OLD_PANEL_START = '                          {/* v99/v100 — JOB FEEDS: every way jobs stay up to date.'
OLD_PANEL_END = "                          {/* v98 — jobs table + client notes REMOVED (user request):"

NEW_PANEL = '''                          {/* v105 — INTEGRATION STATUS (read-only). The Agency
                              Admin is NOT responsible for technical setup:
                              no attach, no sync, no mapping tools, no test
                              controls — configuration belongs to the Super
                              Admin. Simple statuses only. */}
                          <div className="rounded-lg border border-slate-200 bg-white p-3 md:col-span-2">
                            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-bold text-slate-700">Integrations — configured by your Super Admin</p>
                              <span className="text-[10px] text-muted-foreground">
                                Last sync {c.feeds?.last_sync_at ? formatDistanceToNow(new Date(c.feeds.last_sync_at), { addSuffix: true }) : "never"}
                              </span>
                            </div>
                            <div className="grid gap-3 lg:grid-cols-2">
                              {/* LEFT — the three categories with simple statuses */}
                              <div className="space-y-1.5">
                                {FEED_META.map((m) => {
                                  const FIcon = feedIconOf(m.kind);
                                  const on = feedEnabled(c.feeds, m.kind);
                                  const st = feedStateOf(c.feeds, m.kind);
                                  const review = !!st?.mapping_review;
                                  const statusChip = !on
                                    ? { label: "Not configured", cls: "border-slate-200 bg-slate-50 text-slate-400" }
                                    : review
                                      ? { label: "Mapping review required", cls: "border-violet-200 bg-violet-50 text-violet-700" }
                                      : st?.last_error
                                        ? { label: "Needs attention", cls: "border-amber-200 bg-amber-50 text-amber-700" }
                                        : { label: "Connected", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" };
                                  return (
                                    <div key={m.kind} className={cn("rounded-md border px-2.5 py-2", on ? (review ? "border-violet-200 bg-violet-50/50" : "border-slate-100 bg-slate-50/60") : "border-dashed border-slate-200 bg-white")}>
                                      <div className="flex flex-wrap items-center gap-2.5">
                                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white">
                                          <FIcon className="h-3.5 text-slate-600" />
                                        </span>
                                        <div className="min-w-0 flex-1">
                                          <p className="flex flex-wrap items-center gap-1.5 text-[12px] font-semibold text-slate-800">
                                            {m.label}
                                            <span className={cn("rounded-full border px-1.5 py-0.5 text-[9px] font-bold", statusChip.cls)}>{statusChip.label}</span>
                                            {st?.last_test && (
                                              <span
                                                className={cn("rounded-full border px-1.5 py-0.5 text-[9px] font-semibold", st.last_test.ok ? "border-emerald-200 bg-white text-emerald-700" : "border-red-200 bg-white text-red-600")}
                                                title={`Last test ${formatDistanceToNow(new Date(st.last_test.at), { addSuffix: true })} — ${st.last_test.message}`}
                                              >
                                                {st.last_test.ok ? "Test passed" : "Test failed"}
                                              </span>
                                            )}
                                          </p>
                                          <p className="truncate text-[10px] text-slate-400" title={feedSummaryOf(c.feeds, m.kind)}>{feedSummaryOf(c.feeds, m.kind)}</p>
                                        </div>
                                        <div className="hidden shrink-0 text-right sm:block">
                                          <p className="text-[10px] text-slate-400">
                                            {st?.last_success ? `Last successful sync ${formatDistanceToNow(new Date(st.last_success), { addSuffix: true })}` : "Never synced"}
                                          </p>
                                          {st?.last_attempt && (
                                            <p className="text-[9px] text-slate-300">Last attempt {formatDistanceToNow(new Date(st.last_attempt), { addSuffix: true })}</p>
                                          )}
                                        </div>
                                      </div>
                                      {(st?.last_error || review) && (
                                        <p className={cn("mt-1.5 rounded px-2 py-1 text-[10px] font-medium", review ? "bg-violet-100/70 text-violet-700" : "bg-red-50 text-red-600")}>
                                          {review
                                            ? "The source's file structure changed — your Super Admin has been notified to approve the updated mapping. Nothing has been mis-mapped."
                                            : st!.last_error}
                                        </p>
                                      )}
                                    </div>
                                  );
                                })}
                                {(c.feeds?.faults || []).length > 0 && (
                                  <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700">
                                    <AlertTriangle className="mr-1 inline h-3 w-3" />
                                    {c.feeds!.faults.join(" · ")}
                                  </p>
                                )}
                                <p className="text-[10px] text-slate-400">
                                  Statuses reflect the sandbox configuration your Super Admin maintains — they are not live
                                  provider connections. Your Super Admin handles all testing and technical setup.
                                </p>
                              </div>

                              {/* RIGHT — manual actions (NOT integrations) */}
                              <div className="space-y-1.5">
                                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Manual — add jobs yourself (not an integration)</p>
                                <p className="text-[11px] text-slate-500">
                                  Add jobs one by one or upload an Excel/CSV sheet — parsed, field-mapped, validated and
                                  deduplicated through the same import pipeline the integrations use.
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-[11px]"
                                    onClick={() => navigate("job-create", { client: c.job_list_name || c.display_name || c.client })}
                                  >
                                    <Plus className="mr-1 h-3 w-3" /> Add job
                                  </Button>
                                  <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => setUploadFor(c)}>
                                    <FileSpreadsheet className="mr-1 h-3 w-3" /> Excel upload
                                  </Button>
                                </div>
                                <p className="border-t border-slate-100 pt-2 text-[10px] text-slate-400">
                                  Need to change how jobs arrive automatically (API, Email, File Import)? Your Super Admin
                                  configures that — no technical setup happens on this page.
                                </p>
                              </div>
                            </div>
                          </div>

'''
src = cut(src, OLD_PANEL_START, OLD_PANEL_END, replacement=NEW_PANEL)

# ------------------------------------------------------------------
# 8. remove the FileFeedDialog block (comment header .. EOF)
# ------------------------------------------------------------------
src = cut(
    src,
    "/* v104 — FILE / FEED DIALOG (AdminClients)",
    "function FileFeedDialog({",
    include_end=True,
    replacement="",
)
# whatever remains after the dialog (it ran to EOF) — drop trailing fragments
src = src.rstrip() + "\\n"

with open(P, "w", encoding="utf-8") as f:
    f.write(src)

print("admin-views.tsx stage 1 done")

# ------------------------------------------------------------------
# 9. import cleanup — remove now-unused icons + jobs-excel import
# ------------------------------------------------------------------
with open(P, "r", encoding="utf-8") as f:
    src = f.read()

for icon in ["Unlink", "Sparkles", "Link2", "Mailbox", "MessageSquare", "X", "Eye"]:
    # count usages excluding the import line itself
    body = re.sub(r"import \{[^}]*\} from \"lucide-react\";", "", src, count=6, flags=re.S)
    # remove ALL occurrences then re-add none — we simply strip the token from imports when unused
    uses = len(re.findall(rf"\b{icon}\b", body))
    if uses == 0:
        src = re.sub(rf"^  {icon},\n", "", src, count=1, flags=re.M)

# drop the jobs-excel import if nothing references it anymore
if "parseJobWorkbook" not in src.replace('import { parseJobWorkbook, buildImportPreviewJobs, EXCEL_FIELD_OPTIONS, type ParsedJobSheet } from "@/lib/jobs-excel";', ""):
    src = src.replace('\nimport { parseJobWorkbook, buildImportPreviewJobs, EXCEL_FIELD_OPTIONS, type ParsedJobSheet } from "@/lib/jobs-excel";', "", 1)

with open(P, "w", encoding="utf-8") as f:
    f.write(src)

print("admin-views.tsx import cleanup done")
