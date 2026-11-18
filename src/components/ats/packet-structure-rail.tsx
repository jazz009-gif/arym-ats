"use client";

/**
 * v78/v79/v80 — SUBMITTAL PACKET STRUCTURE RAIL + PREVIEW-BEFORE-SUBMIT.
 *
 * The submittal packet is DIFFERENT for every job/client. Its structure —
 *   Cover sheet (only if the client requires one — the manager uploads the
 *   client's own form, e.g. the AMN/Kaiser "Supplier Partner Candidate
 *   Checklist", and WE fill it when the recruiter submits) → Highlight →
 *   Resume → Skill checklist → References → License → Certificate → Covid
 *   card → Driving license.
 *
 * v79 — the rail became INTERACTIVE (the user: "isme order ko hum change kr
 * sake aur side me hum usse hta bhi sakte h"):
 *   • ↑ / ↓ reorders a section (persisted per submission via PUT
 *     /submissions/:id/packet-sections)
 *   • ✕ removes a section from THIS packet
 *   • "+ Highlight" chips add a removed section back
 *   • no hint text anywhere ("hint nhi chahiye") — just the structure
 * With NO submissionId (the pre-submit preview) the rail is read-only.
 *
 * v80 — the pre-submit preview now shows a REAL cover sheet page first
 * (the user: "submit krne pr ... coversheet fill hogi, kaiser submit krne pr
 * kaiser ki cover sheet dikhe, osm ki cover sheet use ho"):
 *   • the target client's OWN uploaded coversheet (Coversheet manager) is
 *     used as page 1 when one exists
 *   • otherwise a cover sheet in the AMN/Kaiser sample format is generated
 *     and FILLED with the candidate + job + recruiter data
 *   • the merged packet pages follow; everything is composed client-side
 *     with pdf-lib (src/lib/packet-pdf.ts)
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { FileText, Check, ChevronUp, ChevronDown, X, Plus, Send, Loader2, FolderOpen } from "lucide-react";
import { composeSubmittalPreview, type CoversheetDetails } from "@/lib/packet-pdf";

/** The default packet structure, in order (v78 — the user's own list).
 *  v80 — moved to src/lib/packet-sections.ts so the PDF engine can share it. */
export { DEFAULT_PACKET_SECTIONS } from "@/lib/packet-sections";
import { DEFAULT_PACKET_SECTIONS } from "@/lib/packet-sections";

/** v77 — slug → /packets/{slug}.pdf (same mapping the mock uses for packet_url). */
export function packetUrlForName(name?: string | null): string | null {
  const slug = (name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug ? `/packets/${slug}.pdf` : null;
}

/** One row of GET /clients/coversheets (same shape the Coversheet manager uses). */
interface CoversheetItem {
  client: string;
  client_id?: string | null;
  file_name: string | null;
  url: string | null;
  /** v80 — the same file as a data: URL (localStorage-mirrored) — readable from
   *  ANY route/tab, unlike the per-realm object URL. */
  data_url?: string | null;
  uploaded_at: string | null;
  uploaded_by: string | null;
}

export function PacketStructureRail({ client, submissionId, className, coversheetGenerated }: {
  client: string | null;
  /** v79 — when given, the rail loads THIS submission's saved section order and
   *  becomes editable (reorder / remove / add-back). Without it (pre-submit
   *  preview) the rail is read-only and shows the default structure. */
  submissionId?: string | null;
  /** v80 — in the pre-submit preview: the client had NO uploaded coversheet, so
   *  the preview's first page is the auto-generated FILLED cover sheet. */
  coversheetGenerated?: boolean;
  className?: string;
}) {
  const [sections, setSections] = useState<string[] | null>(null);
  const [coversheet, setCoversheet] = useState<CoversheetItem | null>(null);
  const [loaded, setLoaded] = useState(false);
  const editable = Boolean(submissionId);

  // Load the saved section order (editable mode) + the client's coversheet status
  useEffect(() => {
    let alive = true;
    setLoaded(false);
    const sectionsP = submissionId
      ? apiFetch<{ sections: string[] }>(`/api/v1/submissions/${submissionId}/packet-sections`)
          .then((r) => (r.sections && r.sections.length ? r.sections : [...DEFAULT_PACKET_SECTIONS]))
          .catch(() => [...DEFAULT_PACKET_SECTIONS])
      : Promise.resolve([...DEFAULT_PACKET_SECTIONS]);
    const coversheetP = apiFetch<{ items: CoversheetItem[] }>("/api/v1/clients/coversheets")
      // v85 — accept the localStorage-mirrored data_url too (a coversheet
      // uploaded in another realm/tab has url = null but data_url set)
      .then((r) => (r.items || []).find((i) => client && i.client === client && (i.url || i.data_url)) || null)
      .catch(() => null);
    Promise.all([sectionsP, coversheetP]).then(([s, c]) => {
      if (!alive) return;
      setSections(s);
      setCoversheet(c);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [submissionId, client]);

  /** Persist a new order (optimistic — revert + toast on failure). */
  function persist(next: string[]) {
    const prev = sections;
    setSections(next);
    if (!submissionId) return;
    apiFetch<{ sections: string[] }>(`/api/v1/submissions/${submissionId}/packet-sections`, {
      method: "PUT",
      body: JSON.stringify({ sections: next }),
    }).catch(() => {
      setSections(prev);
      toast.error("Could not save the packet structure");
    });
  }

  function move(i: number, dir: -1 | 1) {
    if (!sections) return;
    const j = i + dir;
    if (j < 0 || j >= sections.length) return;
    const next = [...sections];
    [next[i], next[j]] = [next[j], next[i]];
    persist(next);
  }

  function remove(name: string) {
    if (!sections || sections.length <= 1) return;
    persist(sections.filter((s) => s !== name));
  }

  function addBack(name: string) {
    if (!sections || sections.includes(name)) return;
    // Insert before "Cover sheet"'s old tail: append in DEFAULT order position —
    // simplest correct behaviour: append at the end, the recruiter can reorder.
    persist([...sections, name]);
  }

  const removed = sections ? DEFAULT_PACKET_SECTIONS.filter((s) => !sections.includes(s)) : [];
  const hasCoversheetRow = sections?.includes("Cover sheet") ?? true;

  if (!loaded || !sections) {
    return (
      <div className={cn("flex flex-col", className)}>
        <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
          <FileText className="h-3.5 w-3.5" /> Packet structure
        </p>
        <div className="mt-2 space-y-1.5">
          {DEFAULT_PACKET_SECTIONS.map((s) => (
            <div key={s} className="h-4 w-full animate-pulse rounded bg-slate-100" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col", className)}>
      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
        <FileText className="h-3.5 w-3.5" /> Packet structure
      </p>
      <ol className="mt-2 space-y-0.5">
        {sections.map((name, i) => (
          <li key={name} className="group flex items-center gap-1.5 text-[11px] text-slate-700">
            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[9px] font-bold text-white">
              {i + 1}
            </span>
            <span className={cn("truncate", name === "Cover sheet" && "font-semibold")}>{name}</span>
            {name === "Cover sheet" && client && (
              coversheet ? (
                <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-700">
                  Filled &amp; attached
                </span>
              ) : coversheetGenerated ? (
                <span className="shrink-0 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-600 ring-1 ring-emerald-200">
                  Auto-generated
                </span>
              ) : (
                <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-400">
                  Not required
                </span>
              )
            )}
            {editable ? (
              <span className="ml-auto flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100">
                <button
                  type="button"
                  aria-label={`Move ${name} up`}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:pointer-events-none disabled:opacity-30"
                >
                  <ChevronUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  aria-label={`Move ${name} down`}
                  disabled={i === sections.length - 1}
                  onClick={() => move(i, 1)}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:pointer-events-none disabled:opacity-30"
                >
                  <ChevronDown className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${name}`}
                  disabled={sections.length <= 1}
                  onClick={() => remove(name)}
                  className="rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:pointer-events-none disabled:opacity-30"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ) : (
              <Check className={cn("h-3 w-3 shrink-0 text-emerald-500", hasCoversheetRow && name !== "Cover sheet" && "ml-auto")} />
            )}
          </li>
        ))}
      </ol>
      {/* v79 — removed sections come back with one click (chips under the list) */}
      {editable && removed.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2">
          {removed.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => addBack(s)}
              className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-slate-300 px-1.5 py-0.5 text-[9px] font-semibold text-slate-500 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700"
            >
              <Plus className="h-2.5 w-2.5" /> {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * v79/v80 — SUBMITTAL PACKET PREVIEW BEFORE SUBMIT (the user: "maanle mujhe
 * ethan cole ko submit krna h ... mai koi bhi job pr submit krta hu toh ekdum
 * se submittal packet preview khule aur neeche close, open in new tab aur uske
 * baad submit"). Opening this dialog does NOT create the submission — the
 * recruiter reviews the merged packet for THIS job's client and only the
 * Submit button posts it (onConfirm).
 *
 * v80 — the preview PDF is COMPOSED live: the client's own uploaded coversheet
 * (or the auto-generated, FILLED sample-format cover sheet) as page 1, then
 * the candidate's merged packet pages. The "Open in new tab" button opens the
 * exact same composed file the client would receive.
 */
export function SubmittalPacketPreview({ open, onOpenChange, candidateName, client, details, onConfirm }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  candidateName: string;
  /** The TARGET job's client — decides the coversheet status in the rail. */
  client: string | null;
  /** v80 — candidate + job + recruiter data used to FILL the generated cover sheet. */
  details?: CoversheetDetails | null;
  onConfirm: () => Promise<void>;
}) {
  const packetUrl = useMemo(() => packetUrlForName(candidateName), [candidateName]);
  const [busy, setBusy] = useState(false);
  /** composed preview (blob URL) — falls back to the static packet file */
  const [composed, setComposed] = useState<{ url: string; coversheet: "uploaded" | "generated" } | null>(null);
  const [composing, setComposing] = useState(false);
  const composedUrlRef = useRef<string | null>(null);

  const detailsKey = useMemo(() => JSON.stringify(details ?? null), [details]);

  // Compose the preview PDF whenever the dialog opens (client / candidate aware)
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setComposing(true);
    (async () => {
      try {
        // the target client's uploaded coversheet (if the manager added one) —
        // prefer the data URL (localStorage-mirrored, readable everywhere) and
        // fall back to the session object URL
        let coversheet: { url: string | null; name: string | null } | null = null;
        if (client) {
          try {
            const r = await apiFetch<{ items: CoversheetItem[] }>("/api/v1/clients/coversheets");
            const item = (r.items || []).find((i) => i.client === client && (i.data_url || i.url)) || null;
            if (item) coversheet = { url: item.data_url || item.url, name: item.file_name };
          } catch {
            coversheet = null;
          }
        }
        const parsedDetails = JSON.parse(detailsKey || "null") as CoversheetDetails | null;
        const result = await composeSubmittalPreview({
          packetUrl,
          coversheetUrl: coversheet?.url ?? null,
          coversheetName: coversheet?.name ?? null,
          details: parsedDetails ?? {
            client: client || "—",
            jobTitle: "—",
            jobLocation: "—",
            candidateName,
            profession: "—",
            specialty: "—",
            email: "—",
            phone: "—",
            location: "—",
            recruiterName: "—",
            recruiterContact: "—",
            submittedOn: new Date().toLocaleDateString(),
          },
        });
        if (!alive) {
          URL.revokeObjectURL(result.url);
          return;
        }
        composedUrlRef.current = result.url;
        setComposed(result);
      } catch {
        if (alive) setComposed(null); // fall back to the static packet file
      } finally {
        if (alive) setComposing(false);
      }
    })();
    return () => {
      alive = false;
      if (composedUrlRef.current) {
        URL.revokeObjectURL(composedUrlRef.current);
        composedUrlRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, client, candidateName, packetUrl, detailsKey]);

  const shownUrl = composed?.url || packetUrl;

  async function submit() {
    setBusy(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch {
      // onConfirm shows its own toast — keep the dialog open to retry
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="text-base">Submittal packet preview — {candidateName}</DialogTitle>
          <DialogDescription className="sr-only">
            Review the merged packet, then submit it to the client.
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-4">
          <PacketStructureRail
            client={client}
            className="w-56 shrink-0"
            coversheetGenerated={composed?.coversheet === "generated"}
          />
          <div className="relative min-w-0 flex-1">
            {shownUrl && (
              <iframe
                src={`${shownUrl}#view=FitH`}
                title={`Submittal packet preview — ${candidateName}`}
                className="h-[65vh] w-full rounded-md border border-slate-200"
              />
            )}
            {composing && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-md bg-white/80">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                <p className="text-xs font-medium text-slate-600">Building the packet — cover sheet + merged pages…</p>
              </div>
            )}
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Close
          </Button>
          {shownUrl && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => window.open(shownUrl, "_blank", "noopener,noreferrer")}>
              <FolderOpen className="mr-1 h-3 w-3" /> Open in new tab
            </Button>
          )}
          <Button
            size="sm"
            disabled={busy || composing}
            onClick={submit}
            className="bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
          >
            {busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Send className="mr-1 h-3 w-3" />} Submit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
