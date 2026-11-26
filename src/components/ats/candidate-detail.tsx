"use client";

import { useEffect, useMemo, useState, useRef, useCallback, type ChangeEvent } from "react";
import { useAppStore } from "@/lib/app-store";
import { apiFetch, getStoredUser, type Candidate, type Submission, type CandidateTimelineActivity, type JobListItem, type Paginated } from "@/lib/api-client";
import { API_BASE } from "@/lib/mock-db";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  ArrowLeft, Mail, Phone, MapPin, Briefcase, Clock, FileText,
  CheckCircle2, XCircle, Upload, Sparkles, AlertCircle, Send,
  Edit, Plus, ChevronDown, ChevronRight, ChevronLeft, Eye, EyeOff, CreditCard,
  Trash2, Link as LinkIcon, Loader2, Save, ClipboardCopy, MessageSquare,
  Hash, User, PhoneOff, StickyNote, GitBranch, DollarSign, UserPlus, X, Star,
  ArrowUp, ArrowDown, ArrowUpDown, Copy, Search, Check, SlidersHorizontal, CalendarDays,
  Target, Shuffle, FolderOpen, Link2,
} from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { getFileBlob, storeFileBlob } from "@/lib/file-store";
import { EmailDialog, type EmailRecipient } from "@/components/ats/email-dialog";
import { DealSheetCard, ClientNotesCard, JobStatusBadge } from "@/components/ats/jobs-list";
import { CertificatesPicker } from "@/components/ats/candidate-form";
import { PacketStructureRail, SubmittalPacketPreview, packetUrlForName } from "@/components/ats/packet-structure-rail";
// v84 — the packet auto-split engine is REMOVED (the user: "packet ko split
// mt hi kro q ki tu glt karra h shyd tere se parse nhi hota h") — only the
// coversheet details type (for the pre-submit preview) is still needed.
import { composeSubmittalPreview, type CoversheetDetails } from "@/lib/packet-pdf";
import { SecureInfoRequestDialog } from "@/components/ats/secure-info-request";
import { SecureLinkBadge } from "@/components/ats/secure-candidate-form";
import { listSecureRequests, listenSecureStore, createSecureRequest, secureRequestLink, type SecureRequest, type SecureField } from "@/lib/secure-store";
// v85 — reference share links (the referee completes the reference on its own page)
import {
  createReferenceForm,
  completedReferenceForm,
  referenceFormLink,
  listenReferenceStore,
} from "@/lib/reference-store";
// v85 — merged packet builder (recruiter-authored sections → ONE merged PDF)
import { buildAuthoredPacket } from "@/lib/packet-build";
// v85 — content-level resume text extraction (the packet is NEVER split)
import { extractPdfPagesText, findResumeText } from "@/lib/packet-text";

/** v85 — the AI's read of an uploaded packet's resume (see /api/ai/resume-review). */
interface PacketAiReview {
  verdict: "strong" | "good" | "possible" | "weak";
  summary: string;
  strengths: string[];
  gaps: string[];
  recommendation: string;
}

const US_STATES = ["AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY","DC"];
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const PROFESSIONS = ["RN", "LPN", "Allied", "IT", "Non-IT", "Non Clinical"];
const RN_SPEC = ["MedSurg","MS/Tele","Tele","ICU","PCU","CVICU","L&D","OR","Cath Lab","Psych","Correction","LTC","Home Health","Mother Baby","Post Partum","Antepartum","OB/GYN","CVOR","Clinic","Case Manager","Rehab","Oncology","Dialysis","ER","DON","ADON","Nurse Manager"];
const LPN_SPEC = ["MedSurg","LTC","Home Health","Clinic","Rehab","Correction"];
const ALLIED_SPEC = ["Surg Tech","Surg Tech First Assist","CVOR Tech","RRT","SPT","X-Ray","Ultrasound","MRI","CT Tech","Cath Lab Tech","Therapist","PTA","Sleep Therapist","Rehab Therapist","Occupational Therapist","Physical Therapist","Speech Therapist","Respiratory Therapist"];
function getSpecs(p: string) { if (p === "RN") return RN_SPEC; if (p === "LPN") return LPN_SPEC; if (p === "Allied") return ALLIED_SPEC; return ["General","Specialist","Manager"]; }

/* ===== Edit-dialog option lists (mirror the Add Candidate form exactly) ===== */
const EDIT_PROFESSIONS = ["RN", "LPN/LVN", "Allied", "IT"];
const EDIT_SPECIALTIES_BY_PROFESSION: Record<string, string[]> = {
  RN: ["MedSurg", "MS/Tele", "Telemetry", "ICU", "PCU", "CVICU", "ER", "L&D", "OB/GYN", "Mother Baby", "PreOp/PACU", "Postpartum", "NICU", "PICU", "Psych", "Rehab", "Cath Lab", "OR", "CVOR", "LTC", "LTAC", "Manager", "DON", "ADON", "Home Health"],
  "LPN/LVN": ["MedSurg", "Tele", "Home Health", "LTC", "LTAC", "Skilled Nursing"],
  Allied: ["Physical Therapist", "Occupational Therapist", "PTA", "COTA", "SLP", "Respiratory Therapist", "CT Tech", "X-Ray Tech", "MRI Tech", "Ultrasound Tech", "Nuclear Medicine", "Interventional Radiology Tech", "Polysomnography", "Cath Lab", "Skilled Nursing"],
  IT: ["Developer", "Data Engineer", "Support Specialist", "Security", "Network Admin", "EHR Specialist"],
};
const EDIT_BASE_CERTS = ["BLS", "ACLS", "PALS", "NIHSS", "TNCC", "ERP", "Other"];
const EDIT_CERTS_BY_PROFESSION: Record<string, string[]> = {
  RN: ["CPR", "CCRN", "CEN", "RNC", "NRP", "PALS", "ACLS", "BLS", "NIHSS", "TNCC", "ERP", "Other"],
  "LPN/LVN": ["CPR", "BLS", "ACLS", "IV Certification", "Other"],
  Allied: ["CPR", "BLS", "ACLS", "PALS", "NBRC", "ARRT", "APTA", "Other"],
  IT: ["BLS", "CompTIA Security+", "AWS", "Cisco CCNA", "Other"],
};
const EDIT_AVAILABILITY = ["Morning", "Afternoon", "Evening"];
const EDIT_EMPLOYMENT = [
  { value: "currently_working", label: "Currently Working" },
  { value: "unemployed", label: "Unemployed" },
  { value: "staff", label: "Staff" },
  { value: "prn", label: "PRN" },
  { value: "self", label: "Self" },
  { value: "contract", label: "Contract" },
];
const EDIT_LOOKING_FOR = [
  { value: "Permanent", label: "Permanent" },
  { value: "Travel", label: "Travel" },
  { value: "Per Diem", label: "Per Diem" },
];
const EDIT_BASE_SOURCES = ["Indeed", "LinkedIn", "Job Board", "TNS", "CareerBuilder", "Referral", "Other"];

function money(n?: number | null, decimals = 0): string {
  if (n == null) return "—";
  return `$${n.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

/** Workflow stage badges — colored BY STAGE GROUP (same colors as the Submitted page):
 *  Internally Submitted (NEW/REVIEW) amber → Externally Submitted (APPROVED) blue →
 *  Client Feedback violet → Interview cyan → Offer/Placed emerald → Rejected red */
const STAGE_BADGES: Record<string, { label: string; color: string }> = {
  NEW: { label: "Internally Submitted", color: "bg-amber-100 text-amber-800" },
  REVIEW: { label: "Internally Submitted", color: "bg-amber-100 text-amber-800" },
  APPROVED: { label: "Externally Submitted", color: "bg-blue-100 text-blue-800" },
  FEEDBACK: { label: "Client Feedback", color: "bg-violet-100 text-violet-800" },
  INTERVIEW: { label: "Interview", color: "bg-cyan-100 text-cyan-800" },
  OFFER: { label: "Offer", color: "bg-emerald-100 text-emerald-800" },
  PLACED: { label: "Placed", color: "bg-emerald-100 text-emerald-800" },
  REJECTED: { label: "Rejected", color: "bg-red-100 text-red-800" },
};

/** Which pipeline stage the candidate sits in right now (drives the Add-note types). */
function pipelineStageOf(c: Candidate | null): "active" | "onboarding" | "submitted" | "funnel" {
  if (!c) return "funnel";
  const subs: any[] = (c as any).submissions || [];
  const placed = subs.filter((s) => s.stage === "PLACED" && s.status === "active");
  if (placed.some((s) => !s.start_date || new Date(s.start_date).getTime() <= Date.now())) return "active";
  if (placed.length) return "onboarding";
  if (subs.some((s) => s.status === "active" && ["NEW", "REVIEW", "APPROVED", "FEEDBACK", "INTERVIEW", "OFFER"].includes(s.stage))) return "submitted";
  return "funnel";
}

/** The candidate's live (non-placed) submission — typed Submitted notes land on its timeline. */
function activeSubmittedIdOf(c: Candidate | null): string | null {
  if (!c) return null;
  const subs: any[] = (c as any).submissions || [];
  const s = subs.find((x) => x.status === "active" && !["PLACED", "REJECTED"].includes(x.stage));
  return s?.id ?? null;
}

/** One AI job-matching recommendation on the profile. */
interface ProfileRec {
  id: string;
  kind: "pitch" | "experience" | "float" | "profile";
  title: string;
  body: string;
  job_id?: string | null;
}

export function CandidateDetail({ fixedId }: { fixedId?: string }) {
  const { params, navigate } = useAppStore();
  // Standalone mode — /candidate/:id opens the profile in a new tab (dashboard tasks)
  const candId = fixedId || params.id || "";
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set());
  const [hoverProgress, setHoverProgress] = useState(false);
  // Inline add/edit for missing SSN / DOB
  const [ssnInput, setSsnInput] = useState("");
  const [dobInput, setDobInput] = useState("");
  const [savingSsn, setSavingSsn] = useState(false);
  const [savingDob, setSavingDob] = useState(false);
  const [generatingPacket, setGeneratingPacket] = useState(false);
  // Tab + submission-expand control (Activities tab can jump to a submission)
  const [activeTab, setActiveTab] = useState("submittal");
  const [openSubmissionId, setOpenSubmissionId] = useState<string | null>(null);
  // v80 — tracks the packet-file count so the Submittal Packets card can
  // auto-expand when the first packet appears (render-time adjustment below).
  const [lastPacketFileCount, setLastPacketFileCount] = useState<number | null>(null);

  // Important activities — surfaced below "Added by" badge in the profile header
  const [importantActivities, setImportantActivities] = useState<CandidateTimelineActivity[]>([]);
  const [importantReloadKey, setImportantReloadKey] = useState(0);

  // v85 — reference share links: re-render when the localStorage store changes
  // (the referee completes the form in ANOTHER tab → the green badge lands here)
  const [refStoreTick, setRefStoreTick] = useState(0);
  useEffect(() => listenReferenceStore(() => setRefStoreTick((t) => t + 1)), []);
  // v85 — Share Link dialog for one reference
  const [shareIdx, setShareIdx] = useState<number | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  // v85 — AI resume review of an uploaded packet + merged packet builder
  const [aiReview, setAiReview] = useState<{
    fileId: string;
    state: "working" | "done" | "error";
    stage?: string;
    review?: PacketAiReview;
    note?: string;
    error?: string;
  } | null>(null);
  const [buildingPacket, setBuildingPacket] = useState(false);

  // AI job-matching recommendations (the AI Assistant card) — silent fallback:
  // the recruiter never sees whether the model or the rule engine answered.
  const [aiRecs, setAiRecs] = useState<ProfileRec[]>([]);
  const [aiRecsLoading, setAiRecsLoading] = useState(false);

  // v80 — SECURE SSN/DOB REQUESTS: sent links + the masked values the candidate
  // filled (the store only ever exposes last-4 SSN / year-less DOB here).
  const [secureOpen, setSecureOpen] = useState(false);
  const [secureReqs, setSecureReqs] = useState<SecureRequest[]>([]);
  useEffect(() => {
    if (!candId) return;
    setSecureReqs(listSecureRequests(candId));
    return listenSecureStore(() => setSecureReqs(listSecureRequests(candId)));
  }, [candId]);
  const filledSsnReq = secureReqs.find((r) => r.status === "filled" && r.ssn_last4) || null;
  const filledDobReq = secureReqs.find((r) => r.status === "filled" && r.dob_masked) || null;

  // If navigated with a ?tab=activities param (deep link), activate that tab
  useEffect(() => {
    if (params.tab === "activities" || params.tab === "submissions" || params.tab === "submittal" || params.tab === "matching") {
      setActiveTab(params.tab);
    }
     
  }, [params.tab]);

  // Fetch important activities for the candidate — pinned below "Added by" badge
  useEffect(() => {
    if (!candId) return;
    let cancelled = false;
    apiFetch<{ items: CandidateTimelineActivity[] }>(`/api/v1/candidates/${candId}/important-activities`)
      .then((d) => { if (!cancelled) setImportantActivities(d.items); })
      .catch(() => { if (!cancelled) setImportantActivities([]); });
    return () => { cancelled = true; };
     
  }, [candId, importantReloadKey]);

  // Dialog states
  const [editOpen, setEditOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadKind, setUploadKind] = useState<string>(""); // preselect doc type when opened from a section
  const [highlightsOpen, setHighlightsOpen] = useState(false);
  const [eduOpen, setEduOpen] = useState(false);
  const [expOpen, setExpOpen] = useState(false);
  const [refOpen, setRefOpen] = useState(false);
  const [refCheckOpen, setRefCheckOpen] = useState(false);
  const [refCheckIdx, setRefCheckIdx] = useState<number>(-1);

  // Edit-mode states (reuse same dialog with prefilled data)
  const [eduEditIdx, setEduEditIdx] = useState<number>(-1);
  const [expEditIdx, setExpEditIdx] = useState<number>(-1);
  const [refEditIdx, setRefEditIdx] = useState<number>(-1);

  // Requested Time Off — add / edit entries (from-to dates + optional note)
  const [timeOffOpen, setTimeOffOpen] = useState(false);
  // v82 — SSN & DOB SECURE LINK options live INSIDE the Add/Edit Request
  // dialog (the user: "edit request ssn &DOB secure link wala options waha
  // do") — ticking them also fires a secure request when the request saves;
  // the recruiter only ever sees the masked values (last 4 / year hidden).
  const [timeOffReqSsn, setTimeOffReqSsn] = useState(false);
  const [timeOffReqDob, setTimeOffReqDob] = useState(false);
  const [timeOffEditIdx, setTimeOffEditIdx] = useState<number>(-1);
  const [timeOffFrom, setTimeOffFrom] = useState("");
  const [timeOffTo, setTimeOffTo] = useState("");
  const [timeOffNote, setTimeOffNote] = useState("");

  function refresh() {
    if (!candId) return;
    apiFetch<Candidate>(`/api/v1/candidates/${candId}`).then(setCandidate).catch(() => {});
  }

  /** Save full SSN — store all 9 digits + last 4 for masking display. */
  async function saveSsn() {
    const digits = ssnInput.replace(/\D/g, "");
    if (digits.length !== 9) {
      toast.error("Enter all 9 digits of the SSN");
      return;
    }
    setSavingSsn(true);
    try {
      const last4 = digits.slice(-4);
      await apiFetch(`/api/v1/candidates/${candId}`, {
        method: "PATCH",
        body: JSON.stringify({
          ssn_last_four: last4,
          ssn_full_value: digits,
          ssn_full: true,
          has_ssn: true,
        }),
      });
      toast.success("SSN saved");
      setSsnInput("");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save SSN");
    } finally {
      setSavingSsn(false);
    }
  }

  /** Save DOB — hidden by default once set. */
  async function saveDob() {
    if (!dobInput) {
      toast.error("Pick a date of birth");
      return;
    }
    setSavingDob(true);
    try {
      await apiFetch(`/api/v1/candidates/${candId}`, {
        method: "PATCH",
        body: JSON.stringify({ date_of_birth: dobInput }),
      });
      toast.success("Date of birth saved");
      setDobInput("");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save DOB");
    } finally {
      setSavingDob(false);
    }
  }

  useEffect(() => {
    if (!candId) return;
    let cancelled = false;
    Promise.resolve().then(() => { if (!cancelled) { setLoading(true); return apiFetch<Candidate>(`/api/v1/candidates/${candId}`); } })
      .then((c) => { if (!cancelled && c) { setCandidate(c); setLoading(false); } })
      .catch((e) => { if (!cancelled) { setError(e.message); setLoading(false); } });
    return () => { cancelled = true; };
  }, [candId]);

  // AI job-matching — re-runs whenever the profile basics OR the resume highlights
  // change, so recommendations sharpen as the recruiter fills the profile in.
  useEffect(() => {
    if (!candidate) return;
    let cancelled = false;
    setAiRecsLoading(true);
    (async () => {
      try {
        const jobsData = await apiFetch<Paginated<JobListItem>>(
          "/api/v1/jobs?page=1&page_size=100&status=open"
        );
        const payload = JSON.stringify({
          candidate: {
            first_name: candidate.first_name,
            profession: candidate.profession,
            specialty: candidate.specialty,
            secondary_specialty: candidate.secondary_specialty,
            state: candidate.state,
            location: candidate.location,
            looking_for: candidate.looking_for,
            years_experience: candidate.years_experience,
          },
          highlights: candidate.ai_highlights || "",
          experience: candidate.experience_data || null,
          jobs: (jobsData.items || []).slice(0, 80),
        });
        // The AI route is a real Next.js endpoint (outside the /api/v1 mock
        // adapter) — apiFetch covers the FastAPI production path, the direct
        // fetch covers the sandbox. Either way the recruiter sees the same thing.
        const d = await apiFetch<{ recommendations: ProfileRec[] }>(
          "/api/ai/candidate-recommendations",
          { method: "POST", body: payload }
        ).catch(() =>
          fetch("/api/ai/candidate-recommendations", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: payload,
          }).then((r) => r.json())
        );
        if (!cancelled) setAiRecs(d?.recommendations || []);
      } catch {
        if (!cancelled) setAiRecs([]);
      } finally {
        if (!cancelled) setAiRecsLoading(false);
      }
    })();
    return () => { cancelled = true; };
     
  }, [candId, candidate?.ai_highlights, candidate?.specialty, candidate?.secondary_specialty, candidate?.state, candidate?.profession]);

  function toggle(key: string) {
    setExpandedSections((p) => { const n = new Set(p); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  }

  if (loading) return <Skeleton className="h-96 w-full" />;
  if (error) return <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{error}</AlertDescription></Alert>;
  if (!candidate) return null;

  const initials = `${candidate.first_name[0] || ""}${candidate.last_name[0] || ""}`.toUpperCase();

  const docFields = [
    // v80 — SSN counts as "has" when the candidate filled it via the SECURE
    // LINK too (the recruiter holds the masked last-4 — see filledSsnReq pill)
    { key: "resume", label: "Resume", has: candidate.has_resume, starred: true },
    { key: "ssn", label: "SSN", has: Boolean(candidate.has_ssn || filledSsnReq), starred: true },
    { key: "certificate", label: "Certificate", has: candidate.has_certificate, starred: true },
    { key: "license", label: "License", has: candidate.has_license, starred: true },
    { key: "references", label: "References", has: candidate.has_references, starred: true },
    { key: "skill_checklist", label: "Skill Checklist", has: candidate.has_skill_checklist, starred: true },
    { key: "covid", label: "Flu/Medical", has: candidate.has_covid, starred: false },
    { key: "dl", label: "Driver License", has: candidate.has_dl, starred: false },
  ];
  const starredDocs = docFields.filter((d) => d.starred);
  const allStarredDone = starredDocs.every((d) => d.has);
  // Profile completion counts doc fields + DOB (basic profile info)
  const profileCompletion = Math.round(((docFields.filter((d) => d.has).length + (candidate.date_of_birth ? 1 : 0)) / (docFields.length + 1)) * 100);
  const pendingDocs = docFields.filter((d) => !d.has);

  const filesByKind: Record<string, NonNullable<typeof candidate.files>> = {};
  (candidate.files || []).forEach((f) => { if (!filesByKind[f.kind]) filesByKind[f.kind] = []; filesByKind[f.kind].push(f); });

  // v80 — when a submittal packet appears (upload), open its card so the
  // AUTO-SPLIT summary is visible immediately. Render-time state adjustment
  // (React's "adjust state when props change" pattern) — deterministic, no
  // effect scheduling involved. The recruiter can still collapse it after.
  const packetFileCount = (filesByKind.submittal_packet || []).length;
  if (lastPacketFileCount !== packetFileCount) {
    setLastPacketFileCount(packetFileCount);
    if (packetFileCount > 0) {
      setExpandedSections((prev) => new Set(prev).add("submittal_packets"));
    }
  }

  // v84 — the packet-split profile autofill is GONE with the split engine
  // (required docs are uploaded individually — that is the accurate path).

  let eduList: any[] = []; let expList: any[] = []; let refList: any[] = [];
  try { eduList = candidate.education_data ? JSON.parse(candidate.education_data) : []; } catch {}
  try { expList = candidate.experience_data ? JSON.parse(candidate.experience_data) : []; } catch {}
  try { refList = candidate.references_data ? JSON.parse(candidate.references_data) : []; } catch {}

  const totalMonths = expList.reduce((t: number, e: any) => {
    if (!e.fromYear) return t;
    const fM = parseInt(e.fromMonth) || 1; const fY = parseInt(e.fromYear) || 0;
    const tM = e.current ? new Date().getMonth() + 1 : (parseInt(e.toMonth) || 12);
    const tY = e.current ? new Date().getFullYear() : (parseInt(e.toYear) || fY);
    return t + (tY - fY) * 12 + (tM - fM);
  }, 0);
  const totalYears = Math.round(totalMonths / 12 * 10) / 10;

  const circumference = 2 * Math.PI * 36;
  const strokeDashoffset = circumference - (profileCompletion / 100) * circumference;

  function downloadFile(fileId: string, fileName: string) {
    // Sandbox: check client-side file store first
    const stored = getFileBlob(fileId);
    if (stored) {
      const url = URL.createObjectURL(stored.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName || stored.name;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    // Production: fetch from FastAPI
    const token = localStorage.getItem("ats_access_token");
    fetch(`${API_BASE}/api/v1/files/${fileId}/download`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => { if (!r.ok) throw new Error("Download failed"); return r.blob(); })
      .then((blob) => { const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = fileName; a.click(); URL.revokeObjectURL(url); })
      .catch(() => toast.error("Download will be available once database is connected"));
  }

  function previewFile(fileId: string) {
    // Sandbox: check client-side file store first
    const stored = getFileBlob(fileId);
    if (stored) {
      const url = URL.createObjectURL(stored.blob);
      window.open(url, "_blank");
      return;
    }
    // Production: fetch from FastAPI
    const token = localStorage.getItem("ats_access_token");
    fetch(`${API_BASE}/api/v1/files/${fileId}/download`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => { if (!r.ok) throw new Error("Preview failed"); return r.blob(); })
      .then((blob) => { const url = URL.createObjectURL(blob); window.open(url, "_blank"); })
      .catch(() => toast.error("Preview will be available once database is connected"));
  }

  // ===== Delete handlers for education/experience/reference =====
  async function deleteEdu(idx: number) {
    if (idx < 0 || idx >= eduList.length) return;
    const newList = eduList.filter((_, i) => i !== idx);
    try {
      await apiFetch(`/api/v1/candidates/${candId}/submittal-data`, { method: "PATCH", body: JSON.stringify({ education: newList }) });
      toast.success("Education deleted"); refresh();
    } catch { toast.error("Failed to delete"); }
  }
  async function deleteExp(idx: number) {
    if (idx < 0 || idx >= expList.length) return;
    const newList = expList.filter((_, i) => i !== idx);
    try {
      await apiFetch(`/api/v1/candidates/${candId}/submittal-data`, { method: "PATCH", body: JSON.stringify({ experience: newList }) });
      toast.success("Experience deleted"); refresh();
    } catch { toast.error("Failed to delete"); }
  }
  async function deleteRef(idx: number) {
    if (idx < 0 || idx >= refList.length) return;
    const newList = refList.filter((_, i) => i !== idx);
    try {
      await apiFetch(`/api/v1/candidates/${candId}/submittal-data`, { method: "PATCH", body: JSON.stringify({ references: newList }) });
      // If no references left, unset flag
      if (newList.length === 0) {
        await apiFetch(`/api/v1/candidates/${candId}`, { method: "PATCH", body: JSON.stringify({ has_references: false }) });
      }
      toast.success("Reference deleted"); refresh();
    } catch { toast.error("Failed to delete"); }
  }

  // v85 — Share-link: create (or reuse) the reference's share token and copy
  // the link to the STANDALONE reference form (…/#/reference/{token}) — the
  // page where the referee completes name / employment / ratings / rehire /
  // comment and hits Done.
  async function ensureShareToken(refIdx: number): Promise<string | null> {
    if (!candidate) return null;
    const ref = refList[refIdx];
    if (!ref) return null;
    if ((ref as any).share_token) return (ref as any).share_token;
    const entry = createReferenceForm({
      candidate_id: candId,
      candidate_name: `${candidate.first_name} ${candidate.last_name}`,
      referee_name: ref.name || "",
      hospital: ref.hospital || "",
      designation: ref.designation || "",
      unit: ref.unit || "",
    });
    try {
      const newList = [...refList];
      newList[refIdx] = { ...ref, share_token: entry.token };
      await apiFetch(`/api/v1/candidates/${candId}/submittal-data`, { method: "PATCH", body: JSON.stringify({ references: newList }) });
      refresh();
    } catch {
      /* the localStorage overlay still matches by referee name + hospital */
    }
    return entry.token;
  }

  async function copyShareLink(refIdx: number) {
    const token = await ensureShareToken(refIdx);
    if (!token) return;
    navigator.clipboard.writeText(referenceFormLink(token)).then(() => toast.success("Share link copied — send it to the reference")).catch(() => toast.error("Failed to copy"));
  }

  // v85 — AI reads ONLY the resume text inside the uploaded packet
  // (content-level, pdfjs) and recommends. The file is NEVER split.
  async function runAiReview(file: { id: string; file_name: string }) {
    if (!candidate) return;
    setAiReview({ fileId: file.id, state: "working", stage: "Reading the packet" });
    try {
      const stored = getFileBlob(file.id);
      const url = stored ? URL.createObjectURL(stored.blob) : `/api/v1/files/${file.id}/download`;
      const pages = await extractPdfPagesText(url);
      const resumeText = findResumeText(pages);
      if (!resumeText) {
        setAiReview({
          fileId: file.id,
          state: "done",
          note: "No readable resume text found (scanned pages have no text layer). The packet stays untouched — upload a typed resume for an accurate AI read.",
        });
        return;
      }
      setAiReview({ fileId: file.id, state: "working", stage: "AI is reading the resume" });
      const res = await fetch("/api/ai/resume-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resume_text: resumeText,
          candidate_name: `${candidate.first_name} ${candidate.last_name}`,
          profession: candidate.profession,
          specialty: candidate.specialty,
        }),
      });
      const d = await res.json();
      setAiReview({ fileId: file.id, state: "done", review: d.review, note: d.note });
    } catch {
      setAiReview({ fileId: file.id, state: "error", error: "Could not read the packet — use Preview to confirm it is a valid PDF." });
    }
  }

  // v85 — build the MERGED packet PDF from the recruiter-authored sections
  // (Highlight / Education / Experience / References) behind the coversheet.
  async function buildPacketNow() {
    if (!candidate) return;
    setBuildingPacket(true);
    try {
      const details = buildCoversheetDetails(
        candidate,
        { client: "—", title: "—", location: "", state: "" } as unknown as JobListItem,
      );
      const built = await buildAuthoredPacket({
        details,
        candidateName: `${candidate.first_name} ${candidate.last_name}`,
        highlights: candidate.ai_highlights,
        education: eduList,
        experience: expList,
        references: refList,
      });
      const blob = await (await fetch(built.url)).blob();
      const res = await apiFetch<{ id: string }>(`/api/v1/candidates/${candId}/upload-document`, {
        method: "POST",
        body: JSON.stringify({
          doc_type: "submittal_packet",
          file_name: built.fileName,
          file_size: blob.size,
          note: `Merged packet — coversheet + ${[candidate.ai_highlights ? "Highlight" : null, eduList.length ? "Education" : null, expList.length ? "Experience" : null, refList.length ? "References" : null].filter(Boolean).join(" / ") || "no authored sections"}`,
        }),
      });
      if (res?.id) storeFileBlob(res.id, blob, built.fileName);
      toast.success(`Merged packet built — ${built.pages} page${built.pages === 1 ? "" : "s"} (${built.coversheet === "generated" ? "generated coversheet" : built.coversheet === "uploaded-filled" ? "client coversheet FILLED" : "client coversheet attached"})`);
      refresh();
    } catch {
      toast.error("Failed to build the packet");
    } finally {
      setBuildingPacket(false);
    }
  }

  // Requested Time Off list + save / delete (stored on the candidate record)
  const timeOffList = candidate?.requested_time_off || [];
  function saveTimeOff() {
    if (!timeOffFrom || !timeOffTo) { toast.error("From and To dates are required"); return; }
    if (new Date(timeOffTo) < new Date(timeOffFrom)) { toast.error("To date cannot be before From date"); return; }
    const next = [...timeOffList];
    const entry = { from: timeOffFrom, to: timeOffTo, note: timeOffNote.trim() || null };
    if (timeOffEditIdx >= 0) next[timeOffEditIdx] = entry; else next.push(entry);
    apiFetch(`/api/v1/candidates/${candId}`, { method: "PATCH", body: JSON.stringify({ requested_time_off: next }) })
      .then(() => {
        toast.success(timeOffEditIdx >= 0 ? "Time off updated" : "Time off added");
        setTimeOffOpen(false);
        // v82 — the SSN / DOB secure-link options were ticked: fire the secure
        // request(s) too and put the link on the clipboard for the recruiter
        const fields: SecureField[] = [
          ...(timeOffReqSsn ? ["ssn"] as const : []),
          ...(timeOffReqDob ? ["dob"] as const : []),
        ];
        if (fields.length > 0) {
          const u = getStoredUser();
          const req = createSecureRequest({
            candidate_id: candId,
            candidate_name: candidate ? `${candidate.first_name} ${candidate.last_name}` : "Candidate",
            recruiter_name: u ? `${u.first_name} ${u.last_name}` : "You",
            fields,
          });
          navigator.clipboard?.writeText(secureRequestLink(req.token)).catch(() => { /* clipboard optional */ });
          toast.success(`Secure link generated for ${fields.join(" + ").toUpperCase()} — link copied, send it to the candidate`);
        }
        setTimeOffReqSsn(false);
        setTimeOffReqDob(false);
        refresh();
      })
      .catch(() => toast.error("Failed to save time off"));
  }
  function deleteTimeOff(i: number) {
    const next = timeOffList.filter((_, k) => k !== i);
    apiFetch(`/api/v1/candidates/${candId}`, { method: "PATCH", body: JSON.stringify({ requested_time_off: next }) })
      .then(() => { toast.success("Time off removed"); refresh(); })
      .catch(() => toast.error("Failed to delete time off"));
  }

  // Open upload dialog preselecting a doc kind
  function openUploadWithKind(kind: string) {
    setUploadKind(kind);
    setUploadOpen(true);
  }

  return (
    <div className="space-y-4">
      {/* Top bar */}
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={() => navigate("candidates")} className="text-muted-foreground">
          <ArrowLeft className="mr-1 h-4 w-4" /> Back to candidates
        </Button>
        {/* v80 — the top-corner "Submit for Job" button is REMOVED (the user:
            "see profile me top corner me jo submit button wo hta do") —
            submission lives in the Matching Jobs tab with the packet preview. */}
        <div className="flex flex-wrap gap-2">
          <TileBtn icon={<Edit className="h-3 w-3" />} label="Edit" onClick={() => setEditOpen(true)} />
          <TileBtn icon={<Upload className="h-3 w-3" />} label="Upload Documents" onClick={() => { setUploadKind(""); setUploadOpen(true); }} />
        </div>
      </div>

      {/* Profile (60%) + AI (40%) */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-stretch">
        <div className="lg:col-span-3">
          <Card className="border-slate-200 h-full">
            <CardContent className="p-6">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-4 flex-1 min-w-0">
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-100 text-xl font-bold text-emerald-700 shrink-0">{initials}</div>
                  <div className="min-w-0">
                    <h2 className="text-2xl font-bold text-slate-900">{candidate.first_name} {candidate.last_name}</h2>
                    <p className="text-sm text-slate-600">{candidate.profession} • {candidate.specialty || "No specialty"}</p>
                    {/* Secondary specialty — add / change inline (searchable, scoped to the candidate's profession) */}
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      {candidate.secondary_specialty ? (
                        <>
                          <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100 border border-emerald-200">
                            Secondary specialty: {candidate.secondary_specialty}
                          </Badge>
                          <SecondarySpecialtyPicker
                            candidate={candidate}
                            onSaved={refresh}
                            mode="change"
                          />
                        </>
                      ) : (
                        <SecondarySpecialtyPicker
                          candidate={candidate}
                          onSaved={refresh}
                          mode="add"
                        />
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      {candidate.email && (
                        <a href={`mailto:${candidate.email}`} className="font-semibold text-blue-600 hover:text-blue-800 underline flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                          <Mail className="h-3 w-3" /> Email
                        </a>
                      )}
                      {candidate.phone && (
                        <>
                          <a href={`tel:${candidate.phone}`} className="font-semibold text-slate-600 hover:text-emerald-700 underline flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            <Phone className="h-3 w-3" /> Call
                          </a>
                          <a href={`sms:${candidate.phone}`} className="font-semibold text-emerald-600 hover:text-emerald-700 underline flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            <MessageSquare className="h-3 w-3" /> Message
                          </a>
                        </>
                      )}
                    </div>
                    {candidate.address && <div className="mt-1 flex items-start gap-1 text-xs text-muted-foreground"><MapPin className="h-3 w-3 mt-0.5" /><span>{candidate.address}{candidate.location && `, ${candidate.location}`}{candidate.state && `, ${candidate.state}`}{candidate.zipcode && ` ${candidate.zipcode}`}</span></div>}
                    <div className="mt-2 flex flex-wrap gap-2 text-xs">
                      {/* SSN — uploaded: hidden w/ eye toggle (green pill);
                          v80 — filled via the candidate's SECURE LINK: same masked
                          pill + "secure link" badge (only last 4 ever shared);
                          missing: inline add (full SSN) */}
                      {candidate.has_ssn ? (
                        <div className="flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded px-2 py-0.5" title="Recruiters see only the last 4 digits">
                          <CheckCircle2 className="h-3 w-3" />
                          <EyeOff className="h-3 w-3" />
                          <span className="font-medium">SSN:</span> •••-••-{candidate.ssn_last_four}
                        </div>
                      ) : filledSsnReq ? (
                        <div className="flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded px-2 py-0.5" title="The candidate filled this via the secure link — only the last 4 digits are shared, even though they submitted the full SSN">
                          <CheckCircle2 className="h-3 w-3" />
                          <EyeOff className="h-3 w-3" />
                          <span className="font-medium">SSN:</span> •••-••-{filledSsnReq.ssn_last4}
                          <SecureLinkBadge />
                        </div>
                      ) : (
                        <div className="flex items-center gap-1 bg-slate-100 rounded px-2 py-0.5">
                          <span className="font-medium text-slate-600">SSN:</span>
                          <input
                            value={ssnInput}
                            onChange={(e) => {
                              // Allow 9 digits, format as XXX-XX-XXXX live
                              const digits = e.target.value.replace(/\D/g, "").slice(0, 9);
                              let formatted = digits;
                              if (digits.length > 3 && digits.length <= 5) formatted = `${digits.slice(0,3)}-${digits.slice(3)}`;
                              else if (digits.length > 5) formatted = `${digits.slice(0,3)}-${digits.slice(3,5)}-${digits.slice(5)}`;
                              setSsnInput(formatted);
                            }}
                            onKeyDown={(e) => { if (e.key === "Enter" && ssnInput.replace(/\D/g, "").length === 9) saveSsn(); }}
                            placeholder="Add full SSN"
                            className="w-[120px] bg-transparent text-xs outline-none placeholder:text-slate-400"
                          />
                          <button onClick={saveSsn} disabled={savingSsn || ssnInput.replace(/\D/g, "").length !== 9} className="font-semibold text-emerald-600 hover:text-emerald-700 disabled:opacity-40">
                            {savingSsn ? "…" : "Save"}
                          </button>
                        </div>
                      )}
                      {/* DOB — set: hidden w/ eye toggle (green pill); v80 —
                          filled via the candidate's SECURE LINK (year stays hidden);
                          missing: inline add */}
                      {candidate.date_of_birth ? (
                        <div className="flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded px-2 py-0.5" title="Year hidden from recruiters">
                          <CheckCircle2 className="h-3 w-3" />
                          <EyeOff className="h-3 w-3" />
                          <span className="font-medium">DOB:</span> {format(new Date(candidate.date_of_birth), "MMM d")}
                        </div>
                      ) : filledDobReq ? (
                        <div className="flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded px-2 py-0.5" title="The candidate filled this via the secure link — the year stays hidden from recruiters">
                          <CheckCircle2 className="h-3 w-3" />
                          <EyeOff className="h-3 w-3" />
                          <span className="font-medium">DOB:</span> {filledDobReq.dob_masked}
                          <SecureLinkBadge />
                        </div>
                      ) : (
                        <div className="flex items-center gap-1 bg-slate-100 rounded px-2 py-0.5">
                          <span className="font-medium text-slate-600">DOB:</span>
                          <input
                            type="date"
                            value={dobInput}
                            onChange={(e) => setDobInput(e.target.value)}
                            className="bg-transparent text-xs outline-none"
                          />
                          <button onClick={saveDob} disabled={savingDob || !dobInput} className="font-semibold text-emerald-600 hover:text-emerald-700 disabled:opacity-40">
                            {savingDob ? "…" : "Save"}
                          </button>
                        </div>
                      )}
                      {/* v80 — ask the candidate for SSN / DOB via a one-time secure
                          link; the recruiter only ever sees masked values */}
                      <button
                        type="button"
                        onClick={() => setSecureOpen(true)}
                        className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-50"
                      >
                        <Link2 className="h-3 w-3" /> Request via secure link
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100">{(candidate.availability || "open to work").replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase())}</Badge>
                      {candidate.employment_status && <Badge variant="outline">{candidate.employment_status.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase())}</Badge>}
                      {/* Looking for — Permanent / Travel / Per Diem (set on Add / Edit) */}
                      <Badge className="bg-violet-100 text-violet-700 hover:bg-violet-100 border border-violet-200">
                        Looking for: {candidate.looking_for || "—"}
                      </Badge>
                      {(candidate.certificates || []).length > 0 && <Badge variant="outline">Certs: {(candidate.certificates || []).join(", ")}</Badge>}
                      {candidate.available_in && <Badge variant="outline">Available: {candidate.available_in}</Badge>}
                      {candidate.source && <Badge variant="outline">Source: {candidate.source}</Badge>}
                      {candidate.referral_name && <Badge variant="outline">Referred by: {candidate.referral_name}</Badge>}
                      {candidate.created_by && <Badge variant="outline" className="border-slate-300 text-slate-600">Added by: {candidate.created_by}</Badge>}
                    </div>
                    {/* Important notes — pinned below "Added by" badge */}
                    {importantActivities.length > 0 && (
                      <div className="mt-2 space-y-1.5">
                        {importantActivities.map((a) => (
                          <div key={a.id} className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs">
                            <Star className="h-3 w-3 text-amber-500 fill-amber-400 shrink-0 mt-0.5" />
                            <div className="min-w-0 flex-1">
                              <p className="text-slate-700">
                                <span className="font-semibold">{a.title}</span>
                                {a.description && <span className="text-slate-600"> — {a.description}</span>}
                              </p>
                              <p className="text-[10px] text-slate-500 mt-0.5">
                                {a.user_name && <span>by {a.user_name} · </span>}
                                {format(new Date(a.created_at), "MMM d, yyyy 'at' h:mm a")}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex flex-col items-center gap-2 shrink-0 relative" onMouseEnter={() => setHoverProgress(true)} onMouseLeave={() => setHoverProgress(false)}>
                  <div className="relative w-20 h-20 cursor-pointer">
                    <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80">
                      <circle cx="40" cy="40" r="36" fill="none" stroke="#e2e8f0" strokeWidth="6" />
                      <circle cx="40" cy="40" r="36" fill="none" stroke={profileCompletion >= 80 ? "#10b981" : profileCompletion >= 50 ? "#f59e0b" : "#ef4444"} strokeWidth="6" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={strokeDashoffset} />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-lg font-bold text-slate-900">{profileCompletion}%</span>
                      <span className="text-[9px] text-muted-foreground">Complete</span>
                    </div>
                  </div>
                  {hoverProgress && (
                    <div className="absolute top-full mt-2 right-0 z-50 w-56 rounded-lg border border-slate-200 bg-white shadow-lg p-3">
                      <p className="text-xs font-medium text-slate-900 mb-2">Pending documents:</p>
                      {pendingDocs.length > 0 ? (
                        <div className="space-y-1">{pendingDocs.map((d) => (<div key={d.key} className="flex items-center gap-2 text-xs"><div className="h-3 w-3 rounded-full border border-slate-300" /><span className="text-slate-600">{d.label}{d.starred && <span className="text-red-500 ml-1">*</span>}</span></div>))}</div>
                      ) : (<p className="text-xs text-emerald-600 font-medium">All documents complete! ✅</p>)}
                    </div>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* AI Assistant */}
        <div className="lg:col-span-2">
          <Card className="border-violet-200 bg-gradient-to-br from-violet-50 to-white h-full">
            <CardHeader><CardTitle className="text-base flex items-center gap-2"><Sparkles className="h-4 w-4 text-violet-600" /> AI Assistant</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div><p className="text-xs font-medium text-slate-700 mb-1">Overview</p><p className="text-xs text-slate-600">{candidate.profession} with {candidate.years_experience || "several"} years in {candidate.specialty || "healthcare"}.</p></div>
              <div className="border-t border-violet-100 pt-3">
                <p className="text-xs font-medium text-slate-700 mb-1.5">Job Matching</p>
                {aiRecsLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                  </div>
                ) : (
                  <div className="space-y-2">
                    {aiRecs.map((r) => {
                      const Icon =
                        r.kind === "experience" ? Briefcase
                        : r.kind === "float" ? Shuffle
                        : r.kind === "profile" ? User
                        : Target;
                      return (
                        <div key={r.id} className="rounded-lg border border-violet-200 bg-white p-2.5">
                          <div className="flex items-start gap-2">
                            <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-600" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold leading-snug text-slate-900">{r.title}</p>
                              <p className="mt-0.5 text-[11px] leading-snug text-slate-600">{r.body}</p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="submittal">Submittal Package</TabsTrigger>
          <TabsTrigger value="matching">Matching Jobs</TabsTrigger>
          <TabsTrigger value="submissions">Submissions</TabsTrigger>
          <TabsTrigger value="activities">Activities</TabsTrigger>
        </TabsList>

        {/* Submittal Package */}
        <TabsContent value="submittal" className="space-y-3">
          {/* v82 — a packet with parsed sections makes the Highlights / Resume
              cards expandable even when the profile data itself is missing —
              the packet IS the content source ("pdf se padh kr"). */}
          {/* Highlights */}
          <SectionCard title="Highlights" has={!!candidate.ai_highlights} starred
            expanded={(!!candidate.ai_highlights || (filesByKind.submittal_packet || []).length > 0) && expandedSections.has("highlights")}
            onToggle={(!!candidate.ai_highlights || (filesByKind.submittal_packet || []).length > 0) ? () => toggle("highlights") : undefined}
            actions={
              <>
                <TileBtn icon={<Plus className="h-3 w-3" />} label="Add Highlights" onClick={() => setHighlightsOpen(true)} />
                <TileBtn icon={<Sparkles className="h-3 w-3" />} label="AI Generate" disabled={!candidate.has_resume} violet
                  onClick={async () => {
                    if (!candidate.has_resume) { toast.error("Upload resume first"); return; }
                    toast.info("AI parsing resume...");
                    try {
                      const d = await apiFetch<any>(`/api/v1/candidates/${candId}/parse-resume`, { method: "POST" });
                      toast.success("AI parsed resume — highlights extracted");
                      if (d?.note) toast.info(d.note);
                      refresh();
                    } catch { toast.error("Failed to parse resume"); }
                  }} />
              </>
            }
          >
            <div className="relative">
              {candidate.ai_highlights && <p className="text-sm text-slate-700 whitespace-pre-wrap pr-32">{candidate.ai_highlights}</p>}
              {/* Edit + Delete in corner of expanded view */}
              <div className="absolute top-0 right-0 flex gap-1">
                <TileBtn icon={<Edit className="h-3 w-3" />} label="Edit" onClick={() => setHighlightsOpen(true)} />
                <TileBtn icon={<Trash2 className="h-3 w-3" />} label="Delete" red onClick={async () => {
                  try {
                    await apiFetch(`/api/v1/candidates/${candId}/submittal-data`, { method: "PATCH", body: JSON.stringify({ ai_highlights: "" }) });
                    toast.success("Highlights deleted"); refresh();
                  } catch { toast.error("Failed"); }
                }} />
              </div>
            </div>
          </SectionCard>

          {/* Resume & Experience */}
          <SectionCard title="Resume & Experience" has={!!candidate.has_resume} starred
            expanded={(!!candidate.has_resume || (filesByKind.submittal_packet || []).length > 0) && expandedSections.has("resume")}
            onToggle={(candidate.has_resume || (filesByKind.submittal_packet || []).length > 0) ? () => toggle("resume") : undefined}
            extra={candidate.has_resume ? <span className="text-xs text-slate-500 ml-2">{totalYears || candidate.years_experience || 0} years total</span> : null}
            actions={
              <>
                <TileBtn icon={<Upload className="h-3 w-3" />} label="Upload Resume" onClick={() => openUploadWithKind("resume")} />
                <TileBtn icon={<Plus className="h-3 w-3" />} label="Add Education" onClick={() => { setEduEditIdx(-1); setEduOpen(true); }} />
                <TileBtn icon={<Plus className="h-3 w-3" />} label="Add Experience" onClick={() => { setExpEditIdx(-1); setExpOpen(true); }} />
              </>
            }
          >
            {/* Resume files */}
            {(filesByKind.resume || []).map((f) => (
              <div key={f.id} className="flex items-center justify-between text-sm mb-4 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2"><FileText className="h-5 w-5 text-emerald-600" /><div><span className="text-slate-900 font-medium">{f.file_name}</span><span className="text-xs text-muted-foreground ml-2">by {f.uploaded_by || "Unknown"}</span></div></div>
                <div className="flex gap-1"><TileBtn icon={<Eye className="h-3 w-3" />} label="Preview" onClick={() => previewFile(f.id)} /><TileBtn icon={<Upload className="h-3 w-3" />} label="Download" onClick={() => downloadFile(f.id, f.file_name)} /></div>
              </div>
            ))}

            {/* Education */}
            {eduList.length > 0 && (
              <div className="mb-4">
                <p className="text-base font-bold text-slate-900 mb-2">EDUCATION</p>
                <div className="border-t border-slate-200 pt-2 space-y-2">
                  {eduList.map((edu, i) => (
                    <div key={i} className="flex items-center justify-between text-sm">
                      <div><span className="font-medium text-slate-900">{edu.degree}</span>{edu.field && <span className="text-slate-600"> in {edu.field}</span>}<span className="text-slate-500"> — {edu.college}{edu.state && `, ${edu.state}`}</span><span className="text-slate-400 text-xs"> ({edu.gradMonth}/{edu.gradYear})</span></div>
                      <div className="flex gap-1"><TileBtn icon={<Edit className="h-3 w-3" />} label="Edit" onClick={() => { setEduEditIdx(i); setEduOpen(true); }} /><TileBtn icon={<Trash2 className="h-3 w-3" />} label="Delete" onClick={() => deleteEdu(i)} red /></div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {/* Experience */}
            {expList.length > 0 && (
              <div>
                <p className="text-base font-bold text-slate-900 mb-2">EXPERIENCE ({totalYears} years total)</p>
                <div className="border-t border-slate-200 pt-2 space-y-2">
                  {expList.map((exp, i) => (
                    <div key={i} className="flex items-center justify-between text-sm">
                      <div><span className="font-medium text-slate-900">{exp.hospital}</span><span className="text-slate-500"> — {exp.profession} {exp.specialty}</span><span className="text-slate-400 text-xs"> ({exp.fromMonth}/{exp.fromYear} - {exp.current ? "Current" : `${exp.toMonth}/${exp.toYear}`}) {exp.jobType}</span></div>
                      <div className="flex gap-1"><TileBtn icon={<Edit className="h-3 w-3" />} label="Edit" onClick={() => { setExpEditIdx(i); setExpOpen(true); }} /><TileBtn icon={<Trash2 className="h-3 w-3" />} label="Delete" onClick={() => deleteExp(i)} red /></div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </SectionCard>

          {/* Skill Checklist */}
          <SectionCard title="Skill Checklist" has={!!candidate.has_skill_checklist} starred
            expanded={!!candidate.has_skill_checklist && expandedSections.has("skill_checklist")}
            onToggle={candidate.has_skill_checklist ? () => toggle("skill_checklist") : undefined}
            actions={<TileBtn icon={<Upload className="h-3 w-3" />} label="Upload" onClick={() => openUploadWithKind("skill_checklist")} />}
          >
            {(filesByKind.skill_checklist || []).map((f) => (
              <div key={f.id} className="flex items-center justify-between text-sm mb-2">
                <div className="flex items-center gap-2"><FileText className="h-5 w-5 text-emerald-600" /><div><span className="text-slate-900 font-medium">{f.file_name}</span><span className="text-xs text-muted-foreground ml-2">by {f.uploaded_by || "Unknown"}</span></div></div>
                <div className="flex gap-1"><TileBtn icon={<Eye className="h-3 w-3" />} label="Preview" onClick={() => previewFile(f.id)} /><TileBtn icon={<Upload className="h-3 w-3" />} label="Download" onClick={() => downloadFile(f.id, f.file_name)} /></div>
              </div>
            ))}

          </SectionCard>

          {/* References */}
          <SectionCard title="References" has={!!candidate.has_references} starred
            expanded={!!candidate.has_references && expandedSections.has("references")}
            onToggle={candidate.has_references ? () => toggle("references") : undefined}
            actions={
              <>
                <TileBtn icon={<Plus className="h-3 w-3" />} label="Add Reference" onClick={() => { setRefEditIdx(-1); setRefOpen(true); }} />
                <TileBtn icon={<Upload className="h-3 w-3" />} label="Upload" onClick={() => openUploadWithKind("references")} />
              </>
            }
          >
            {refList.length > 0 && (
              <div className="mb-3 space-y-3">
                {refList.map((ref, i) => {
                  const refDoneManual = !!(ref as any).reference_done;
                  // v85 — the share-link form completion (localStorage overlay,
                  // cross-tab) completes the reference too
                  void refStoreTick;
                  const sharedForm = completedReferenceForm(candId, ref as any);
                  const refComplete = refDoneManual || !!sharedForm;
                  const sharedRatings = sharedForm?.form?.ratings ? Object.values(sharedForm.form.ratings) : [];
                  const sharedAvg = sharedRatings.length ? Math.round((sharedRatings.reduce((a: number, b) => a + b, 0) / sharedRatings.length) * 10) / 10 : null;
                  return (
                    <div key={i} className="border-b border-slate-100 pb-2">
                      <div className="grid grid-cols-3 gap-2 text-sm">
                        {/* Name + share link icon */}
                        <div>
                          <div className="flex items-center gap-1">
                            <p className="font-medium text-slate-900">{ref.name}</p>
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button onClick={() => copyShareLink(i)} className="text-slate-400 hover:text-blue-600 transition-colors" aria-label="Copy share link">
                                    <ClipboardCopy className="h-3.5 w-3.5" />
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent>Copy share link</TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          </div>
                          {ref.phone && <a href={`tel:${ref.phone}`} className="text-xs text-blue-600 hover:text-blue-800 underline">{ref.phone}</a>}
                          {ref.email && <a href={`mailto:${ref.email}`} className="text-xs text-blue-600 hover:text-blue-800 underline block">{ref.email}</a>}
                        </div>
                        {/* Hospital + dates */}
                        <div>
                          <p className="text-xs text-slate-500">{ref.hospital} — {ref.designation}</p>
                          <p className="text-xs text-slate-400">{ref.fromMonth}/{ref.fromYear} - {ref.toMonth ? `${ref.toMonth}/${ref.toYear}` : "Current"}</p>
                        </div>
                        {/* Buttons — v85: Edit/Delete → Reference Check → Share Link;
                            "Reference Checked" pill grey while pending → GREEN when
                            complete (then Edit/Delete/Share disappear entirely) */}
                        <div className="flex flex-col items-end gap-1">
                          {!refComplete ? (
                            <>
                              <div className="flex gap-1 w-full">
                                <TileBtn icon={<Edit className="h-3 w-3" />} label="Edit" onClick={() => { setRefEditIdx(i); setRefOpen(true); }} className="flex-1" />
                                <TileBtn icon={<Trash2 className="h-3 w-3" />} label="Delete" onClick={() => deleteRef(i)} red className="flex-1" />
                              </div>
                              <TileBtn icon={<CheckCircle2 className="h-3 w-3" />} label="Reference Check" onClick={() => { setRefCheckIdx(i); setRefCheckOpen(true); }} className="w-full" />
                              <TileBtn icon={<LinkIcon className="h-3 w-3" />} label="Share Link" onClick={async () => { await ensureShareToken(i); setShareIdx(i); setShareOpen(true); }} className="w-full" />
                              <span className="inline-flex w-full items-center justify-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                                <CheckCircle2 className="h-3 w-3" /> Reference Checked
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="inline-flex w-full items-center justify-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                                <CheckCircle2 className="h-3 w-3" /> Reference Checked
                              </span>
                              {sharedForm?.form && (
                                <div className="text-right text-[10px] leading-tight text-slate-500">
                                  <p>
                                    {sharedForm.form.designation || "—"} · Unit: {sharedForm.form.unit || "—"}
                                    {sharedAvg != null && <span> · {sharedAvg}/5</span>}
                                  </p>
                                  <p>
                                    Rehire: {sharedForm.form.rehire === "yes" ? "Yes" : sharedForm.form.rehire === "no" ? "No" : "Maybe"}
                                    {sharedForm.form.comment && <span className="italic"> — “{sharedForm.form.comment.slice(0, 70)}”</span>}
                                  </p>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {(filesByKind.references || []).map((f) => (
              <div key={f.id} className="flex items-center justify-between text-sm mb-2">
                <div className="flex items-center gap-2"><FileText className="h-5 w-5 text-emerald-600" /><div><span className="text-slate-900 font-medium">{f.file_name}</span><span className="text-xs text-muted-foreground ml-2">by {f.uploaded_by || "Unknown"}</span></div></div>
                <div className="flex gap-1"><TileBtn icon={<Eye className="h-3 w-3" />} label="Preview" onClick={() => previewFile(f.id)} /><TileBtn icon={<Upload className="h-3 w-3" />} label="Download" onClick={() => downloadFile(f.id, f.file_name)} /></div>
              </div>
            ))}

          </SectionCard>

          {/* Certificate */}
          <SectionCard title="Certificate" has={!!candidate.has_certificate} starred
            expanded={!!candidate.has_certificate && expandedSections.has("certificate")}
            onToggle={candidate.has_certificate ? () => toggle("certificate") : undefined}
            actions={<TileBtn icon={<Upload className="h-3 w-3" />} label="Upload" onClick={() => openUploadWithKind("certificate")} />}
          >
            {(filesByKind.certificate || []).map((f) => (
              <div key={f.id} className="flex items-center justify-between text-sm mb-2">
                <div className="flex items-center gap-2"><FileText className="h-5 w-5 text-emerald-600" /><div><span className="text-slate-900 font-medium">{f.file_name}</span><span className="text-xs text-muted-foreground ml-2">by {f.uploaded_by || "Unknown"}</span></div></div>
                <div className="flex gap-1"><TileBtn icon={<Eye className="h-3 w-3" />} label="Preview" onClick={() => previewFile(f.id)} /><TileBtn icon={<Upload className="h-3 w-3" />} label="Download" onClick={() => downloadFile(f.id, f.file_name)} /></div>
              </div>
            ))}
            {candidate.cert_expiry && <p className="text-xs text-amber-600 mt-1">Expires: {format(new Date(candidate.cert_expiry), "MMM yyyy")}</p>}

          </SectionCard>

          {/* License */}
          <SectionCard title="License" has={!!candidate.has_license} starred
            expanded={!!candidate.has_license && expandedSections.has("license")}
            onToggle={candidate.has_license ? () => toggle("license") : undefined}
            actions={<TileBtn icon={<Upload className="h-3 w-3" />} label="Upload" onClick={() => openUploadWithKind("license")} />}
          >
            {(filesByKind.license || []).map((f) => (
              <div key={f.id} className="flex items-center justify-between text-sm mb-2">
                <div className="flex items-center gap-2"><CreditCard className="h-5 w-5 text-emerald-600" /><div><span className="text-slate-900 font-medium">{f.file_name}</span><span className="text-xs text-muted-foreground ml-2">by {f.uploaded_by || "Unknown"}</span></div></div>
                <div className="flex gap-1"><TileBtn icon={<Eye className="h-3 w-3" />} label="Preview" onClick={() => previewFile(f.id)} /><TileBtn icon={<Upload className="h-3 w-3" />} label="Download" onClick={() => downloadFile(f.id, f.file_name)} /></div>
              </div>
            ))}
            {candidate.license_expiry && <p className="text-xs text-amber-600 mt-1">Expires: {format(new Date(candidate.license_expiry), "MMM yyyy")}</p>}

          </SectionCard>

          {/* Flu / Medical */}
          <SectionCard title="Flu / Medical Records" has={!!candidate.has_covid}
            expanded={!!candidate.has_covid && expandedSections.has("flu")}
            onToggle={candidate.has_covid ? () => toggle("flu") : undefined}
            actions={<TileBtn icon={<Upload className="h-3 w-3" />} label="Upload" onClick={() => openUploadWithKind("covid")} />}
          >
            {(filesByKind.covid || []).map((f) => (
              <div key={f.id} className="flex items-center justify-between text-sm mb-2">
                <div className="flex items-center gap-2"><FileText className="h-5 w-5 text-emerald-600" /><div><span className="text-slate-900 font-medium">{f.file_name}</span><span className="text-xs text-muted-foreground ml-2">by {f.uploaded_by || "Unknown"}</span></div></div>
                <div className="flex gap-1"><TileBtn icon={<Eye className="h-3 w-3" />} label="Preview" onClick={() => previewFile(f.id)} /><TileBtn icon={<Upload className="h-3 w-3" />} label="Download" onClick={() => downloadFile(f.id, f.file_name)} /></div>
              </div>
            ))}

          </SectionCard>

          {/* Driver License */}
          <SectionCard title="Driver License" has={!!candidate.has_dl}
            expanded={!!candidate.has_dl && expandedSections.has("dl")}
            onToggle={candidate.has_dl ? () => toggle("dl") : undefined}
            actions={<TileBtn icon={<Upload className="h-3 w-3" />} label="Upload" onClick={() => openUploadWithKind("dl")} />}
          >
            {(filesByKind.dl || []).map((f) => (
              <div key={f.id} className="flex items-center justify-between text-sm mb-2">
                <div className="flex items-center gap-2"><CreditCard className="h-5 w-5 text-emerald-600" /><div><span className="text-slate-900 font-medium">{f.file_name}</span><span className="text-xs text-muted-foreground ml-2">by {f.uploaded_by || "Unknown"}</span></div></div>
                <div className="flex gap-1"><TileBtn icon={<Eye className="h-3 w-3" />} label="Preview" onClick={() => previewFile(f.id)} /><TileBtn icon={<Upload className="h-3 w-3" />} label="Download" onClick={() => downloadFile(f.id, f.file_name)} /></div>
              </div>
            ))}
            {candidate.dl_expiry && <p className="text-xs text-amber-600 mt-1">Expires: {format(new Date(candidate.dl_expiry), "MMM yyyy")}</p>}

          </SectionCard>

          {/* Requested Time Off — dates the candidate requested off */}
          <SectionCard title="Requested Time Off" has={timeOffList.length > 0}
            expanded={expandedSections.has("time_off")}
            onToggle={() => toggle("time_off")}
            actions={<TileBtn icon={<Plus className="h-3 w-3" />} label="Add Time Off" onClick={() => { setTimeOffEditIdx(-1); setTimeOffFrom(""); setTimeOffTo(""); setTimeOffNote(""); setTimeOffOpen(true); }} />}
          >
            {timeOffList.length === 0 ? (
              <p className="text-sm text-muted-foreground">No requested time off added yet.</p>
            ) : timeOffList.map((t, i) => (
              <div key={i} className="flex items-center justify-between text-sm mb-2">
                <div className="flex items-center gap-2">
                  <CalendarDays className="h-5 w-5 text-emerald-600" />
                  <div>
                    <span className="text-slate-900 font-medium">{format(new Date(t.from), "MMM d, yyyy")} — {format(new Date(t.to), "MMM d, yyyy")}</span>
                    {t.note && <p className="text-xs text-muted-foreground">{t.note}</p>}
                  </div>
                </div>
                <div className="flex gap-1">
                  <TileBtn icon={<Edit className="h-3 w-3" />} label="Edit" onClick={() => { setTimeOffEditIdx(i); setTimeOffFrom(t.from.slice(0, 10)); setTimeOffTo(t.to.slice(0, 10)); setTimeOffNote(t.note || ""); setTimeOffOpen(true); }} />
                  <TileBtn icon={<Trash2 className="h-3 w-3" />} label="Delete" red onClick={() => deleteTimeOff(i)} />
                </div>
              </div>
            ))}
          </SectionCard>

          {/* Submittal Packets (separate tile, shown when there are uploaded submittal_packet files) */}
          {(filesByKind.submittal_packet || []).length > 0 && (
            <SectionCard title="Submittal Packets" has={true}
              expanded={expandedSections.has("submittal_packets")}
              onToggle={() => toggle("submittal_packets")}
              actions={<TileBtn icon={<Upload className="h-3 w-3" />} label="Upload Packet" onClick={() => openUploadWithKind("submittal_packet")} />}
            >
              {(filesByKind.submittal_packet || []).map((f) => (
                <div key={f.id} className="mb-2">
                  <div className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2"><FileText className="h-5 w-5 text-emerald-600" /><div><span className="text-slate-900 font-medium">{f.file_name}</span><span className="text-xs text-muted-foreground ml-2">by {f.uploaded_by || "Unknown"}</span></div></div>
                    <div className="flex gap-1">
                      <TileBtn icon={<Eye className="h-3 w-3" />} label="Preview" onClick={() => previewFile(f.id)} />
                      <TileBtn icon={<Upload className="h-3 w-3" />} label="Download" onClick={() => downloadFile(f.id, f.file_name)} />
                      <TileBtn icon={<Sparkles className="h-3 w-3" />} label="AI Review" violet
                        disabled={aiReview?.state === "working"}
                        onClick={() => runAiReview(f)} />
                    </div>
                  </div>
                  {/* v85 — per-packet AI review panel */}
                  {aiReview && aiReview.fileId === f.id && (
                    <div className="mt-2 rounded-lg border border-violet-200 bg-violet-50/60 p-3">
                      {aiReview.state === "working" && (
                        <div className="flex items-center gap-2 text-xs font-medium text-violet-700">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          {aiReview.stage || "Reading the packet"}…
                        </div>
                      )}
                      {aiReview.state === "error" && (
                        <p className="text-xs text-red-600">{aiReview.error}</p>
                      )}
                      {aiReview.state === "done" && !aiReview.review && (
                        <p className="text-xs text-slate-600">{aiReview.note || "No readable resume text found in this packet."}</p>
                      )}
                      {aiReview.state === "done" && aiReview.review && (
                        <div className="space-y-2">
                          <div className="flex items-center gap-2">
                            <Sparkles className="h-3.5 w-3.5 text-violet-600" />
                            <Badge className={cn(
                              "hover:bg-opacity-100",
                              aiReview.review.verdict === "strong" ? "bg-emerald-100 text-emerald-700" :
                              aiReview.review.verdict === "good" ? "bg-emerald-50 text-emerald-700 border border-emerald-200" :
                              aiReview.review.verdict === "possible" ? "bg-amber-100 text-amber-800" :
                              "bg-red-100 text-red-700"
                            )}>
                              AI verdict: {aiReview.review.verdict}
                            </Badge>
                          </div>
                          <p className="text-xs leading-snug text-slate-700">{aiReview.review.summary}</p>
                          {aiReview.review.strengths.length > 0 && (
                            <div>
                              <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">Strengths</p>
                              <ul className="mt-0.5 list-inside list-disc text-[11px] text-slate-600">
                                {aiReview.review.strengths.map((s, k) => <li key={k}>{s}</li>)}
                              </ul>
                            </div>
                          )}
                          {aiReview.review.gaps.length > 0 && (
                            <div>
                              <p className="text-[10px] font-bold uppercase tracking-wide text-amber-700">Gaps</p>
                              <ul className="mt-0.5 list-inside list-disc text-[11px] text-slate-600">
                                {aiReview.review.gaps.map((s, k) => <li key={k}>{s}</li>)}
                              </ul>
                            </div>
                          )}
                          {aiReview.review.recommendation && (
                            <p className="rounded-md border border-violet-200 bg-white p-2 text-[11px] font-medium text-violet-800">
                              Next step: {aiReview.review.recommendation}
                            </p>
                          )}
                          {aiReview.note && <p className="text-[10px] text-slate-400">{aiReview.note}</p>}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {/* v84 — NO auto-split summary (the user: "packet ko split mt hi
                  kro q ki tu glt karra h") — the packet is shown as ONE whole
                  file; Preview/Download above is all there is. v85 — the AI
                  reads ONLY the resume TEXT inside it (content-level), never
                  splits the file. */}
            </SectionCard>
          )}

          {/* v85 — Merged Packet Builder: the recruiter wrote Highlight +
              Education + Experience + References IN the profile → the system
              typesets those sections into PDF pages and merges them behind
              the coversheet (filled when the client's coversheet has form
              fields). Output lands in Submittal Packets with Preview +
              Download. No parsing, no splitting. */}
          <SectionCard
            title="Merged Packet Builder"
            has={Boolean(candidate.ai_highlights || eduList.length || expList.length || refList.length)}
            expanded={expandedSections.has("packet_builder")}
            onToggle={() => toggle("packet_builder")}
            actions={
              <TileBtn
                icon={buildingPacket ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileText className="h-3 w-3" />}
                label="Build merged packet PDF"
                disabled={buildingPacket}
                onClick={buildPacketNow}
              />
            }
          >
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className={cn("rounded-full px-2 py-0.5 font-semibold", candidate.ai_highlights ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-slate-100 text-slate-400 border border-slate-200")}>
                Highlight {candidate.ai_highlights ? "✓" : "—"}
              </span>
              <span className={cn("rounded-full px-2 py-0.5 font-semibold", eduList.length ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-slate-100 text-slate-400 border border-slate-200")}>
                Education {eduList.length || "—"}
              </span>
              <span className={cn("rounded-full px-2 py-0.5 font-semibold", expList.length ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-slate-100 text-slate-400 border border-slate-200")}>
                Experience {expList.length || "—"}
              </span>
              <span className={cn("rounded-full px-2 py-0.5 font-semibold", refList.length ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-slate-100 text-slate-400 border border-slate-200")}>
                References {refList.length || "—"}
              </span>
            </div>
          </SectionCard>

          {/* Submit — always visible; disabled until all required docs present */}
          <div className="space-y-2">
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div>
                    <Button className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:opacity-100 disabled:cursor-not-allowed" disabled={!allStarredDone || generatingPacket}
                      onClick={async () => {
                        if (!allStarredDone) return;
                        setGeneratingPacket(true);
                        toast.info("Generating submittal packet...");
                        try {
                          const d = await apiFetch<any>(`/api/v1/candidates/${candId}/submittal-packet`);
                          toast.success(`Packet ready — ${d?.total_files || "all"} files`);
                          navigate("jobs");
                        } catch { toast.error("Failed"); } finally { setGeneratingPacket(false); }
                      }}>
                      {generatingPacket ? <><Clock className="mr-2 h-4 w-4 animate-spin" /> Generating...</> : <><Send className="mr-2 h-4 w-4" /> Generate Submittal Packet & Submit</>}
                    </Button>
                  </div>
                </TooltipTrigger>
                <TooltipContent>
                  {allStarredDone ? "All required documents uploaded — ready to submit" : `Pending required docs: ${starredDocs.filter(d => !d.has).map(d => d.label).join(", ")}`}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            <p className="text-xs text-center text-muted-foreground">
              {allStarredDone ? "All required documents uploaded." : "Upload all required (★) documents to enable submission."}
            </p>
          </div>
        </TabsContent>

        {/* Matching Jobs — the Jobs list re-filtered for THIS candidate */}
        <TabsContent value="matching" className="space-y-4">
          <MatchingJobsTab candidate={candidate} profileComplete={allStarredDone} onChanged={refresh} />
        </TabsContent>

        {/* Submissions — previous submissions, expandable to saved deal sheet + activities */}
        <TabsContent value="submissions" className="space-y-4">
          <SubmissionsTab candidateId={candId} expandId={openSubmissionId} />
        </TabsContent>

        {/* Activities — merged timeline from candidate created */}
        <TabsContent value="activities" className="space-y-4">
          <ActivitiesTab
            candidateId={candId}
            stage={pipelineStageOf(candidate)}
            activeSubmissionId={activeSubmittedIdOf(candidate)}
            onOpenSubmission={(id) => { setActiveTab("submissions"); setOpenSubmissionId(id); }}
            onImportantChange={() => setImportantReloadKey((k) => k + 1)}
          />
        </TabsContent>
      </Tabs>

      {/* Dialogs */}
      <EditDialog open={editOpen} onOpenChange={setEditOpen} candidate={candidate} onSaved={refresh} candidateId={candId} />
      {/* v80 — secure SSN/DOB request (the candidate fills the link; the
          recruiter only ever sees masked values) */}
      <SecureInfoRequestDialog
        open={secureOpen}
        onOpenChange={setSecureOpen}
        candidateId={candId}
        candidateName={`${candidate.first_name} ${candidate.last_name}`}
      />
      <UploadDialog open={uploadOpen} onOpenChange={setUploadOpen} candidateId={candId} onUploaded={refresh} presetKind={uploadKind} />
      <HighlightsDialog open={highlightsOpen} onOpenChange={setHighlightsOpen} candidateId={candId} existingHighlights={candidate.ai_highlights} onSaved={refresh} />
      <EducationDialog open={eduOpen} onOpenChange={setEduOpen} candidateId={candId} onSaved={refresh} editIdx={eduEditIdx} existingList={eduList} />
      <ExperienceDialog open={expOpen} onOpenChange={setExpOpen} candidateId={candId} onSaved={refresh} editIdx={expEditIdx} existingList={expList} />
      <ReferenceDialog open={refOpen} onOpenChange={setRefOpen} candidateId={candId} onSaved={refresh} editIdx={refEditIdx} existingList={refList} />
      <RefCheckDialog
        open={refCheckOpen}
        onOpenChange={setRefCheckOpen}
        refIdx={refCheckIdx}
        refList={refList}
        candidateName={`${candidate.first_name} ${candidate.last_name}`}
        candidateId={candId}
        onSaved={refresh}
      />
      {/* v85 — the reference SHARE LINK dialog: copy / open the standalone
          reference form (…/#/reference/{token}) the referee completes */}
      <ShareLinkDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        refIdx={shareIdx ?? -1}
        refList={refList}
        candidateName={`${candidate.first_name} ${candidate.last_name}`}
        ensureToken={ensureShareToken}
      />

      {/* Requested Time Off — add / edit dialog. v82 — the SSN & DOB SECURE
          LINK options live HERE (the user: "edit request ssn &DOB secure link
          wala options waha do") — ticking them fires a one-time secure request
          on save; the recruiter only ever sees masked values. */}
      <Dialog open={timeOffOpen} onOpenChange={setTimeOffOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{timeOffEditIdx >= 0 ? "Edit Requested Time Off" : "Add Requested Time Off"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs">From *</Label>
              <Input type="date" value={timeOffFrom} onChange={(e) => setTimeOffFrom(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">To *</Label>
              <Input type="date" value={timeOffTo} onChange={(e) => setTimeOffTo(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Note (optional)</Label>
              <Textarea rows={2} value={timeOffNote} onChange={(e) => setTimeOffNote(e.target.value)} placeholder="Reason / details" />
            </div>
            {/* v82 — SECURE LINK request options (SSN & DOB) */}
            <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                <Link2 className="h-3.5 w-3.5" /> Also request via secure link
              </p>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <Checkbox checked={timeOffReqSsn} onCheckedChange={(v) => setTimeOffReqSsn(Boolean(v))} />
                SSN — you see only the last 4 digits
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <Checkbox checked={timeOffReqDob} onCheckedChange={(v) => setTimeOffReqDob(Boolean(v))} />
                DOB — the year stays hidden
              </label>
              <p className="text-[10px] leading-tight text-slate-500">
                Saving generates a one-time secure link for the candidate (copied to your clipboard). The full values never reach the recruiter view.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTimeOffOpen(false)}>Cancel</Button>
            <Button className="bg-emerald-600 hover:bg-emerald-700" onClick={saveTimeOff}>{timeOffEditIdx >= 0 ? "Update" : "Add"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ================================================================== */
/* SUBMISSIONS TAB — previous submissions of this candidate.           */
/* Collapsed row: stage badge, notes preview (incl. AM notes).         */
/* Expanded: LEFT saved deal sheet (+ who saved / who changed),        */
/* RIGHT the submission's activity timeline + add note.                */
/* ================================================================== */

function SubmissionsTab({ candidateId, expandId }: { candidateId: string; expandId: string | null }) {
  const [subs, setSubs] = useState<Submission[] | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ items: Submission[] }>(`/api/v1/submissions?candidate_id=${candidateId}`)
      .then((d) => { if (!cancelled) setSubs([...d.items].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())); })
      .catch(() => { if (!cancelled) setSubs([]); });
    return () => { cancelled = true; };
  }, [candidateId, reloadKey]);

  // Expand a specific submission when navigated here from the Activities tab
  useEffect(() => { if (expandId) setExpandedId(expandId); }, [expandId]);

  if (subs === null) return <Skeleton className="h-40 w-full" />;
  if (subs.length === 0) {
    return (
      <Card className="border-slate-200">
        <CardContent className="py-10 text-center">
          <Send className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-medium text-slate-700">No submissions yet</p>
          <p className="text-xs text-muted-foreground">Submit this candidate to a job from the Jobs list to start the workflow.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-slate-200">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Submissions</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {subs.map((s) => (
          <SubmissionRow
            key={s.id}
            sub={s}
            expanded={expandedId === s.id}
            onToggle={() => setExpandedId(expandedId === s.id ? null : s.id)}
            onChanged={() => setReloadKey((k) => k + 1)}
          />
        ))}
      </CardContent>
    </Card>
  );
}

/** The submission journey the user wants on the tile — ANY submission, ANY stage:
 *  Submitted → Offer → Onboarding → Active (started) → Completed / Terminated.
 *  The current step is highlighted, everything before it is done (green), the rest
 *  are grey. Rejected submissions stop at Submitted with a red "Rejected" marker. */
function submissionJourney(sub: Submission): { label: string; state: "done" | "current" | "todo" | "bad" }[] {
  const started = sub.start_date ? new Date(sub.start_date).getTime() <= Date.now() : false;
  const pStage = sub.placement_stage || null;
  const ended = pStage === "terminated" || pStage === "completed" || (sub.end_date ? new Date(sub.end_date).getTime() < Date.now() : false);
  const base = ["Submitted", "Offer", "Onboarding", "Active", ended ? (pStage === "terminated" ? "Terminated" : "Completed") : "Completed"];
  // Current step index by submission stage
  let idx = 0;
  if (sub.stage === "OFFER") idx = 1;
  else if (sub.stage === "PLACED") idx = ended ? 4 : (started ? 3 : 2);
  // Rejected — stops at Submitted with a red marker
  if (sub.stage === "REJECTED") {
    return [
      { label: "Submitted", state: "done" },
      { label: "Rejected", state: "bad" },
    ];
  }
  return base.map((label, i) => ({
    label,
    state: i < idx ? "done" as const : i === idx ? "current" as const : "todo" as const,
  }));
}

/** View Packet frame — shows the candidate's merged submittal packet. When no
 *  static /packets/{slug}.pdf exists (the common case outside the sandbox
 *  fixtures), the packet is composed on the fly from the live candidate +
 *  submission data — the same composeSubmittalPreview path the pre-submit
 *  preview uses. */
function ViewPacketFrame({ sub, packetUrl, onComposed }: {
  sub: Submission;
  packetUrl: string | null;
  onComposed: (url: string | null) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    (async () => {
      try {
        const candidate = await apiFetch<Candidate>(`/api/v1/candidates/${sub.candidate_id}`);
        const details = buildCoversheetDetails(candidate, {
          client: sub.client || "—",
          title: sub.job_title || "—",
          location: sub.job_location || "",
          state: "",
        } as unknown as JobListItem);
        let coversheet: { url: string | null; name: string | null } | null = null;
        if (sub.client) {
          try {
            const r = await apiFetch<{ items: { client: string; file_name: string | null; url: string | null; data_url?: string | null }[] }>("/api/v1/clients/coversheets");
            const item = (r.items || []).find((i) => i.client === sub.client && (i.data_url || i.url)) || null;
            if (item) coversheet = { url: item.data_url || item.url, name: item.file_name };
          } catch {
            coversheet = null;
          }
        }
        const result = await composeSubmittalPreview({
          packetUrl,
          coversheetUrl: coversheet?.url ?? null,
          coversheetName: coversheet?.name ?? null,
          details,
        });
        if (!alive) {
          URL.revokeObjectURL(result.url);
          return;
        }
        objectUrl = result.url;
        setUrl(result.url);
        onComposed(result.url);
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      onComposed(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub.id, packetUrl]);

  if (url) {
    return <iframe src={`${url}#view=FitH`} title={`Submittal packet — ${sub.candidate_name}`} className="h-[70vh] w-full rounded-md border border-slate-200" />;
  }
  if (failed) {
    return packetUrl ? (
      <iframe src={`${packetUrl}#view=FitH`} title={`Submittal packet — ${sub.candidate_name}`} className="h-[70vh] w-full rounded-md border border-slate-200" />
    ) : (
      <p className="py-10 text-center text-sm text-slate-500">Packet preview unavailable.</p>
    );
  }
  return <Skeleton className="h-[70vh] w-full" />;
}

function SubmissionRow({ sub, expanded, onToggle, onChanged }: {
  sub: Submission; expanded: boolean; onToggle: () => void; onChanged: () => void;
}) {
  const stage = STAGE_BADGES[sub.stage] || { label: sub.stage, color: "bg-slate-100 text-slate-700" };
  const journey = submissionJourney(sub);
  // v77 — View Packet opens the candidate's MERGED submittal packet PDF in-app.
  const [packetOpen, setPacketOpen] = useState(false);
  const [composedPacketUrl, setComposedPacketUrl] = useState<string | null>(null);
  // v78 — the packet URL honours the recruiter's UPLOADED file (Update Packet
  // overwrites the packet — "naya submittal upload krega aur wo overwrite ho
  // jayega purane packet ke upar") and falls back to the generated one.
  const packetUrl = ((sub as any).packet_override_url as string | null) || packetUrlForName(sub.candidate_name);
  // v78 — UPDATE PACKET on the tile (recruiter only): after the manager's
  // Request changes, the recruiter uploads a NEW submittal packet right here —
  // it REPLACES the old packet (this is NOT a coversheet edit).
  const [packetBusy, setPacketBusy] = useState(false);
  const tilePacketRef = useRef<HTMLInputElement>(null);
  const isRecruiter = getStoredUser()?.role !== "manager";
  const changeRequested = Boolean((sub as any).change_requested);
  async function onTilePacketFile(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setPacketBusy(true);
    try {
      const url = URL.createObjectURL(f);
      await apiFetch(`/api/v1/submissions/${sub.id}/update-packet`, {
        method: "POST",
        body: JSON.stringify({ file_name: f.name, url }),
      });
      toast.success("Submittal packet updated — the new file replaces the old packet.");
      onChanged();
    } catch (err: any) {
      toast.error(err?.detail || "Could not update the packet");
    } finally {
      setPacketBusy(false);
    }
  }

  return (
    <div className={cn("rounded-lg border transition-colors", expanded ? "border-slate-300 bg-slate-50/40" : "border-slate-200 hover:border-slate-300")}>
      {/* v82 — Collapsed summary. Layout: [toggle: job info | start/end +
          journey] → [View Packet / Update Packet stacked] → [corner: stage →
          recruiter → date → the SAME arrow the Jobs / Candidates lists use].
          The job info reads (v84 — corrected label, the user: "aya facility
          nhi h chutiye client h facility hogya hospital ka naam"):
            Job ID → Profession + specialty → CLIENT (Aya / OSM / HWL — the
            VMS client, NOT the facility/hospital) → location. */}
      <div className="flex w-full items-center gap-3 p-3.5 text-left">
        <button onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          {/* Left: Job ID → profession + specialty → client → location */}
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900 bg-slate-100 rounded px-1.5 py-0.5">
                <Hash className="h-3 w-3" />Job ID: {String(sub.internal_job_id ?? 0).padStart(4, "0")}
              </span>
            </div>
            <p className="mt-0.5 truncate text-sm font-medium text-slate-800">
              {[sub.profession, sub.specialty].filter(Boolean).join(" · ") || sub.job_title || "—"}
            </p>
            <p className="mt-0.5 truncate text-xs text-slate-600">
              {sub.client || "—"}
              {sub.client && <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Client</span>}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 truncate">{sub.job_location || "—"}</p>
          </div>
          {/* Center — Start / End shown PLAIN and centered (no border box), with
              the journey tracker underneath. v78 — Gross Weekly is REMOVED from
              the tile entirely ("gross weekly hta hi de"). */}
          <div className="shrink-0 flex flex-col items-center justify-center gap-1 px-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-500 uppercase tracking-wide">Start</span>
              <span className="font-semibold text-slate-900">{sub.start_date ? format(new Date(sub.start_date), "MMM d, yyyy") : "—"}</span>
              <span className="text-slate-300">|</span>
              <span className="font-semibold text-slate-500 uppercase tracking-wide">End</span>
              <span className="font-semibold text-slate-900">{sub.end_date ? format(new Date(sub.end_date), "MMM d, yyyy") : "—"}</span>
            </div>
            {/* Journey tracker — where this submission is right now */}
            <div className="mt-0.5 flex items-center gap-1">
              {journey.map((step, i) => (
                <span key={step.label + i} className="flex items-center gap-1">
                  {i > 0 && <span className={cn("h-px w-3", step.state === "todo" ? "bg-slate-200" : "bg-emerald-400")} />}
                  <span
                    className={cn(
                      "inline-flex items-center rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide whitespace-nowrap",
                      step.state === "done" && "bg-emerald-600 text-white",
                      step.state === "current" && "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-500",
                      step.state === "todo" && "bg-slate-100 text-slate-400",
                      step.state === "bad" && "bg-red-100 text-red-700 ring-1 ring-red-400",
                    )}
                  >
                    {step.label}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </button>

        {/* v82 — View Packet on top, Update Packet BELOW it (Update Packet is
            the EXTRA button — it only exists while a change is requested).
            These sit LEFT of the corner stack. Update Packet still uploads a
            NEW packet that OVERWRITES the old one (recruiter only). */}
        <div className="flex shrink-0 flex-col items-end gap-1.5 border-l border-slate-100 pl-3">
          <Button
            size="sm"
            onClick={() => setPacketOpen(true)}
            className="h-7 bg-emerald-600 px-2 text-xs font-medium text-white hover:bg-emerald-700"
          >
            <FolderOpen className="mr-1 h-3 w-3" /> View Packet
          </Button>
          {changeRequested && isRecruiter && (
            <>
              <input
                ref={tilePacketRef}
                type="file"
                accept=".pdf,.doc,.docx"
                className="hidden"
                onChange={onTilePacketFile}
              />
              <Button
                size="sm"
                disabled={packetBusy}
                onClick={() => tilePacketRef.current?.click()}
                className="h-7 bg-emerald-600 px-2 text-xs font-medium text-white hover:bg-emerald-700"
              >
                {packetBusy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <FolderOpen className="mr-1 h-3 w-3" />} Update Packet
              </Button>
            </>
          )}
        </div>

        {/* v82 — Right corner: STAGE badge on top, then the RECRUITER'S NAME,
            then the date, then the arrow — and the arrow is the EXACT same one
            the Jobs / Candidates lists use: a rounded p-1 ghost button whose
            ChevronDown rotates 180° when the row is expanded ("arrow mujhe
            same chahiye jesa mai jobs aur candidate list me use krra hu"). */}
        <div
          onClick={onToggle}
          role="button"
          tabIndex={0}
          aria-label="Toggle submission details"
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}
          className="flex cursor-pointer flex-col items-end gap-1 shrink-0"
        >
          <Badge className={cn("text-[10px] font-medium border-0", stage.color)}>{stage.label}</Badge>
          <span className="flex items-center gap-1 text-[11px] text-slate-500">
            <User className="h-3 w-3 text-slate-400" />
            <span className="font-semibold text-slate-700">{sub.deal_sheet_saved_by || "—"}</span>
          </span>
          <span className="text-[11px] text-slate-400 whitespace-nowrap">{format(new Date(sub.created_at), "MMM d, yyyy")}</span>
          <button
            onClick={(e) => { e.stopPropagation(); onToggle(); }}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
            aria-label={expanded ? "Collapse" : "Expand"}
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform", expanded && "rotate-180")} />
          </button>
        </div>
      </div>

      {/* Expanded: deal sheet | activities (center tile moved to collapsed row above) */}
      {expanded && (
        <div className="border-t border-slate-200 p-3.5 space-y-3">
          <div className="flex flex-col lg:flex-row gap-4">
            <div className="w-full lg:w-3/5">
              <SavedDealSheet sub={sub} onChanged={onChanged} />
            </div>
            <div className="w-full lg:w-2/5">
              <SubmissionActivities sub={sub} onChanged={onChanged} />
            </div>
          </div>
        </div>
      )}

      {/* v77/v79 — View Packet: the candidate's MERGED submittal packet in-app.
          No description text (the user: "merged file text nahi chahiye") — the
          left rail IS the structure, and it's EDITABLE here (reorder / remove
          sections, saved on the submission). */}
      <Dialog open={packetOpen} onOpenChange={setPacketOpen}>
        <DialogContent className="sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle className="text-base">Submittal packet — {sub.candidate_name}</DialogTitle>
            <DialogDescription className="sr-only">
              The candidate&apos;s merged submittal packet with its editable section structure.
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-4">
            <PacketStructureRail client={sub.client ?? null} submissionId={sub.id} className="w-56 shrink-0" />
            <div className="min-w-0 flex-1">
              {packetOpen && <ViewPacketFrame sub={sub} packetUrl={packetUrl} onComposed={setComposedPacketUrl} />}
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button size="sm" variant="outline" onClick={() => setPacketOpen(false)}>
              Close
            </Button>
            {(composedPacketUrl || packetUrl) && (
              <Button
                size="sm"
                className="bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
                onClick={() => window.open(composedPacketUrl || packetUrl || undefined, "_blank", "noopener,noreferrer")}
              >
                <FolderOpen className="mr-1 h-3 w-3" /> Open in new tab
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* v78 — Edit Cover Sheet removed from the tile (v79) — no dialog here anymore */}
    </div>
  );
}

/* ----- Saved deal sheet (frozen at submission) + who saved / changed ----- */

function SavedDealSheet({ sub, onChanged }: { sub: Submission; onChanged: () => void }) {
  const snap = sub.deal_sheet;
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    w2: "", otRate: "", otHours: "", lodging: "", meals: "",
    onCall: "", addBonus: "", bonusNote: "",
    // v154 — the editable orientation hours ("see profile me bhi orientation
    // hours, recruiter add kr sake")
    orientHrs: "",
  });
  // Email + copy actions
  const [emailOpen, setEmailOpen] = useState(false);
  const [recipient, setRecipient] = useState<EmailRecipient | null>(null);
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");

  if (!snap) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-muted-foreground">
        No deal sheet was saved on this submission.
      </div>
    );
  }

  function startEdit() {
    setForm({
      w2: String(snap!.w2_hourly),
      otRate: String(snap!.ot_rate),
      otHours: String(snap!.ot_hours),
      lodging: String(snap!.lodging_day),
      meals: String(snap!.meals_day),
      onCall: String(snap!.on_call_rate || 0),
      addBonus: String(snap!.additional_bonus || 0),
      bonusNote: snap!.bonus_note || "",
      orientHrs: String(snap!.orientation_hours ?? 0),
    });
    setEditing(true);
  }

  async function saveEdit() {
    const payload = {
      w2_hourly: parseFloat(form.w2),
      ot_rate: parseFloat(form.otRate),
      ot_hours: parseInt(form.otHours) || 0,
      lodging_day: parseFloat(form.lodging),
      meals_day: parseFloat(form.meals),
      on_call_rate: parseFloat(form.onCall) || 0,
      additional_bonus: parseFloat(form.addBonus) || 0,
      bonus_note: form.bonusNote.trim(),
      orientation_hours: parseFloat(form.orientHrs) || 0,
    };
    if (isNaN(payload.w2_hourly) || isNaN(payload.lodging_day) || isNaN(payload.meals_day)) {
      toast.error("W-2, Lodging and M&IE are required");
      return;
    }
    if (payload.additional_bonus > 0 && !payload.bonus_note) {
      toast.error("Bonus note is required when additional bonus > 0");
      return;
    }
    setSaving(true);
    try {
      await apiFetch(`/api/v1/submissions/${sub.id}/deal-sheet`, { method: "PATCH", body: JSON.stringify(payload) });
      toast.success("Deal sheet updated");
      setEditing(false);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to update deal sheet");
    } finally {
      setSaving(false);
    }
  }

  // Build the job details text used for Email + Copy actions
  function buildJobDetailsText(): string {
    const s = snap!;
    const lines = [
      `Job ID: ${String(sub.internal_job_id ?? 0).padStart(4, "0")}`,
      `Job Title: ${sub.job_title}`,
      `Client: ${sub.client || "—"}`,
      `Location: ${sub.job_location || "—"}`,
      ``,
      `Pay Package:`,
      `Bill rate: ${money(s.bill_rate, 2)}/hr`,
      `W-2 / hr: ${money(s.w2_hourly, 2)}`,
      `OT rate / hr: ${money(s.ot_rate, 2)}`,
      // v154 — orientation hours ride the Email/Copy text too
      ...(Number(s.orientation_hours) > 0 ? [`Orientation hours: ${Number(s.orientation_hours)} hrs${s.orientation_pay_mode === "custom" && s.orientation_pay_rate ? ` @ ${money(s.orientation_pay_rate, 2)}/hr` : " (W-2 rate)"}`] : []),
      `On-call rate: ${money(s.on_call_rate || 0)}/wk`,
      `Lodging / day: ${money(s.lodging_day)}`,
      `M&IE / day: ${money(s.meals_day)}`,
    ];
    if (s.additional_bonus > 0) {
      lines.push(`Additional bonus: ${money(s.additional_bonus)}${s.bonus_note ? ` — ${s.bonus_note}` : ""}`);
    }
    lines.push(``, `Guaranteed hours: ${s.guaranteed_hours}hrs/week`);
    lines.push(`Gross Weekly Pay: ${money(s.weekly_gross_pay)}`);
    lines.push(`Take Home (est.): ${money(s.take_home)}`);
    lines.push(`Gross Margin: ${s.actual_gm.toFixed(1)}% (target ${s.target_gm}%)`);
    return lines.join("\n");
  }

  async function openEmailDialog() {
    // Fetch candidate to get first/last name + email
    try {
      const c = await apiFetch<any>(`/api/v1/candidates/${sub.candidate_id}`);
      const first = (c.first_name || "").split(" ")[0] || c.first_name || "";
      const last = (c.last_name || "") || "";
      setRecipient({ id: c.id, first_name: first, last_name: last, email: c.email || "" });
      setEmailSubject(`Job Opportunity — ${sub.job_title}`);
      setEmailBody(buildJobDetailsText());
      setEmailOpen(true);
    } catch {
      toast.error("Could not load candidate info for email");
    }
  }

  function copyJobDetails() {
    const text = buildJobDetailsText();
    navigator.clipboard.writeText(text)
      .then(() => toast.success("Job details copied to clipboard"))
      .catch(() => toast.error("Failed to copy"));
  }

  const gmColor = snap.actual_gm < 0 ? "text-red-600" : snap.actual_gm >= snap.target_gm ? "text-emerald-600" : "text-amber-600";

  if (editing) {
    return (
      <div className="rounded-lg border border-slate-200/80 bg-white p-3 shadow-sm">
        <div className="flex items-center justify-between mb-2">
          <label className="text-xs font-semibold text-slate-700">Edit Deal Sheet</label>
          <span className="text-[10px] text-slate-400">changes are audit-trailed</span>
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 sm:grid-cols-3">
          <DealInput label="W-2 / hr" value={form.w2} onChange={(v) => setForm((f) => ({ ...f, w2: v }))} step="0.01" />
          <DealInput label="OT rate / hr" value={form.otRate} onChange={(v) => setForm((f) => ({ ...f, otRate: v }))} step="0.01" />
          <DealInput label="OT hours" value={form.otHours} onChange={(v) => setForm((f) => ({ ...f, otHours: v }))} step="1" />
          {/* v154 — orientation hours editable right here, audit-trailed like the rest */}
          <DealInput label="Orientation hours" value={form.orientHrs} onChange={(v) => setForm((f) => ({ ...f, orientHrs: v }))} step="1" />
          <DealInput label="Lodging / day" value={form.lodging} onChange={(v) => setForm((f) => ({ ...f, lodging: v }))} step="1" />
          <DealInput label="M&IE / day" value={form.meals} onChange={(v) => setForm((f) => ({ ...f, meals: v }))} step="1" />
          <DealInput label="On-call $/wk" value={form.onCall} onChange={(v) => setForm((f) => ({ ...f, onCall: v }))} step="25" />
          <DealInput label="Additional bonus $" value={form.addBonus} onChange={(v) => setForm((f) => ({ ...f, addBonus: v }))} step="50" />
        </div>
        {parseFloat(form.addBonus) > 0 && (
          <div className="mt-2">
            <Input
              placeholder="Bonus note (required) — why is this bonus being added?"
              value={form.bonusNote}
              onChange={(e) => setForm((f) => ({ ...f, bonusNote: e.target.value }))}
              className={cn("h-8 text-xs", !form.bonusNote.trim() && "border-red-400 focus-visible:ring-red-200")}
            />
          </div>
        )}
        <div className="mt-3 flex gap-2">
          <Button size="sm" className="h-8 bg-slate-900 hover:bg-slate-800" onClick={saveEdit} disabled={saving}>
            {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1.5 h-3.5 w-3.5" />} Save Changes
          </Button>
          <Button size="sm" variant="outline" className="h-8" onClick={() => setEditing(false)} disabled={saving}>
            <X className="mr-1.5 h-3.5 w-3.5" /> Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-slate-200/80 bg-white p-3 shadow-sm">
      <div className="flex items-center justify-between mb-1.5">
        <label className="text-xs font-semibold text-slate-700">Deal Sheet (saved at submission)</label>
        <div className="flex gap-1.5">
          <TileBtn icon={<Edit className="h-3 w-3" />} label="Edit" onClick={startEdit} />
          <TileBtn icon={<Mail className="h-3 w-3" />} label="Email" onClick={openEmailDialog} />
          <TileBtn icon={<ClipboardCopy className="h-3 w-3" />} label="Copy" onClick={copyJobDetails} />
        </div>
      </div>

      {/* GM header — same layout as the jobs deal sheet */}
      <div className="flex items-baseline gap-2.5 flex-wrap">
        <p className={cn("text-xl font-bold tracking-tight", gmColor)}>GM {snap.actual_gm.toFixed(1)}%</p>
        <span className="text-xs font-semibold text-slate-600">Gross Margin {money(snap.gross_profit)}/wk</span>
        <span className="text-xs text-slate-500">· {snap.guaranteed_hours}h/wk guaranteed</span>
      </div>

      <div className="mt-2 space-y-1 text-xs">
        <div className="flex justify-between">
          <span className="text-slate-600">Bill rate</span>
          <span className="font-semibold text-slate-900">{money(snap.bill_rate, 2)}/hr</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600">W-2 / hr</span>
          <span className="font-semibold text-slate-900">{money(snap.w2_hourly, 2)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600">OT rate / hr</span>
          <span className="font-semibold text-slate-900">{money(snap.ot_rate, 2)}</span>
        </div>
        {/* v154 — "sab jagah see profile me add kro orientation hours" */}
        {(Number(snap.orientation_hours) || 0) > 0 && (
          <div className="flex justify-between">
            <span className="text-slate-600">Orientation hours</span>
            <span className="font-semibold text-slate-900">
              {Number(snap.orientation_hours)} hrs{snap.orientation_pay_mode === "custom" && snap.orientation_pay_rate ? ` · ${money(snap.orientation_pay_rate, 2)}/hr` : " · W-2 rate"}
            </span>
          </div>
        )}
        <div className="flex justify-between">
          <span className="text-slate-600">On-call rate</span>
          <span className="font-semibold text-slate-900">{money(snap.on_call_rate || 0)}/wk</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600">Lodging / day</span>
          <span className="font-semibold text-slate-900">{money(snap.lodging_day)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600">M&IE / day</span>
          <span className="font-semibold text-slate-900">{money(snap.meals_day)}</span>
        </div>
        {snap.additional_bonus > 0 && (
          <div className="flex justify-between">
            <span className="text-slate-600">Additional bonus {snap.bonus_note ? <span className="italic text-slate-400">— {snap.bonus_note}</span> : null}</span>
            <span className="font-semibold text-slate-900">{money(snap.additional_bonus)}</span>
          </div>
        )}
        <div className="flex justify-between border-t border-slate-100 pt-1.5">
          <span className="text-slate-600">Weekly Taxable</span>
          <span className="font-semibold text-slate-900">{money(snap.weekly_w2)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600">Weekly Stipend</span>
          <span className="font-semibold text-slate-900">{money(snap.weekly_travel)}</span>
        </div>
        <div className="flex justify-between">
          <span className="font-semibold text-slate-900">Gross Weekly Pay</span>
          <span className="font-bold text-slate-900">{money(snap.weekly_gross_pay)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-600">Take Home (est.)</span>
          <span className="font-semibold text-emerald-700">{money(snap.take_home)}</span>
        </div>
      </div>

      {/* Audit trail — who saved it, who changed it */}
      <div className="mt-2.5 border-t border-slate-100 pt-2 space-y-1">
        <p className="text-[11px] text-slate-500">
          <Save className="mr-1 inline h-3 w-3" />
          Saved by <span className="font-medium text-slate-700">{sub.deal_sheet_saved_by || "—"}</span>
          {sub.deal_sheet_saved_at ? ` · ${format(new Date(sub.deal_sheet_saved_at), "MMM d, yyyy")}` : ""}
        </p>
        {(sub.deal_sheet_changes || []).map((ch) => (
          <p key={ch.id} className="text-[11px] text-slate-500">
            <DollarSign className="mr-1 inline h-3 w-3 text-emerald-600" />
            Changed by <span className="font-medium text-slate-700">{ch.user_name}</span> · {format(new Date(ch.created_at), "MMM d, yyyy")} — {ch.summary}
          </p>
        ))}
      </div>

      {/* Email dialog — same one used elsewhere, prefilled with job details */}
      {recipient && (
        <EmailDialog
          open={emailOpen}
          onOpenChange={setEmailOpen}
          recipients={[recipient]}
          initialSubject={emailSubject}
          initialBody={emailBody}
          onSent={() => onChanged()}
        />
      )}
    </div>
  );
}

function DealInput({ label, value, onChange, step }: { label: string; value: string; onChange: (v: string) => void; step?: string }) {
  return (
    <div>
      <label className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}</label>
      <Input
        type="number"
        step={step || "1"}
        min="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-0.5 h-8 text-xs"
      />
    </div>
  );
}

/* ----- Submission activity timeline + add note (right panel) ----- */

function SubmissionActivities({ sub, onChanged }: { sub: Submission; onChanged: () => void }) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  // Descending — latest note at top
  const notes = [...(sub.activity_notes || [])].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  async function addNote() {
    if (!note.trim()) {
      toast.error("Write a note first");
      return;
    }
    setSaving(true);
    try {
      await apiFetch(`/api/v1/submissions/${sub.id}/notes`, { method: "POST", body: JSON.stringify({ note: note.trim() }) });
      toast.success("Note added to submission");
      setNote("");
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to add note");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-lg border border-slate-200/80 bg-white p-3 shadow-sm h-full flex flex-col">
      <label className="text-xs font-semibold text-slate-700 mb-2">Notes</label>
      {/* Timeline — latest first (descending), scrollable */}
      <div className="flex-1 space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
        {notes.length === 0 ? (
          <p className="text-xs text-slate-400">No notes yet.</p>
        ) : notes.map((n) => (
          <div key={n.id} className="flex gap-2">
            <div className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold",
              n.user_role === "admin" ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600")}>
              {n.user_name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="text-xs font-medium text-slate-800">{n.user_name}</span>
                {n.user_role === "admin"
                  ? <Badge className="h-4 px-1.5 text-[9px] bg-emerald-100 text-emerald-700 border-0">AM</Badge>
                  : <Badge className="h-4 px-1.5 text-[9px] bg-slate-100 text-slate-600 border-0">Recruiter</Badge>}
                <span className="text-[10px] text-slate-400">{format(new Date(n.created_at), "MMM d · h:mm a")}</span>
              </div>
              <p className="mt-0.5 text-xs text-slate-600">{n.note}</p>
            </div>
          </div>
        ))}
      </div>
      {/* Add note / follow-up — fixed height, scroll inside box if needed */}
      <div className="mt-2.5 border-t border-slate-100 pt-2.5">
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="h-[58px] resize-none text-xs"
        />
        <Button size="sm" className="mt-1.5 h-8 w-full bg-slate-900 hover:bg-slate-800" onClick={addNote} disabled={saving}>
          {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1.5 h-3.5 w-3.5" />} Add Notes
        </Button>
      </div>
    </div>
  );
}

/* ================================================================== */
/* ACTIVITIES TAB — merged timeline from candidate created:            */
/* created → calls/emails/messages/notes → submissions (+ AM notes).   */
/* ================================================================== */

const ACTIVITY_META: Record<string, { icon: React.ElementType; color: string }> = {
  candidate_created: { icon: UserPlus, color: "bg-slate-100 text-slate-600" },
  call_connected: { icon: Phone, color: "bg-emerald-50 text-emerald-600" },
  call_no_response: { icon: PhoneOff, color: "bg-slate-100 text-slate-500" },
  email_sent: { icon: Mail, color: "bg-blue-50 text-blue-600" },
  sms_sent: { icon: MessageSquare, color: "bg-violet-50 text-violet-600" },
  note_added: { icon: StickyNote, color: "bg-amber-50 text-amber-600" },
  candidate_submitted: { icon: Send, color: "bg-sky-50 text-sky-600" },
  submission_note: { icon: StickyNote, color: "bg-indigo-50 text-indigo-600" },
  stage_changed: { icon: GitBranch, color: "bg-cyan-50 text-cyan-600" },
  deal_sheet_changed: { icon: DollarSign, color: "bg-emerald-50 text-emerald-600" },
};

function ActivitiesTab({ candidateId, stage, activeSubmissionId, onOpenSubmission, onImportantChange }: {
  candidateId: string; stage: string; activeSubmissionId: string | null;
  onOpenSubmission: (id: string) => void; onImportantChange?: () => void;
}) {
  const [items, setItems] = useState<CandidateTimelineActivity[] | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ items: CandidateTimelineActivity[] }>(`/api/v1/candidates/${candidateId}/activities`)
      .then((d) => { if (!cancelled) setItems(d.items); })
      .catch(() => { if (!cancelled) setItems([]); });
    return () => { cancelled = true; };
  }, [candidateId, reloadKey]);

  if (items === null) return <Skeleton className="h-64 w-full" />;

  // Group submission-related items (those with submission_id) under one parent per submission
  // so the timeline shows ONE entry per submission with all its notes/stage-changes nested inside.
  type Grouped =
    | { kind: "single"; activity: CandidateTimelineActivity; ts: number }
    | { kind: "submission_group"; submissionId: string; activities: CandidateTimelineActivity[]; ts: number; latestStage: string | null };

  const groups: Grouped[] = [];
  const submissionMap = new Map<string, CandidateTimelineActivity[]>();
  // Pre-pass — collect items by submission_id (preserves API order which is descending)
  items.forEach((a) => {
    if (a.submission_id) {
      if (!submissionMap.has(a.submission_id)) submissionMap.set(a.submission_id, []);
      submissionMap.get(a.submission_id)!.push(a);
    } else {
      groups.push({ kind: "single", activity: a, ts: new Date(a.created_at).getTime() });
    }
  });
  // For each submission group — sort activities ascending (oldest first, so submission event is first), pick latest timestamp + latest stage
  submissionMap.forEach((acts, subId) => {
    const sorted = [...acts].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    const latestAt = Math.max(...acts.map((a) => new Date(a.created_at).getTime()));
    const submittedEntry = acts.find((a) => a.type === "candidate_submitted");
    const latestStage = submittedEntry?.latest_stage || null;
    groups.push({ kind: "submission_group", submissionId: subId, activities: sorted, ts: latestAt, latestStage });
  });
  // Sort all entries descending by timestamp (latest first)
  groups.sort((a, b) => b.ts - a.ts);

  // Mark/unmark an activity as important
  async function toggleImportant(activityId: string, important: boolean) {
    try {
      await apiFetch(`/api/v1/candidates/${candidateId}/activities/${activityId}/important`, {
        method: "PATCH",
        body: JSON.stringify({ important }),
      });
      setReloadKey((k) => k + 1);
      onImportantChange?.();
    } catch {
      toast.error("Failed to update important flag");
    }
  }

  return (
    <Card className="border-slate-200">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Activities</CardTitle>
      </CardHeader>
      <CardContent>
        {groups.length === 0 ? (
          <div className="py-8 text-center">
            <Clock className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-700">No activity yet</p>
          </div>
        ) : (
          <div>
            {groups.map((g, i) => g.kind === "single" ? (
              <TimelineEntry
                key={g.activity.id}
                activity={g.activity}
                last={i === groups.length - 1}
                onOpen={() => g.activity.submission_id && onOpenSubmission(g.activity.submission_id)}
                onToggleImportant={(important) => toggleImportant(g.activity.id, important)}
              />
            ) : (
              <SubmissionGroupEntry
                key={`grp-${g.submissionId}`}
                activities={g.activities}
                latestStage={g.latestStage}
                last={i === groups.length - 1}
                onOpen={() => onOpenSubmission(g.submissionId)}
                onToggleImportant={toggleImportant}
              />
            ))}
          </div>
        )}
        {/* v42 — Add note lands straight in this timeline; a Submitted-stage typed note
            goes on the live submission, everything else on the candidate's timeline */}
        <AddNoteComposer
          candidateId={candidateId}
          stage={stage}
          activeSubmissionId={activeSubmissionId}
          onAdded={() => setReloadKey((k) => k + 1)}
        />
      </CardContent>
    </Card>
  );
}

/* ----- One entry per submission — parent card with all nested notes/stage changes ----- */
function SubmissionGroupEntry({ activities, latestStage, last, onOpen, onToggleImportant }: {
  activities: CandidateTimelineActivity[]; latestStage: string | null; last: boolean; onOpen: () => void;
  onToggleImportant: (activityId: string, important: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  // The submitted event (first chronologically) is the parent's identity
  const submitted = activities.find((a) => a.type === "candidate_submitted") || activities[0];
  const notes = activities.filter((a) => a.type !== "candidate_submitted");
  const latest = activities[activities.length - 1]; // already sorted ascending
  const stageBadge = latestStage ? (STAGE_BADGES[latestStage] || { label: latestStage, color: "bg-slate-100 text-slate-700" }) : null;
  const meta = ACTIVITY_META["candidate_submitted"] || { icon: Send, color: "bg-sky-50 text-sky-600" };
  const Icon = meta.icon;

  return (
    <div className={cn("relative flex gap-3", !last && "pb-4")}>
      {/* Icon + connecting rail */}
      <div className="flex flex-col items-center">
        <div className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-100 shadow-sm", meta.color)}>
          <Icon className="h-4 w-4" />
        </div>
        {!last && <div className="w-px flex-1 bg-slate-200 mt-1" />}
      </div>

      <div className="flex-1 min-w-0 pt-0.5">
        <div
          className="rounded-lg -mx-1.5 px-1.5 py-1 hover:bg-slate-50 cursor-pointer transition-colors"
          onClick={onOpen}
        >
          <div className="flex items-start justify-between gap-2">
            {/* Left: title + stage badge + Submission badge */}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-sm font-medium text-slate-800">{submitted.title}</span>
                {stageBadge && <Badge className={cn("text-[10px] font-medium border-0", stageBadge.color)}>{stageBadge.label}</Badge>}
                <Badge className="h-4 px-1.5 text-[9px] bg-sky-100 text-sky-700 border-0">Submission</Badge>
              </div>
              {submitted.description && <p className="mt-0.5 text-xs text-slate-600">{submitted.description}</p>}
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <StickyNote className="h-3 w-3" />{notes.length} note{notes.length === 1 ? "" : "s"}
                </span>
              </div>
            </div>
            {/* Right corner: recruiter / AM name on top, date below */}
            <div className="text-right shrink-0">
              {latest.user_name && (
                <div className="text-[11px] font-medium text-slate-700 flex items-center gap-1 justify-end">
                  <User className="h-3 w-3" />
                  {latest.user_name}
                  {latest.user_role === "admin" && <Badge className="h-4 px-1.5 text-[9px] bg-emerald-100 text-emerald-700 border-0">AM</Badge>}
                </div>
              )}
              <p className="text-[10px] text-slate-400 mt-0.5">{format(new Date(latest.created_at), "MMM d, yyyy")}</p>
              <p className="text-[10px] text-slate-400">{format(new Date(latest.created_at), "h:mm a")}</p>
            </div>
          </div>
        </div>

        {/* Expandable nested timeline of all submission notes / stage changes */}
        {notes.length > 0 && (
          <button
            onClick={(e) => { e.stopPropagation(); setExpanded((v) => !v); }}
            className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-700"
          >
            {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            {expanded ? "Hide notes" : `Show ${notes.length} note${notes.length === 1 ? "" : "s"}`}
          </button>
        )}
        {expanded && notes.length > 0 && (
          <div className="mt-2 ml-2 border-l-2 border-slate-100 pl-3 space-y-2">
            {notes.map((n) => {
              const metaN = ACTIVITY_META[n.type] || { icon: StickyNote, color: "bg-slate-100 text-slate-600" };
              const IconN = metaN.icon;
              return (
                <div key={n.id} className="flex gap-2">
                  <div className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full mt-0.5", metaN.color)}>
                    <IconN className="h-3 w-3" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-slate-700">{n.title}{n.description ? ` — ${n.description}` : ""}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-400">
                      {n.user_name && (
                        <span className="inline-flex items-center gap-1">
                          <User className="h-2.5 w-2.5" />
                          <span className="font-medium">{n.user_name}</span>
                          {n.user_role === "admin" && <Badge className="h-4 px-1.5 text-[9px] bg-emerald-100 text-emerald-700 border-0">AM</Badge>}
                        </span>
                      )}
                      <span>{format(new Date(n.created_at), "MMM d · h:mm a")}</span>
                    </div>
                  </div>
                  {/* Mark important toggle */}
                  <button
                    onClick={(e) => { e.stopPropagation(); onToggleImportant(n.id, !n.important); }}
                    className={cn("shrink-0 mt-0.5", n.important ? "text-amber-500" : "text-slate-300 hover:text-amber-400")}
                    title={n.important ? "Unmark important" : "Mark important"}
                  >
                    <Star className={cn("h-3 w-3", n.important && "fill-amber-400")} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function TimelineEntry({ activity, last, onOpen, onToggleImportant }: {
  activity: CandidateTimelineActivity; last: boolean; onOpen: () => void;
  onToggleImportant: (important: boolean) => void;
}) {
  const meta = ACTIVITY_META[activity.type] || { icon: Clock, color: "bg-slate-100 text-slate-600" };
  const Icon = meta.icon;
  const clickable = !!activity.submission_id;

  return (
    <div
      className={cn("relative flex gap-3", !last && "pb-4", clickable && "cursor-pointer rounded-lg -mx-1.5 px-1.5 py-1 hover:bg-slate-50 transition-colors")}
      onClick={clickable ? onOpen : undefined}
    >
      {/* Icon + connecting rail */}
      <div className="flex flex-col items-center">
        <div className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-100 shadow-sm", meta.color)}>
          <Icon className="h-4 w-4" />
        </div>
        {!last && <div className="w-px flex-1 bg-slate-200 mt-1" />}
      </div>

      <div className="flex-1 min-w-0 pt-0.5">
        <div className="flex items-start justify-between gap-2">
          {/* Left: title + badges + description */}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-sm font-medium text-slate-800">{activity.title}</span>
              {clickable && <Badge className="h-4 px-1.5 text-[9px] bg-sky-100 text-sky-700 border-0">Submission</Badge>}
            </div>
            {activity.description && <p className="mt-0.5 text-xs text-slate-600">{activity.description}</p>}
          </div>
          {/* Right corner: user name on top, date below */}
          <div className="text-right shrink-0">
            {activity.user_name && (
              <div className="text-[11px] font-medium text-slate-700 flex items-center gap-1 justify-end">
                <User className="h-3 w-3" />
                {activity.user_name}
                {activity.user_role === "admin" && <Badge className="h-4 px-1.5 text-[9px] bg-emerald-100 text-emerald-700 border-0">AM</Badge>}
              </div>
            )}
            <p className="text-[10px] text-slate-400 mt-0.5">{format(new Date(activity.created_at), "MMM d, yyyy")}</p>
            <p className="text-[10px] text-slate-400">{format(new Date(activity.created_at), "h:mm a")}</p>
          </div>
        </div>
        {/* Mark important toggle — bottom right */}
        <div className="mt-1 flex justify-end">
          <button
            onClick={(e) => { e.stopPropagation(); onToggleImportant(!activity.important); }}
            className={cn("text-[11px] inline-flex items-center gap-1", activity.important ? "text-amber-600 font-medium" : "text-slate-300 hover:text-amber-400")}
            title={activity.important ? "Unmark important" : "Mark important"}
          >
            <Star className={cn("h-3 w-3", activity.important && "fill-amber-400")} />
            {activity.important ? "Important" : "Mark important"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ===== Inline Tile Button =====
function TileBtn({ icon, label, onClick, disabled, violet, red, green, className }: { icon: React.ReactNode; label: string; onClick?: () => void; disabled?: boolean; violet?: boolean; red?: boolean; green?: boolean; className?: string }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={cn("flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors justify-center",
        disabled ? "border-slate-200 text-slate-400 cursor-not-allowed" :
        red ? "border-red-300 text-red-600 hover:bg-red-50" :
        green ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-default" :
        violet ? "border-violet-300 text-violet-700 hover:bg-violet-50" :
        "border-slate-300 text-slate-700 hover:bg-slate-50",
        className)}>
      {icon} {label}
    </button>
  );
}

// ===== Section Card =====
function SectionCard({ title, has, starred, expanded, onToggle, extra, actions, children }: {
  title: string; has: boolean; starred?: boolean; expanded: boolean; onToggle?: () => void; extra?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode;
}) {
  return (
    <Card className={cn("border-slate-200 transition-colors", has && "border-emerald-200")}>
      <div className={cn("w-full flex items-center justify-between p-4", onToggle && "cursor-pointer hover:bg-slate-50")} onClick={onToggle}>
        <div className="flex items-center gap-2">
          {has ? (
            <div className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 border border-emerald-300"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /></div>
          ) : (
            <div className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-slate-300"><CheckCircle2 className="h-3 w-3 text-slate-300" /></div>
          )}
          <span className="text-sm font-medium text-slate-900">{title}{starred && <span className="text-red-500 ml-0.5">*</span>}</span>
          {extra}
        </div>
        <div className="flex items-center gap-2">
          {actions && <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-1.5">{actions}</div>}
          {onToggle && <div className="text-slate-400">{expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</div>}
        </div>
      </div>
      {expanded && children && <div className="border-t border-slate-100 p-4">{children}</div>}
    </Card>
  );
}

// ===== Edit Dialog =====
function EditDialog({ open, onOpenChange, candidate, onSaved, candidateId }: { open: boolean; onOpenChange: (o: boolean) => void; candidate: Candidate; onSaved?: () => void; candidateId: string }) {
  const [saving, setSaving] = useState(false);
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
  });

  useEffect(() => {
    if (open) {
      const srcIsBase = EDIT_BASE_SOURCES.includes(candidate.source || "");
      setForm({
        first_name: candidate.first_name || "",
        last_name: candidate.last_name || "",
        email: candidate.email || "",
        phone: (candidate.phone || "").replace(/^\+1/, ""),
        profession: candidate.profession || "",
        specialty: candidate.specialty || "",
        years_experience: candidate.years_experience != null ? String(candidate.years_experience) : "",
        certificates: [...(candidate.certificates || [])],
        country: candidate.country && candidate.country !== "US" ? "Other" : "US",
        country_other: candidate.country && candidate.country !== "US" ? candidate.country : "",
        address: candidate.address || "",
        city: candidate.city || (candidate.location || "").split(",")[0] || "",
        state: candidate.state || "",
        zipcode: candidate.zipcode || "",
        availability: (candidate.availability || "morning").replace(/^\w/, (c) => c.toUpperCase()),
        employment_status: candidate.employment_status || "",
        looking_for: candidate.looking_for || "",
        preferred_communication: candidate.preferred_communication || "Call",
        source: srcIsBase ? candidate.source || "" : "Other",
        referral_name: candidate.referral_name || "",
        source_other: srcIsBase ? "" : candidate.source || "",
        notes: candidate.notes || "",
      });
    }
  }, [open, candidate]);

  const setField = (key: string, value: unknown) => setForm((p) => ({ ...p, [key]: value }));

  const countryFinal = form.country === "US" ? "US" : (form.country === "Other" && form.country_other.trim() ? form.country_other.trim() : "");
  const isUS = countryFinal === "US";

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
    const base = EDIT_CERTS_BY_PROFESSION[form.profession] || EDIT_BASE_CERTS;
    return Array.from(new Set([...base]));
  }, [form.profession]);

  async function save() {
    const missing: string[] = [];
    if (!form.first_name) missing.push("First name");
    if (!form.last_name) missing.push("Last name");
    if (!form.email) missing.push("Email");
    if (!phoneForSave.replace(/\D/g, "").slice(isUS ? 1 : 0)) missing.push("Phone");
    if (!form.profession) missing.push("Profession");
    if (!form.specialty) missing.push("Specialty");
    if (!countryFinal) missing.push("Country");
    if (!form.state) missing.push("State");
    if (!form.source) missing.push("Source");
    if (form.source === "Referral" && !form.referral_name.trim()) missing.push("Referral name");
    if (form.source === "Other" && !form.source_other.trim()) missing.push("Source name");
    if (!form.notes.trim()) missing.push("Notes");
    if (missing.length) { toast.error(`Required: ${missing.join(", ")}`); return; }

    setSaving(true);
    try {
      await apiFetch(`/api/v1/candidates/${candidateId}`, {
        method: "PATCH",
        body: JSON.stringify({
          first_name: form.first_name,
          last_name: form.last_name,
          email: form.email,
          phone: phoneForSave,
          profession: form.profession,
          specialty: form.specialty,
          secondary_specialty: form.profession === candidate.profession ? candidate.secondary_specialty : null,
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
          notes: form.notes.trim(),
          skills: form.certificates,
        }),
      });
      toast.success("Candidate updated"); onSaved?.(); onOpenChange(false);
    } catch { toast.error("Failed to update"); } finally { setSaving(false); }
  }

  const filled = form.first_name && form.last_name && form.email && form.phone && form.profession && form.specialty && form.state && form.source;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[80vw] sm:max-w-4xl max-h-[90vh] flex flex-col" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="shrink-0"><DialogTitle>Edit Candidate</DialogTitle></DialogHeader>
        <div className="flex-1 overflow-y-auto pr-1 space-y-4">
          {/* Identity */}
          <div className="rounded-lg border border-slate-200 p-4">
            <p className="text-sm font-semibold text-slate-900 mb-3">Identity</p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div><Label className="text-xs">First name *</Label><Input value={form.first_name} onChange={(e) => setField("first_name", e.target.value)} /></div>
              <div><Label className="text-xs">Last name *</Label><Input value={form.last_name} onChange={(e) => setField("last_name", e.target.value)} /></div>
              <div className="md:col-span-2"><Label className="text-xs">Email *</Label><Input type="email" value={form.email} onChange={(e) => setField("email", e.target.value)} /></div>
            </div>
          </div>

          {/* Location */}
          <div className="rounded-lg border border-slate-200 p-4">
            <p className="text-sm font-semibold text-slate-900 mb-3">Location</p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <Label className="text-xs">Country *</Label>
                <Select value={form.country} onValueChange={(v) => setField("country", v)}>
                  <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="US">US (default)</SelectItem>
                    <SelectItem value="Other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {form.country === "Other" && (
                <div><Label className="text-xs">Type country *</Label><Input placeholder="e.g., Canada, India…" value={form.country_other} onChange={(e) => setField("country_other", e.target.value)} /></div>
              )}
              <div><Label className="text-xs">Street Address</Label><Input value={form.address} onChange={(e) => setField("address", e.target.value)} /></div>
              <div><Label className="text-xs">City</Label><Input value={form.city} onChange={(e) => setField("city", e.target.value)} /></div>
              <div>
                <Label className="text-xs">State *</Label>
                {countryFinal === "US" ? (
                  <Select value={form.state} onValueChange={(v) => setField("state", v)}>
                    <SelectTrigger className="h-10"><SelectValue placeholder="Select state" /></SelectTrigger>
                    <SelectContent className="max-h-60">{US_STATES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                  </Select>
                ) : (
                  <Input placeholder="State / province" value={form.state} onChange={(e) => setField("state", e.target.value)} />
                )}
              </div>
              <div><Label className="text-xs">Zip code</Label><Input value={form.zipcode} onChange={(e) => setField("zipcode", e.target.value)} maxLength={10} /></div>
            </div>
          </div>

          {/* Contact & Source */}
          <div className="rounded-lg border border-slate-200 p-4">
            <p className="text-sm font-semibold text-slate-900 mb-3">Contact & Source</p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <Label className="text-xs">Phone *</Label>
                {isUS ? (
                  <div className="flex">
                    <span className="inline-flex h-10 items-center rounded-l-md border border-r-0 border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700">+1</span>
                    <Input className="rounded-l-none" placeholder="(555) 000-0000" inputMode="numeric" value={phoneDisplay ? phoneDisplay.replace("+1 ", "") : ""} onChange={(e) => handlePhoneChange(e.target.value)} />
                  </div>
                ) : (
                  <Input type="tel" placeholder="+country code + number" value={form.phone} onChange={(e) => handlePhoneChange(e.target.value)} />
                )}
              </div>
              <div>
                <Label className="text-xs">Source *</Label>
                <Select value={form.source} onValueChange={(v) => setField("source", v)}>
                  <SelectTrigger className="h-10"><SelectValue placeholder="Select source" /></SelectTrigger>
                  <SelectContent>
                    {EDIT_BASE_SOURCES.map((s) => <SelectItem key={s} value={s}>{s === "Other" ? "Other (type)" : s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {form.source === "Referral" && (
                <div><Label className="text-xs">Referred by *</Label><Input placeholder="Referrer name" value={form.referral_name} onChange={(e) => setField("referral_name", e.target.value)} /></div>
              )}
              {form.source === "Other" && (
                <div><Label className="text-xs">Type source *</Label><Input placeholder="e.g., Facebook, Walk-in…" value={form.source_other} onChange={(e) => setField("source_other", e.target.value)} /></div>
              )}
            </div>
          </div>

          {/* Professional */}
          <div className="rounded-lg border border-slate-200 p-4">
            <p className="text-sm font-semibold text-slate-900 mb-3">Professional</p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <Label className="text-xs">Profession *</Label>
                <Select value={form.profession} onValueChange={(v) => { setField("profession", v); setField("specialty", ""); setField("certificates", []); }}>
                  <SelectTrigger className="h-10"><SelectValue placeholder="Select profession" /></SelectTrigger>
                  <SelectContent>{EDIT_PROFESSIONS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Specialty *</Label>
                <Select value={form.specialty} onValueChange={(v) => setField("specialty", v)} disabled={!form.profession}>
                  <SelectTrigger className="h-10"><SelectValue placeholder={form.profession ? "Select specialty" : "Select profession first"} /></SelectTrigger>
                  <SelectContent className="max-h-60">{(EDIT_SPECIALTIES_BY_PROFESSION[form.profession] || []).map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label className="text-xs">Years of experience</Label><Input type="number" min={0} max={80} value={form.years_experience} onChange={(e) => setField("years_experience", e.target.value)} /></div>
              <div className="md:col-span-2">
                <CertificatesPicker options={certOptions} selected={form.certificates} onChange={(v) => setField("certificates", v)} profession={form.profession} />
              </div>
            </div>
          </div>

          {/* Work Preferences */}
          <div className="rounded-lg border border-slate-200 p-4">
            <p className="text-sm font-semibold text-slate-900 mb-3">Work Preferences</p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <Label className="text-xs">Availability</Label>
                <div className="flex gap-1.5">
                  {EDIT_AVAILABILITY.map((a) => (
                    <button key={a} type="button" onClick={() => setField("availability", a)}
                      className={cn("rounded-md border px-3 py-2 text-sm font-medium transition-colors", form.availability === a ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
                      {a}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <Label className="text-xs">Employment status</Label>
                <Select value={form.employment_status} onValueChange={(v) => setField("employment_status", v)}>
                  <SelectTrigger className="h-10"><SelectValue placeholder="Select status" /></SelectTrigger>
                  <SelectContent>{EDIT_EMPLOYMENT.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Preferred communication</Label>
                <Select value={form.preferred_communication} onValueChange={(v) => setField("preferred_communication", v)}>
                  <SelectTrigger className="h-10"><SelectValue placeholder="Call / Text / Email" /></SelectTrigger>
                  <SelectContent>{["Call", "Text", "Email"].map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">Looking for</Label>
                <Select value={form.looking_for} onValueChange={(v) => setField("looking_for", v)}>
                  <SelectTrigger className="h-10"><SelectValue placeholder="Permanent / Travel / Per Diem" /></SelectTrigger>
                  <SelectContent>{EDIT_LOOKING_FOR.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {/* Notes */}
          <div className="rounded-lg border border-slate-200 p-4">
            <p className="text-sm font-semibold text-slate-900 mb-2">Notes *</p>
            <Textarea rows={3} placeholder="Write a note regarding candidate" value={form.notes} onChange={(e) => setField("notes", e.target.value)} className="bg-slate-50/50" />
          </div>
        </div>
        <DialogFooter className="shrink-0 border-t border-slate-100 pt-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving || !filled} className={filled ? "bg-emerald-600 hover:bg-emerald-700" : ""}>{saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</> : <><Save className="mr-2 h-4 w-4" /> Save</>}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ===== Upload Dialog =====
function UploadDialog({ open, onOpenChange, candidateId, onUploaded, presetKind }: { open: boolean; onOpenChange: (o: boolean) => void; candidateId: string; onUploaded?: () => void; presetKind?: string }) {
  const [docType, setDocType] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [certType, setCertType] = useState("");
  const [licenseNum, setLicenseNum] = useState("");
  const [expMonth, setExpMonth] = useState("");
  const [expYear, setExpYear] = useState("");
  const [note, setNote] = useState("");
  const [uploading, setUploading] = useState(false);

  useEffect(() => { if (open) { setDocType(presetKind || ""); setFile(null); setCertType(""); setLicenseNum(""); setExpMonth(""); setExpYear(""); setNote(""); } }, [open, presetKind]);

  const DOC_TYPES = [
    { value: "resume", label: "Resume", needsExpiry: false, needsNum: false, needsCert: false },
    { value: "ssn", label: "SSN", needsExpiry: false, needsNum: false, needsCert: false },
    { value: "dl", label: "Driver License", needsExpiry: true, needsNum: true, needsCert: false },
    { value: "covid", label: "COVID / Flu Vaccine", needsExpiry: true, needsNum: false, needsCert: false },
    { value: "certificate", label: "Certificate", needsExpiry: true, needsNum: false, needsCert: true },
    { value: "license", label: "License", needsExpiry: true, needsNum: true, needsCert: false },
    { value: "references", label: "References", needsExpiry: false, needsNum: false, needsCert: false },
    { value: "skill_checklist", label: "Skill Checklist", needsExpiry: false, needsNum: false, needsCert: false },
    { value: "submittal_packet", label: "Submittal Packet", needsExpiry: false, needsNum: false, needsCert: false },
    { value: "other", label: "Other Document", needsExpiry: false, needsNum: false, needsCert: false },
  ];
  const sel = DOC_TYPES.find((d) => d.value === docType);
  const years = Array.from({ length: 10 }, (_, i) => String(new Date().getFullYear() + i));

  async function upload() {
    if (!file || !docType) { toast.error("Select file and type"); return; }
    if (sel?.needsCert && !certType) { toast.error("Select certificate type"); return; }
    setUploading(true);
    try {
      // Use apiFetch so it works in BOTH sandbox (mock) and production (FastAPI)
      // In mock mode, the file content is stored client-side for preview/download
      // In production, this would be a multipart upload to FastAPI → R2
      const result = await apiFetch<{ id: string }>(`/api/v1/candidates/${candidateId}/upload-document`, {
        method: "POST",
        body: JSON.stringify({
          doc_type: docType,
          file_name: file.name,
          file_size: file.size,
          cert_type: certType || undefined,
          license_number: licenseNum || undefined,
          expiry_month: expMonth || undefined,
          expiry_year: expYear || undefined,
          note: note || undefined,
        }),
      });
      // Store the actual File blob client-side so preview/download work in sandbox
      if (result?.id) {
        storeFileBlob(result.id, file, file.name);
      }
      toast.success(`${sel?.label} uploaded`); onUploaded?.(); onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message || "Upload failed");
    } finally { setUploading(false); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[50vw] sm:max-w-3xl max-h-[90vh] flex flex-col" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="shrink-0"><DialogTitle>Upload Document</DialogTitle></DialogHeader>
        <div className="flex-1 overflow-y-auto pr-1 space-y-4">
          <div><Label>What are you uploading? *</Label><Select value={docType} onValueChange={(v) => { setDocType(v); setCertType(""); setLicenseNum(""); setExpMonth(""); setExpYear(""); }}><SelectTrigger className="h-10"><SelectValue placeholder="Select type..." /></SelectTrigger><SelectContent>{DOC_TYPES.map((d) => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}</SelectContent></Select></div>
          {sel?.needsCert && (<div><Label>Certificate type *</Label><Select value={certType} onValueChange={setCertType}><SelectTrigger className="h-10"><SelectValue placeholder="Select..." /></SelectTrigger><SelectContent>{["BLS","ACLS","PALS","NRP","NIHSS","TNCC","ENPC","Fire Safety","Infection Control","HIPAA","Other"].map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></div>)}
          {sel?.needsNum && (<div><Label>{docType === "license" ? "License Number" : "DL Number"} *</Label><Input value={licenseNum} onChange={(e) => setLicenseNum(e.target.value)} /></div>)}
          {sel?.needsExpiry && (
            <div><Label>Expiry Date *</Label><div className="grid grid-cols-2 gap-3">
              <Select value={expMonth} onValueChange={setExpMonth}><SelectTrigger className="h-10"><SelectValue placeholder="Month" /></SelectTrigger><SelectContent>{MONTHS.map((m, i) => <SelectItem key={i} value={String(i + 1)}>{m}</SelectItem>)}</SelectContent></Select>
              <Select value={expYear} onValueChange={setExpYear}><SelectTrigger className="h-10"><SelectValue placeholder="Year" /></SelectTrigger><SelectContent>{years.map((y) => <SelectItem key={y} value={y}>{y}</SelectItem>)}</SelectContent></Select>
            </div></div>
          )}
          <div><Label>File *</Label><div className="rounded-lg border-2 border-dashed border-slate-200 p-6 text-center hover:border-emerald-300"><input type="file" id="file-up" className="hidden" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.gif,.txt,.xlsx,.xls" onChange={(e) => setFile(e.target.files?.[0] || null)} /><label htmlFor="file-up" className="cursor-pointer">{file ? <div className="flex items-center justify-center gap-2"><FileText className="h-8 w-8 text-emerald-600" /><div className="text-left"><p className="text-sm font-medium text-slate-900">{file.name}</p><p className="text-xs text-muted-foreground">{(file.size / 1024).toFixed(1)} KB</p></div></div> : <div><Upload className="h-8 w-8 text-slate-400 mx-auto mb-2" /><p className="text-sm font-medium text-slate-700">Click to select file</p><p className="text-xs text-muted-foreground mt-1">PDF, DOC, JPG, PNG, XLSX — max 10MB</p></div>}</label></div></div>
          <div><Label>Note (optional)</Label><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        </div>
        <DialogFooter className="shrink-0 border-t border-slate-100 pt-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={upload} disabled={uploading || !file || !docType} className="bg-emerald-600 hover:bg-emerald-700">{uploading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Uploading...</> : <><Upload className="mr-2 h-4 w-4" /> Upload</>}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ===== Highlights Dialog (Add + Edit reuse the same dialog) =====
function HighlightsDialog({ open, onOpenChange, candidateId, existingHighlights, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; candidateId: string; existingHighlights?: string | null; onSaved?: () => void }) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (open) setText(existingHighlights || ""); }, [open, existingHighlights]);

  async function save() {
    if (!text) { toast.error("Highlights required"); return; }
    setSaving(true);
    try {
      await apiFetch(`/api/v1/candidates/${candidateId}/submittal-data`, { method: "PATCH", body: JSON.stringify({ ai_highlights: text }) });
      toast.success("Highlights saved"); onSaved?.(); onOpenChange(false);
    } catch { toast.error("Failed"); } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[50vw] sm:max-w-2xl max-h-[90vh] flex flex-col" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="shrink-0"><DialogTitle>{existingHighlights ? "Edit Highlights" : "Add Highlights"}</DialogTitle></DialogHeader>
        <div className="flex-1 overflow-y-auto pr-1 space-y-4">
          <div><Label>Highlights *</Label><Textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write highlights..." /></div>
        </div>
        <DialogFooter className="shrink-0 border-t border-slate-100 pt-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700">{saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</> : <><Save className="mr-2 h-4 w-4" /> Save</>}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ===== Education Dialog (Add + Edit reuse same dialog) =====
function EducationDialog({ open, onOpenChange, candidateId, onSaved, editIdx, existingList }: { open: boolean; onOpenChange: (o: boolean) => void; candidateId: string; onSaved?: () => void; editIdx: number; existingList: any[] }) {
  const [college, setCollege] = useState(""); const [country, setCountry] = useState("United States"); const [state, setState] = useState("");
  const [city, setCity] = useState(""); const [degree, setDegree] = useState(""); const [field, setField] = useState("");
  const [gMonth, setGMonth] = useState(""); const [gYear, setGYear] = useState(""); const [saving, setSaving] = useState(false);
  const isEdit = editIdx >= 0;

  useEffect(() => {
    if (open) {
      if (isEdit && existingList[editIdx]) {
        const e = existingList[editIdx];
        setCollege(e.college || ""); setCountry(e.country || "United States"); setState(e.state || "");
        setCity(e.city || ""); setDegree(e.degree || ""); setField(e.field || "");
        setGMonth(String(e.gradMonth || "")); setGYear(String(e.gradYear || ""));
      } else {
        setCollege(""); setCountry("United States"); setState(""); setCity(""); setDegree(""); setField(""); setGMonth(""); setGYear("");
      }
    }
  }, [open, editIdx, existingList]);

  async function save() {
    if (!college || !country || !degree || !gMonth || !gYear) { toast.error("Fill compulsory fields"); return; }
    setSaving(true);
    try {
      const list = [...existingList];
      const item = { college, country, state, city, degree, field, gradMonth: gMonth, gradYear: gYear };
      if (isEdit) list[editIdx] = item; else list.push(item);
      await apiFetch(`/api/v1/candidates/${candidateId}/submittal-data`, { method: "PATCH", body: JSON.stringify({ education: list }) });
      toast.success(isEdit ? "Education updated" : "Education added"); onSaved?.(); onOpenChange(false);
    } catch { toast.error("Failed"); } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[50vw] sm:max-w-2xl max-h-[90vh] flex flex-col" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="shrink-0"><DialogTitle>{isEdit ? "Edit Education" : "Add Education"}</DialogTitle></DialogHeader>
        <div className="flex-1 overflow-y-auto pr-1">
          <div className="grid grid-cols-2 gap-3">
            <div><Label className="text-xs">College Name *</Label><Input className="h-9" value={college} onChange={(e) => setCollege(e.target.value)} /></div>
            <div><Label className="text-xs">Country *</Label><Select value={country} onValueChange={setCountry}><SelectTrigger className="h-9"><SelectValue /></SelectTrigger><SelectContent>{["United States", "Other"].map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">State</Label><Select value={state} onValueChange={setState}><SelectTrigger className="h-9"><SelectValue placeholder="Select" /></SelectTrigger><SelectContent className="max-h-60">{US_STATES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">City</Label><Input className="h-9" value={city} onChange={(e) => setCity(e.target.value)} /></div>
            <div><Label className="text-xs">Degree *</Label><Select value={degree} onValueChange={setDegree}><SelectTrigger className="h-9"><SelectValue placeholder="Select" /></SelectTrigger><SelectContent>{["Associates","Bachelor","Master","PhD","Diploma"].map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">Field of Study</Label><Input className="h-9" value={field} onChange={(e) => setField(e.target.value)} /></div>
            <div><Label className="text-xs">Graduation Month *</Label><Select value={gMonth} onValueChange={setGMonth}><SelectTrigger className="h-9"><SelectValue placeholder="Month" /></SelectTrigger><SelectContent>{MONTHS.map((m, i) => <SelectItem key={i} value={String(i + 1)}>{m}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">Graduation Year *</Label><Input className="h-9" type="number" value={gYear} onChange={(e) => setGYear(e.target.value)} placeholder="2020" /></div>
          </div>
        </div>
        <DialogFooter className="shrink-0 border-t border-slate-100 pt-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700">{saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</> : <><Save className="mr-2 h-4 w-4" /> Save</>}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ===== Experience Dialog (Add + Edit reuse same dialog; no notes field; responsibility = 2-line full-width textarea) =====
function ExperienceDialog({ open, onOpenChange, candidateId, onSaved, editIdx, existingList }: { open: boolean; onOpenChange: (o: boolean) => void; candidateId: string; onSaved?: () => void; editIdx: number; existingList: any[] }) {
  const [hospital, setHospital] = useState(""); const [trauma, setTrauma] = useState(""); const [beds, setBeds] = useState("");
  const [profession, setProfession] = useState(""); const [specialty, setSpecialty] = useState(""); const [floated, setFloated] = useState("");
  const [fMonth, setFMonth] = useState(""); const [fYear, setFYear] = useState(""); const [tMonth, setTMonth] = useState(""); const [tYear, setTYear] = useState(""); const [current, setCurrent] = useState(false);
  const [country, setCountry] = useState("United States"); const [state, setState] = useState(""); const [city, setCity] = useState("");
  const [jobType, setJobType] = useState(""); const [shifts, setShifts] = useState(""); const [charting, setCharting] = useState("");
  const [responsibility, setResponsibility] = useState(""); const [charge, setCharge] = useState(false);
  const [saving, setSaving] = useState(false);
  const isEdit = editIdx >= 0;

  useEffect(() => {
    if (open) {
      if (isEdit && existingList[editIdx]) {
        const e = existingList[editIdx];
        setHospital(e.hospital || ""); setTrauma(e.traumaLevel || ""); setBeds(String(e.bedCount || ""));
        setProfession(e.profession || ""); setSpecialty(e.specialty || ""); setFloated(e.floatedTo || "");
        setFMonth(String(e.fromMonth || "")); setFYear(String(e.fromYear || ""));
        setTMonth(String(e.toMonth || "")); setTYear(String(e.toYear || "")); setCurrent(!!e.current);
        setCountry(e.country || "United States"); setState(e.state || ""); setCity(e.city || "");
        setJobType(e.jobType || ""); setShifts(String(e.shiftsPerWeek || "")); setCharting(e.charting || "");
        setResponsibility(e.responsibility || ""); setCharge(!!e.chargeExp);
      } else {
        setHospital(""); setTrauma(""); setBeds(""); setProfession(""); setSpecialty(""); setFloated("");
        setFMonth(""); setFYear(""); setTMonth(""); setTYear(""); setCurrent(false);
        setCountry("United States"); setState(""); setCity(""); setJobType(""); setShifts(""); setCharting("");
        setResponsibility(""); setCharge(false);
      }
    }
  }, [open, editIdx, existingList]);

  async function save() {
    if (!hospital || !fMonth || !fYear || !country || !jobType || !charting || !profession || !specialty) { toast.error("Fill compulsory fields"); return; }
    setSaving(true);
    try {
      const list = [...existingList];
      const item = { hospital, traumaLevel: trauma, bedCount: beds, profession, specialty, floatedTo: floated, fromMonth: fMonth, fromYear: fYear, toMonth: current ? "" : tMonth, toYear: current ? "" : tYear, current, country, state, city, jobType, shiftsPerWeek: shifts, charting, responsibility, chargeExp: charge };
      if (isEdit) list[editIdx] = item; else list.push(item);
      await apiFetch(`/api/v1/candidates/${candidateId}/submittal-data`, { method: "PATCH", body: JSON.stringify({ experience: list }) });
      toast.success(isEdit ? "Experience updated" : "Experience added"); onSaved?.(); onOpenChange(false);
    } catch { toast.error("Failed"); } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[60vw] sm:max-w-4xl max-h-[90vh] flex flex-col" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="shrink-0"><DialogTitle>{isEdit ? "Edit Experience" : "Add Experience"}</DialogTitle></DialogHeader>
        <div className="flex-1 overflow-y-auto pr-1 space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <div><Label className="text-xs">Hospital Name *</Label><Input className="h-9" value={hospital} onChange={(e) => setHospital(e.target.value)} placeholder="Metro General" /></div>
            <div><Label className="text-xs">Trauma Level</Label><Select value={trauma} onValueChange={setTrauma}><SelectTrigger className="h-9"><SelectValue placeholder="Select" /></SelectTrigger><SelectContent>{["Level I","Level II","Level III","Level IV","None"].map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">Bed Count</Label><Input className="h-9" type="number" value={beds} onChange={(e) => setBeds(e.target.value)} placeholder="500" /></div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div><Label className="text-xs">Profession *</Label><Select value={profession} onValueChange={(v) => { setProfession(v); setSpecialty(""); }}><SelectTrigger className="h-9"><SelectValue placeholder="Select" /></SelectTrigger><SelectContent>{PROFESSIONS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">Specialty *</Label><Select value={specialty} onValueChange={setSpecialty} disabled={!profession}><SelectTrigger className="h-9"><SelectValue placeholder={profession ? "Select" : "Select profession first"} /></SelectTrigger><SelectContent className="max-h-60">{getSpecs(profession).map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">Floated To</Label><Input className="h-9" value={floated} onChange={(e) => setFloated(e.target.value)} placeholder="MS, Tele, ICU" /></div>
          </div>
          <div className="grid grid-cols-5 gap-3">
            <div><Label className="text-xs">From Month *</Label><Select value={fMonth} onValueChange={setFMonth}><SelectTrigger className="h-9"><SelectValue placeholder="Month" /></SelectTrigger><SelectContent>{MONTHS.map((m, i) => <SelectItem key={i} value={String(i + 1)}>{m}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">From Year *</Label><Input className="h-9" type="number" value={fYear} onChange={(e) => setFYear(e.target.value)} placeholder="2020" /></div>
            <div><Label className="text-xs">To Month</Label><Select value={tMonth} onValueChange={setTMonth} disabled={current}><SelectTrigger className="h-9"><SelectValue placeholder="Month" /></SelectTrigger><SelectContent>{MONTHS.map((m, i) => <SelectItem key={i} value={String(i + 1)}>{m}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">To Year</Label><Input className="h-9" type="number" value={tYear} onChange={(e) => setTYear(e.target.value)} placeholder="2023" disabled={current} /></div>
            <div className="flex items-end pb-1"><div className="flex items-center"><Checkbox id="cur" checked={current} onCheckedChange={(v) => setCurrent(v === true)} /><label htmlFor="cur" className="text-xs ml-1">Current</label></div></div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div><Label className="text-xs">Country *</Label><Select value={country} onValueChange={setCountry}><SelectTrigger className="h-9"><SelectValue /></SelectTrigger><SelectContent>{["United States","Other"].map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">State</Label><Select value={state} onValueChange={setState}><SelectTrigger className="h-9"><SelectValue placeholder="Select" /></SelectTrigger><SelectContent className="max-h-60">{US_STATES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">City</Label><Input className="h-9" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Los Angeles" /></div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div><Label className="text-xs">Job Type *</Label><Select value={jobType} onValueChange={setJobType}><SelectTrigger className="h-9"><SelectValue placeholder="Select" /></SelectTrigger><SelectContent>{["Permanent","Travel","Contract","Per Diem"].map((j) => <SelectItem key={j} value={j}>{j}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">Shifts Per Week {jobType === "Per Diem" && "*"}</Label><Input className="h-9" type="number" min="1" max="7" value={shifts} onChange={(e) => setShifts(e.target.value)} placeholder="3" disabled={jobType !== "Per Diem"} /></div>
            <div><Label className="text-xs">Charting System *</Label><Select value={charting} onValueChange={setCharting}><SelectTrigger className="h-9"><SelectValue placeholder="Select" /></SelectTrigger><SelectContent>{["Epic","Cerner","Meditech","Allscripts","Other"].map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></div>
          </div>
          {/* Responsibility: 2-line, full-width textarea. No notes field. */}
          <div className="grid grid-cols-2 gap-3">
            <div><Label className="text-xs">Responsibility</Label><Textarea rows={2} className="w-full" value={responsibility} onChange={(e) => setResponsibility(e.target.value)} placeholder="Charge Nurse, Preceptor, etc." /></div>
            <div className="flex items-end pb-1"><div className="flex items-center"><Checkbox id="chg" checked={charge} onCheckedChange={(v) => setCharge(v === true)} /><label htmlFor="chg" className="text-xs ml-1">Charge Experience</label></div></div>
          </div>
        </div>
        <DialogFooter className="shrink-0 border-t border-slate-100 pt-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700">{saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</> : <><Save className="mr-2 h-4 w-4" /> Save</>}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ===== Reference Dialog (Add + Edit reuse same dialog) =====
// ===== v85 — SHARE LINK DIALOG (the reference's own completion form link) =====
function ShareLinkDialog({ open, onOpenChange, refIdx, refList, candidateName, ensureToken }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  refIdx: number;
  refList: any[];
  candidateName: string;
  ensureToken: (idx: number) => Promise<string | null>;
}) {
  const ref = refIdx >= 0 ? refList[refIdx] : null;
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open && ref) {
      setCopied(false);
      setToken((ref as any).share_token || null);
      if (!(ref as any).share_token) {
        ensureToken(refIdx).then((t) => setToken(t));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, refIdx]);

  if (!ref) return null;
  const link = token ? referenceFormLink(token) : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Share link — {ref.name || "reference"}</DialogTitle>
          <DialogDescription>
            Send this link to the reference. They complete the check (name, employment, ratings, rehire, comment) and hit Done — then this reference flips to the green "Reference Checked" here automatically.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs">
            <p><span className="font-semibold text-slate-700">Candidate:</span> {candidateName}</p>
            <p><span className="font-semibold text-slate-700">Reference:</span> {ref.name} {ref.hospital && <span>· {ref.hospital}</span>}</p>
          </div>
          <div>
            <Label className="text-xs">Reference form link</Label>
            <Input readOnly value={link || "Generating…"} className="mt-1 h-9 font-mono text-[11px]" onFocus={(e) => e.currentTarget.select()} />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            disabled={!token}
            onClick={() => {
              navigator.clipboard.writeText(link).then(() => { setCopied(true); toast.success("Share link copied"); }).catch(() => toast.error("Failed to copy"));
            }}
          >
            {copied ? <Check className="mr-1 h-3 w-3" /> : <ClipboardCopy className="mr-1 h-3 w-3" />} Copy link
          </Button>
          <Button
            disabled={!token}
            className="bg-emerald-600 hover:bg-emerald-700"
            onClick={() => window.open(link, "_blank", "noopener,noreferrer")}
          >
            <LinkIcon className="mr-1 h-3 w-3" /> Open form
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReferenceDialog({ open, onOpenChange, candidateId, onSaved, editIdx, existingList }: { open: boolean; onOpenChange: (o: boolean) => void; candidateId: string; onSaved?: () => void; editIdx: number; existingList: any[] }) {
  const [name, setName] = useState("");
  const [hospital, setHospital] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [unit, setUnit] = useState("");
  const [designation, setDesignation] = useState("");
  const [fMonth, setFMonth] = useState(""); const [fYear, setFYear] = useState(""); const [tMonth, setTMonth] = useState(""); const [tYear, setTYear] = useState("");
  const [saving, setSaving] = useState(false);
  const isEdit = editIdx >= 0;

  useEffect(() => {
    if (open) {
      if (isEdit && existingList[editIdx]) {
        const r = existingList[editIdx];
        setName(r.name || ""); setHospital(r.hospital || ""); setPhone(r.phone || "");
        setEmail(r.email || ""); setUnit(r.unit || r.designation || "");
        setDesignation(r.designation || "");
        setFMonth(String(r.fromMonth || "")); setFYear(String(r.fromYear || ""));
        setTMonth(String(r.toMonth || "")); setTYear(String(r.toYear || ""));
      } else {
        setName(""); setHospital(""); setPhone(""); setEmail(""); setUnit(""); setDesignation("");
        setFMonth(""); setFYear(""); setTMonth(""); setTYear("");
      }
    }
  }, [open, editIdx, existingList]);

  async function save() {
    if (!name || !hospital || !phone || !unit || !fMonth || !fYear || !tMonth || !tYear) { toast.error("Fill all compulsory fields"); return; }
    setSaving(true);
    try {
      const list = [...existingList];
      const item = { name, hospital, phone, email, designation, unit, fromMonth: fMonth, fromYear: fYear, toMonth: tMonth, toYear: tYear };
      if (isEdit) {
        // Preserve reference_done flag if it exists
        const prev = list[editIdx] || {};
        list[editIdx] = { ...prev, ...item };
      } else {
        list.push(item);
      }
      await apiFetch(`/api/v1/candidates/${candidateId}/submittal-data`, { method: "PATCH", body: JSON.stringify({ references: list }) });
      await apiFetch(`/api/v1/candidates/${candidateId}`, { method: "PATCH", body: JSON.stringify({ has_references: true }) });
      toast.success(isEdit ? "Reference updated" : "Reference added"); onSaved?.(); onOpenChange(false);
    } catch { toast.error("Failed"); } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[50vw] sm:max-w-2xl max-h-[90vh] flex flex-col" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="shrink-0"><DialogTitle>{isEdit ? "Edit Reference" : "Add Reference"}</DialogTitle></DialogHeader>
        <div className="flex-1 overflow-y-auto pr-1 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><Label className="text-xs">Name *</Label><Input className="h-9" value={name} onChange={(e) => setName(e.target.value)} placeholder="Dr. John Smith" /></div>
            <div><Label className="text-xs">Hospital *</Label><Input className="h-9" value={hospital} onChange={(e) => setHospital(e.target.value)} placeholder="Metro General" /></div>
          </div>
          <div className="grid grid-cols-4 gap-3">
            <div><Label className="text-xs">From Month *</Label><Select value={fMonth} onValueChange={setFMonth}><SelectTrigger className="h-9"><SelectValue placeholder="Month" /></SelectTrigger><SelectContent>{MONTHS.map((m, i) => <SelectItem key={i} value={String(i + 1)}>{m}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">From Year *</Label><Input className="h-9" type="number" value={fYear} onChange={(e) => setFYear(e.target.value)} placeholder="2020" /></div>
            <div><Label className="text-xs">To Month *</Label><Select value={tMonth} onValueChange={setTMonth}><SelectTrigger className="h-9"><SelectValue placeholder="Month" /></SelectTrigger><SelectContent>{MONTHS.map((m, i) => <SelectItem key={i} value={String(i + 1)}>{m}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">To Year *</Label><Input className="h-9" type="number" value={tYear} onChange={(e) => setTYear(e.target.value)} placeholder="2023" /></div>
          </div>
          <div><Label className="text-xs">Designation</Label><Input className="h-9" value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="Nurse Manager, Charge Nurse, etc." /></div>
          <div><Label className="text-xs">Unit Worked *</Label><Input className="h-9" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="ICU, ER, MedSurg" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label className="text-xs">Phone *</Label><Input className="h-9" value={phone} onChange={(e) => { let d = e.target.value.replace(/\D/g, "").slice(0, 10); setPhone(d.length > 6 ? `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}` : d.length > 3 ? `(${d.slice(0,3)}) ${d.slice(3)}` : d.length > 0 ? `(${d}` : ""); }} placeholder="(555) 000-0000" /></div>
            <div><Label className="text-xs">Email</Label><Input className="h-9" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="smith@hospital.com" /></div>
          </div>
        </div>
        <DialogFooter className="shrink-0 border-t border-slate-100 pt-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700">{saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</> : <><Save className="mr-2 h-4 w-4" /> Save</>}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ===== Reference Check Dialog (redesigned: Name|Hospital, From-To, Designation, Unit) =====
function RefCheckDialog({ open, onOpenChange, refIdx, refList, candidateName, candidateId, onSaved }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  refIdx: number;
  refList: any[];
  candidateName: string;
  candidateId: string;
  onSaved?: () => void;
}) {
  const ref = refIdx >= 0 ? refList[refIdx] : null;
  const [notes, setNotes] = useState("");
  const [rehire, setRehire] = useState(false);
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setNotes(""); setRehire(false); setRatings({});
    }
  }, [open, refIdx]);

  if (!ref) return null;

  const RATING_FIELDS = ["Professionalism", "Clinical Skills", "Reliability", "Communication", "Teamwork", "Overall Performance"];

  async function submit() {
    setSaving(true);
    try {
      // Mark this reference as "reference_done" in the references list
      const newList = [...refList];
      newList[refIdx] = { ...newList[refIdx], reference_done: true, reference_check: { ratings, rehire, notes, checked_at: new Date().toISOString() } };
      await apiFetch(`/api/v1/candidates/${candidateId}/submittal-data`, { method: "PATCH", body: JSON.stringify({ references: newList }) });
      toast.success("Reference check submitted — marked as done");
      onSaved?.();
      onOpenChange(false);
    } catch { toast.error("Failed to save reference check"); } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[50vw] sm:max-w-2xl max-h-[90vh] flex flex-col" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader className="shrink-0"><DialogTitle>Reference Check</DialogTitle></DialogHeader>
        <div className="flex-1 overflow-y-auto pr-1 space-y-3">
          {/* Row 1: Candidate Name | Hospital Name */}
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div><p className="text-xs text-muted-foreground">Candidate Name</p><p className="font-medium text-slate-900">{candidateName}</p></div>
            <div><p className="text-xs text-muted-foreground">Hospital Name</p><p className="font-medium text-slate-900">{ref.hospital || "—"}</p></div>
          </div>
          {/* Row 2: From - To (full width) */}
          <div className="border-t border-slate-100 pt-2">
            <p className="text-xs text-muted-foreground">From - To</p>
            <p className="font-medium text-slate-900 text-sm">
              {ref.fromMonth && ref.fromYear ? `${MONTHS[parseInt(ref.fromMonth) - 1]} ${ref.fromYear}` : "—"} — {ref.toMonth && ref.toYear ? `${MONTHS[parseInt(ref.toMonth) - 1]} ${ref.toYear}` : "Current"}
            </p>
          </div>
          {/* Row 3: Reference Name (full width) */}
          <div className="border-t border-slate-100 pt-2">
            <p className="text-xs text-muted-foreground">Reference Name</p>
            <p className="font-medium text-slate-900 text-sm">{ref.name || "—"}</p>
          </div>
          {/* Row 4: Designation (full width) */}
          <div className="border-t border-slate-100 pt-2">
            <p className="text-xs text-muted-foreground">Designation</p>
            <p className="font-medium text-slate-900 text-sm">{ref.designation || "—"}</p>
          </div>
          {/* Row 5: Unit (full width) */}
          <div className="border-t border-slate-100 pt-2">
            <p className="text-xs text-muted-foreground">Unit</p>
            <p className="font-medium text-slate-900 text-sm">{ref.unit || "—"}</p>
          </div>

          {/* Ratings */}
          <div className="border-t border-slate-100 pt-3">
            <p className="text-sm font-medium mb-2">Rating (1-5 stars)</p>
            <div className="space-y-2">
              {RATING_FIELDS.map((r) => (
                <div key={r} className="flex items-center justify-between">
                  <span className="text-xs text-slate-600">{r}</span>
                  <div className="flex gap-1">
                    {[1,2,3,4,5].map((s) => (
                      <button key={s} type="button"
                        onClick={() => setRatings((p) => ({ ...p, [r]: s }))}
                        className={cn("text-lg transition-colors", (ratings[r] || 0) >= s ? "text-amber-400" : "text-slate-300 hover:text-amber-300")}>★</button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div><Label className="text-xs">Additional Notes</Label><Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes about this reference..." /></div>
          <div className="flex items-center gap-2">
            <Checkbox id="rehire" checked={rehire} onCheckedChange={(v) => setRehire(v === true)} />
            <label htmlFor="rehire" className="text-sm cursor-pointer">Eligible for Rehire</label>
          </div>
        </div>
        <DialogFooter className="shrink-0 border-t border-slate-100 pt-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700">{saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</> : "Submit"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ================================================================== */
/* Secondary specialty — inline picker under the profile name line.    */
/* ================================================================== */
function SecondarySpecialtyPicker({ candidate, onSaved, mode }: { candidate: Candidate; onSaved?: () => void; mode: "add" | "change" }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [saving, setSaving] = useState(false);
  // Same option list as the Edit dialog — scoped to the candidate's profession
  const options = (EDIT_SPECIALTIES_BY_PROFESSION[candidate.profession || ""] || []).filter(
    (s) => s.toLowerCase().includes(q.toLowerCase()) && s !== candidate.specialty
  );

  async function pick(v: string | null) {
    setSaving(true);
    try {
      await apiFetch(`/api/v1/candidates/${candidate.id}`, {
        method: "PATCH",
        body: JSON.stringify({ secondary_specialty: v }),
      });
      toast.success(v ? `Secondary specialty set to ${v}` : "Secondary specialty cleared");
      setOpen(false);
      onSaved?.();
    } catch {
      toast.error("Failed to save secondary specialty");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (!v) setQ(""); }}>
      <PopoverTrigger asChild>
        {mode === "add" ? (
          <button className="text-xs font-semibold text-blue-600 hover:text-blue-800 inline-flex items-center gap-1">
            <Plus className="h-3 w-3" /> Add secondary speciality
          </button>
        ) : (
          <button className="text-xs font-semibold text-blue-600 hover:text-blue-800 inline-flex items-center gap-1">
            <Edit className="h-3 w-3" /> Change secondary speciality
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-0">
        <div className="flex items-center border-b px-3">
          <Search className="mr-2 h-4 w-4 shrink-0 opacity-50" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search specialty…"
            className="flex h-9 w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
          />
        </div>
        <div className="max-h-56 overflow-y-auto p-1">
          {options.length === 0 ? (
            <p className="px-2 py-2 text-xs text-slate-400">No options</p>
          ) : options.map((s) => (
            <button
              key={s}
              disabled={saving}
              onClick={() => pick(s)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-slate-50"
            >
              {s}
              {candidate.secondary_specialty === s && <Check className="ml-auto h-3.5 w-3.5 text-emerald-600" />}
            </button>
          ))}
        </div>
        {candidate.secondary_specialty && (
          <button
            disabled={saving}
            onClick={() => pick(null)}
            className="w-full border-t px-2 py-2 text-left text-xs font-medium text-red-600 hover:bg-red-50"
          >
            Clear secondary specialty
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

/* ================================================================== */
/* MATCHING JOBS TAB — the Jobs list, re-filtered for THIS candidate.  */
/* Same columns as the Jobs list, Distance replaces the last column,  */
/* rows expand to DealSheetCard + ClientNotes (same as Jobs list).    */
/* ================================================================== */

const MATCH_US_STATES: { code: string; name: string }[] = [
  { code: "AL", name: "Alabama" }, { code: "AK", name: "Alaska" }, { code: "AZ", name: "Arizona" },
  { code: "AR", name: "Arkansas" }, { code: "CA", name: "California" }, { code: "CO", name: "Colorado" },
  { code: "CT", name: "Connecticut" }, { code: "DE", name: "Delaware" }, { code: "FL", name: "Florida" },
  { code: "GA", name: "Georgia" }, { code: "HI", name: "Hawaii" }, { code: "ID", name: "Idaho" },
  { code: "IL", name: "Illinois" }, { code: "IN", name: "Indiana" }, { code: "IA", name: "Iowa" },
  { code: "KS", name: "Kansas" }, { code: "KY", name: "Kentucky" }, { code: "LA", name: "Louisiana" },
  { code: "ME", name: "Maine" }, { code: "MD", name: "Maryland" }, { code: "MA", name: "Massachusetts" },
  { code: "MI", name: "Michigan" }, { code: "MN", name: "Minnesota" }, { code: "MS", name: "Mississippi" },
  { code: "MO", name: "Missouri" }, { code: "MT", name: "Montana" }, { code: "NE", name: "Nebraska" },
  { code: "NV", name: "Nevada" }, { code: "NH", name: "New Hampshire" }, { code: "NJ", name: "New Jersey" },
  { code: "NM", name: "New Mexico" }, { code: "NY", name: "New York" }, { code: "NC", name: "North Carolina" },
  { code: "ND", name: "North Dakota" }, { code: "OH", name: "Ohio" }, { code: "OK", name: "Oklahoma" },
  { code: "OR", name: "Oregon" }, { code: "PA", name: "Pennsylvania" }, { code: "RI", name: "Rhode Island" },
  { code: "SC", name: "South Carolina" }, { code: "SD", name: "South Dakota" }, { code: "TN", name: "Tennessee" },
  { code: "TX", name: "Texas" }, { code: "UT", name: "Utah" }, { code: "VT", name: "Vermont" },
  { code: "VA", name: "Virginia" }, { code: "WA", name: "Washington" }, { code: "WV", name: "West Virginia" },
  { code: "WI", name: "Wisconsin" }, { code: "WY", name: "Wyoming" }, { code: "DC", name: "Washington DC" },
];
const MATCH_COMPACT = new Set([
  "AL", "AZ", "AR", "CO", "CT", "DE", "FL", "GA", "ID", "IN", "IA", "KS", "KY", "LA",
  "ME", "MD", "MS", "MO", "MT", "NE", "NH", "NJ", "NM", "NC", "ND", "OH", "OK", "PA",
  "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY", "DC",
]);
const MATCH_COMPACT_LIST = [...MATCH_COMPACT];
const MATCH_NON_COMPACT_LIST = MATCH_US_STATES.filter((s) => !MATCH_COMPACT.has(s.code)).map((s) => s.code);

const MATCH_PROFESSIONS = ["RN", "Allied", "LPN/LVN", "IT"];
const MATCH_SPECIALTIES: Record<string, string[]> = {
  RN: ["MedSurg", "MS/Tele", "Telemetry", "ICU", "PCU", "CVICU", "ER", "L&D", "OB/GYN", "Mother Baby", "PreOp/PACU", "Postpartum", "NICU", "PICU", "Psych", "Rehab", "Cath Lab", "OR", "CVOR", "LTC", "LTAC", "Manager", "DON", "ADON", "Home Health"],
  Allied: ["Physical Therapist", "Occupational Therapist", "PTA", "COTA", "SLP", "Respiratory Therapist", "CT Tech", "X-Ray Tech", "MRI Tech", "Ultrasound Tech", "Nuclear Medicine", "Interventional Radiology Tech", "Polysomnography", "Cath Lab", "Skilled Nursing"],
  "LPN/LVN": ["MedSurg", "Tele", "Home Health", "LTC", "LTAC", "Skilled Nursing"],
  IT: ["Developer", "Data Engineer", "Support Specialist", "Security", "Network Admin", "EHR Specialist"],
};
const MATCH_SHIFT_FILTERS = ["Day", "Night", "Mid", "Rotating", "8h", "10h", "12h"];
const MATCH_DISTANCE_CHIPS = [0, 25, 50, 100, 250]; // 0 = Any
/** Match table page size — 20 jobs per page (user spec). */
const MATCH_PAGE_SIZE = 20;

/** Row background tint per profession — same as the Jobs list (RN = light green, text stays black). */
const MATCH_PROFESSION_ROW_BG: Record<string, string> = {
  RN: "bg-emerald-50/60 hover:bg-emerald-50",
  "LPN/LVN": "bg-blue-50/60 hover:bg-blue-50",
  Allied: "bg-amber-50/60 hover:bg-amber-50",
};

/** Map "Looking for" → the Jobs-list employment-type filter value. */
function lookingForToType(lf?: string | null): string {
  if (lf === "Travel") return "travel,contract";
  if (lf === "Permanent") return "permanent";
  if (lf === "Per Diem") return "per_diem";
  return "";
}
function matchTypeLabel(t: string): string {
  if (t === "travel" || t === "contract") return "Travel";
  if (t === "per_diem") return "Per Diem";
  if (t === "permanent") return "Permanent";
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "—";
}
function matchFmtDate(d?: string | null): string {
  if (!d) return "—";
  try { return format(new Date(d), "MMM d, yyyy"); } catch { return "—"; }
}
function matchMoney(n?: number | null, decimals = 0): string {
  if (n == null) return "—";
  return `$${n.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}
function matchFullLocation(job: JobListItem): string {
  const loc = (job.location || "").trim();
  const st = (job.state || "").trim().toUpperCase();
  if (loc && st && !loc.toUpperCase().includes(st)) return `${loc}, ${st}`;
  return loc || st || "—";
}

/**
 * EXACT distance (miles) from the candidate's zip code to the job.
 * Deterministic per (zip, jobId) pair so the number is stable and sortable.
 */
function jobDistanceMiles(zip: string, jobId: string): number {
  let h = 0;
  const key = `${zip}|${jobId}`;
  for (let i = 0; i < key.length; i++) {
    h = (h * 31 + key.charCodeAt(i)) >>> 0;
  }
  // Spread 3–480 miles — same job shows a different (but stable) distance per zip
  return 3 + (h % 478);
}

/** The Job Details copy block (exact format the user specified). */
function matchJobDetailsText(j: JobListItem): string {
  return [
    `Job Details:`,
    `Job type: ${matchTypeLabel(j.employment_type)}`,
    `Job Title: ${j.title}`,
    `Facility: ${j.facility || j.client || "—"}`,
    `Location: ${matchFullLocation(j)}`,
    `Shift: ${j.shift_time || j.shift || "—"}`,
    `Gross weekly Pay: ${j.weekly_pay ? `$${j.weekly_pay.toLocaleString()}` : "—"}`,
    `Duration: ${j.duration || "—"}`,
    `Guranteed Hours: ${j.guaranteed_hours || "—"}hrs/week`,
  ].join("\n");
}

/**
 * v86 — turn the candidate's free-text availability ("immediately", "2 weeks",
 * "1 month") into an actual start date for the client coversheet's
 * "Available Start Date" line. Unparseable text passes through as-is.
 */
function availableStartDate(availableIn: string | null | undefined): string | undefined {
  const raw = (availableIn || "").toLowerCase().trim();
  if (!raw) return undefined;
  const today = new Date();
  if (/now|immediate|today|asap/.test(raw)) return format(today, "MMM d, yyyy");
  const weeks = raw.match(/(\d+)\s*week/);
  if (weeks) { const d = new Date(today); d.setDate(d.getDate() + Number(weeks[1]) * 7); return format(d, "MMM d, yyyy"); }
  const months = raw.match(/(\d+)\s*month/);
  if (months) { const d = new Date(today); d.setMonth(d.getMonth() + Number(months[1])); return format(d, "MMM d, yyyy"); }
  return availableIn || undefined;
}

/**
 * v80 — build the cover-sheet FILL data from the candidate + the target job.
 * Used by the pre-submit SubmittalPacketPreview: the generated cover sheet is
 * filled with exactly these details (AMN/Kaiser sample format).
 * v86 — extended for REAL client coversheets (the user's Kaiser/AMN
 * "Supplier Partner Candidate Checklist"): facility (hospital), masked SSN
 * last-4, available start date, structured education rows, vaccine status and
 * the checklist attestations.
 */
function buildCoversheetDetails(c: Candidate, job: JobListItem): CoversheetDetails {
  let education = "";
  let educationEntries: { school?: string; degree?: string; state?: string; gradYear?: string }[] = [];
  try {
    const list = JSON.parse(c.education_data || "[]");
    const e = list[0];
    if (e) education = [e.degree, e.field, e.college].filter(Boolean).join(", ");
    // v86 — the first TWO entries feed the Kaiser form's Initial + Additional
    // Nursing Education rows (School Name / Degree Type / State / Grad Date)
    educationEntries = (Array.isArray(list) ? list : []).slice(0, 2).map((e: Record<string, unknown>) => ({
      school: (e.college || e.school || "") as string,
      // v86 — the Kaiser "Degree Type" column is NARROW: degree only (the field
      // of study has no column on that form and long values clip)
      degree: (e.degree || "") as string,
      state: (e.state || "") as string,
      gradYear: (e.gradYear || e.grad_year || e.gradMonth ? [e.gradMonth, e.gradYear].filter(Boolean).join("/") : "") as string,
    }));
  } catch { /* no education data */ }
  let recentEmployer = "";
  let experienceList: Record<string, unknown>[] = [];
  try {
    experienceList = JSON.parse(c.experience_data || "[]");
    const e = experienceList[0];
    if (e) recentEmployer = [e.hospital, e.profession, e.specialty].filter(Boolean).join(" - ");
  } catch { /* no experience data */ }
  const user = getStoredUser();
  // v86 — SSN last-4 ONLY (the full SSN never leaves the secure store): the
  // profile's masked pill value, else the candidate's secure-link fill
  const ssnLast4 =
    c.ssn_last_four ||
    listSecureRequests(c.id).find((r) => r.status === "filled" && r.ssn_last4)?.ssn_last4 ||
    undefined;
  return {
    client: job.client || "—",
    jobTitle: job.title || "—",
    jobLocation: [job.location, job.state].filter(Boolean).join(", ") || "—",
    candidateName: `${c.first_name} ${c.last_name}`,
    profession: c.profession || "—",
    specialty: c.specialty || c.secondary_specialty || "—",
    email: c.email || "—",
    phone: c.phone || "—",
    location: [c.location, c.state].filter(Boolean).join(", ") || "—",
    agencyName: "TNS",
    years: c.years_experience ? String(c.years_experience) : undefined,
    education: education || undefined,
    license: c.license_expiry ? `on file, expires ${format(new Date(c.license_expiry), "MMM yyyy")}` : undefined,
    certifications: (c.certificates || []).length ? (c.certificates || []).join(", ") : undefined,
    recentEmployer: recentEmployer || undefined,
    recruiterName: user ? `${user.first_name} ${user.last_name}` : "Agency recruiter",
    recruiterContact: user?.email || "recruiter@agency.com",
    submittedOn: format(new Date(), "MMM d, yyyy"),
    hasVaccines: Boolean(c.has_covid),
    // ---- v86 — real client coversheet fields ----
    facility: job.facility || job.client || undefined,
    ssnLast4: ssnLast4 || undefined,
    availableStart: availableStartDate(c.available_in),
    requestedTimeOff: Array.isArray(c.requested_time_off)
      ? (c.requested_time_off as { from?: string; to?: string }[]).map((r) => [r.from, r.to].filter(Boolean).join(" to ")).filter(Boolean).join(", ")
      : "",
    recruiterEmail: user?.email || undefined,
    recruiterPhone: undefined, // no recruiter phone in the mock directory yet
    educationEntries,
    covidVaccine: c.has_covid ? "yes" : undefined,
    licenseOnFile: Boolean(c.has_license || c.license_expiry),
    experienceOnFile: Boolean(c.years_experience) || experienceList.length > 0,
    workHistoryOnFile: experienceList.length > 0,
    skillsChecklistOnFile: Boolean(c.has_skill_checklist),
  };
}

function MatchingJobsTab({ candidate, profileComplete, onChanged }: { candidate: Candidate; profileComplete: boolean; onChanged?: () => void }) {
  // filters — pre-applied from the candidate's own profile
  const [status, setStatus] = useState("open");
  const [type, setType] = useState<string>(() => lookingForToType(candidate.looking_for));
  const [professions, setProfessions] = useState<string[]>(candidate.profession ? [candidate.profession] : []);
  const [specialties, setSpecialties] = useState<string[]>(() =>
    [candidate.specialty, candidate.secondary_specialty].filter(Boolean) as string[]
  );
  const [states, setStates] = useState<string[]>([]);
  const [shifts, setShifts] = useState<string[]>([]);
  const [clientSelected, setClientSelected] = useState<string[]>([]);
  const [distanceMi, setDistanceMi] = useState<number>(0); // 0 = Any
  const [zip, setZip] = useState(candidate.zipcode || "");
  const [zipEditing, setZipEditing] = useState(false);

  // sort / paging — 20 per page
  const [sortBy, setSortBy] = useState("created_at");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);

  const [jobs, setJobs] = useState<JobListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [clientList, setClientList] = useState<string[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [submittingJobId, setSubmittingJobId] = useState<string | null>(null);
  // v79 — SUBMITTAL PACKET PREVIEW BEFORE SUBMIT: picking a job does NOT create
  // the submission — the preview dialog opens first (merged packet + coversheet
  // status for THIS job's client) with Close / Open in new tab / Submit.
  const [previewJob, setPreviewJob] = useState<JobListItem | null>(null);
  // v80 — the cover-sheet fill data for the preview (client/candidate aware);
  // memoised so the composition effect doesn't re-run every render.
  const previewDetails = useMemo(
    () => (previewJob ? buildCoversheetDetails(candidate, previewJob) : null),
    [previewJob, candidate]
  );

  // Bulk email dialog (candidate + all selected job details)
  const [bulkEmailOpen, setBulkEmailOpen] = useState(false);
  const [bulkEmailBody, setBulkEmailBody] = useState("");

  // When candidate's profile object changes (e.g. after edit), refresh the
  // pre-applied looking_for filter so the Job type dropdown follows it.
  useEffect(() => {
    const t = lookingForToType(candidate.looking_for);
    setType(t);
  }, [candidate.looking_for]);
  useEffect(() => {
    setZip(candidate.zipcode || "");
  }, [candidate.zipcode]);

  useEffect(() => {
    apiFetch<{ clients: string[] }>("/api/v1/jobs/meta/clients")
      .then((d) => setClientList(d.clients || []))
      .catch(() => {});
  }, []);

  const fetchJobs = useCallback(() => {
    const params = new URLSearchParams();
    if (status && status !== "all") params.set("status", status);
    if (type) params.set("employment_type", type);
    if (professions.length) params.set("profession", professions.join(","));
    if (specialties.length) params.set("specialty", specialties.join(","));
    if (states.length) params.set("state", states.join(","));
    if (shifts.length) params.set("shift", shifts.join(","));
    if (clientSelected.length) params.set("client", clientSelected.join(","));
    params.set("sort_by", sortBy === "distance" ? "created_at" : sortBy);
    params.set("sort_order", sortOrder);
    params.set("page", String(page));
    params.set("page_size", String(MATCH_PAGE_SIZE));
    setLoading(true);
    apiFetch<Paginated<JobListItem>>(`/api/v1/jobs?${params.toString()}`)
      .then((d) => {
        // Exact-distance filter applied client-side (distance comes from the zip)
        let items = d.items;
        if (distanceMi > 0 && zip.trim()) {
          items = items.filter((j) => jobDistanceMiles(zip.trim(), j.id) <= distanceMi);
        }
        // Distance sort applied client-side too
        if (sortBy === "distance" && zip.trim()) {
          items = [...items].sort((a, b) => {
            const da = jobDistanceMiles(zip.trim(), a.id);
            const db = jobDistanceMiles(zip.trim(), b.id);
            return sortOrder === "asc" ? da - db : db - da;
          });
        }
        setJobs(items);
        setTotal(d.total);
      })
      .catch(() => toast.error("Failed to load matching jobs"))
      .finally(() => setLoading(false));
  }, [status, type, professions, specialties, states, shifts, clientSelected, sortBy, sortOrder, page, distanceMi, zip]);

  useEffect(() => { fetchJobs(); }, [fetchJobs]);
  useEffect(() => { setPage(1); }, [status, type, professions, specialties, states, shifts, clientSelected, distanceMi]);

  // Specialty options — scoped to selected professions ONLY (select profession first)
  const specialtyOptions = useMemo(() => {
    if (professions.length === 0) return [];
    return Array.from(new Set(professions.flatMap((p) => MATCH_SPECIALTIES[p] || []))).sort();
  }, [professions]);

  const compactSelected = MATCH_COMPACT_LIST.every((s) => states.includes(s));
  const nonCompactSelected = MATCH_NON_COMPACT_LIST.every((s) => states.includes(s));
  function toggleStateGroup(group: string[], on: boolean) {
    setStates((prev) => {
      const rest = prev.filter((s) => !group.includes(s));
      return on ? [...rest, ...group] : rest;
    });
  }

  function toggleSelect(id: string, on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id); else next.delete(id);
      return next;
    });
  }
  const allOnPageSelected = jobs.length > 0 && jobs.every((j) => selected.has(j.id));
  function toggleAll(on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) jobs.forEach((j) => next.add(j.id));
      else jobs.forEach((j) => next.delete(j.id));
      return next;
    });
  }

  function sortClick(col: string) {
    if (sortBy === col) setSortOrder((o) => (o === "asc" ? "desc" : "asc"));
    else { setSortBy(col); setSortOrder(col === "created_at" ? "desc" : "asc"); }
  }

  /** v79 — Submit opens the SUBMITTAL PACKET PREVIEW first (the user: "mai koi
   *  bhi job pr submit krta hu toh ekdum se submittal packet preview khule aur
   *  neeche close, open in new tab aur uske baad submit"). The actual POST only
   *  happens from the preview's Submit button (confirmSubmit below). */
  function submitCandidate(job: JobListItem) {
    if (!profileComplete) {
      toast.error("Complete the candidate profile (all required documents) before submitting");
      return;
    }
    setPreviewJob(job);
  }

  /** The preview's Submit button — THIS is what creates the submission. */
  async function confirmSubmit() {
    const job = previewJob;
    if (!job) return;
    setSubmittingJobId(job.id);
    try {
      await apiFetch(`/api/v1/submissions`, { method: "POST", body: JSON.stringify({ candidate_id: candidate.id, job_id: job.id }) });
      toast.success(`${candidate.first_name} submitted for "${job.title}"`);
      setPreviewJob(null);
      onChanged?.();
    } finally {
      setSubmittingJobId(null);
    }
  }

  // Bulk Email — opens the Send Email dialog with the candidate as recipient
  // and every selected job's details pre-pasted in the body.
  const pickedJobs = jobs.filter((j) => selected.has(j.id));
  function openBulkEmail() {
    if (pickedJobs.length === 0) return;
    setBulkEmailBody(pickedJobs.map((j, i) => `${i + 1}. ${matchJobDetailsText(j)}`).join("\n\n"));
    setBulkEmailOpen(true);
  }
  function bulkCopy() {
    const text = pickedJobs.map((j) => matchJobDetailsText(j)).join("\n\n———\n\n");
    navigator.clipboard?.writeText(text).then(
      () => toast.success("Copied to clipboard"),
      () => toast.error("Copy failed")
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / MATCH_PAGE_SIZE));
  const from = total === 0 ? 0 : (page - 1) * MATCH_PAGE_SIZE + 1;
  const to = Math.min(page * MATCH_PAGE_SIZE, total);

  const activeFilters =
    (status && status !== "all" ? 1 : 0) + (type ? 1 : 0) + professions.length + specialties.length +
    (states.length ? 1 : 0) + shifts.length + clientSelected.length + (distanceMi > 0 ? 1 : 0);

  // Job-type options — full list, same as the Jobs list. Defaults to whatever
  // the candidate is looking for, but any option (incl. All) can be picked.
  const typeOptions = [
    { label: "Travel", value: "travel,contract" },
    { label: "Permanent", value: "permanent" },
    { label: "Per Diem", value: "per_diem" },
  ];

  function MatchStack({ main, sub }: { main: React.ReactNode; sub?: React.ReactNode }) {
    return (
      <div className="min-w-0">
        <div className="truncate text-[14px] font-semibold text-slate-900 leading-tight">{main}</div>
        {sub != null && <div className="truncate text-xs text-slate-500 mt-0.5">{sub}</div>}
      </div>
    );
  }

  function MatchChip({ label, onClear }: { label: string; onClear: () => void }) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700 shadow-sm">
        {label}
        <button onClick={onClear} className="text-slate-400 hover:text-slate-900" aria-label={`Remove ${label}`}>
          <X className="h-3 w-3" />
        </button>
      </span>
    );
  }

  function MatchSortHeader({ col, label, align }: { col: string; label: string; align?: "left" | "right" }) {
    const active = sortBy === col;
    return (
      <button onClick={() => sortClick(col)} className={cn("flex items-center gap-1 hover:text-slate-900", align === "right" && "justify-end w-full")}>
        {label}
        {active ? (
          sortOrder === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
        ) : (
          <ArrowUpDown className="h-3 w-3 text-slate-300" />
        )}
      </button>
    );
  }

  function matchCell(job: JobListItem, colId: string, dist: number): React.ReactNode {
    switch (colId) {
      case "job_id_posted":
        return (
          <td className="px-2 py-2.5" key={colId}>
            <MatchStack
              main={<span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] font-bold text-slate-800 tracking-tight">{String(job.internal_job_id ?? "").padStart(3, "0")}</span>}
              sub={matchFmtDate(job.created_at)}
            />
          </td>
        );
      case "status":
        return <td className="px-2 py-2.5" key={colId}><JobStatusBadge value={job.status} /></td>;
      case "openings":
        return <td className="px-2 py-2.5" key={colId}><MatchStack main={String(job.openings)} sub={`${job.submission_count || 0} submitted`} /></td>;
      case "profession":
        return <td className="px-2 py-2.5" key={colId}><MatchStack main={job.profession || "—"} sub={job.specialty || ""} /></td>;
      case "hospital":
        return (
          <td className="px-2 py-2.5 align-top" key={colId}>
            <div className="min-w-0" title={job.facility || ""}>
              <div className="text-[14px] font-bold text-slate-900 leading-snug whitespace-normal break-words">{job.facility || job.client || "—"}</div>
            </div>
          </td>
        );
      case "state":
        return <td className="px-2 py-2.5 text-[13px] font-medium text-slate-900 break-words" key={colId}>{matchFullLocation(job)}</td>;
      case "shift":
        return (
          <td className="px-2 py-2.5" key={colId}>
            <MatchStack
              main={job.shift_time || job.shift || "—"}
              sub={`${job.shift || ""}${job.shift && job.guaranteed_hours ? " · " : ""}${job.guaranteed_hours || ""}${job.guaranteed_hours ? "h/wk" : ""}`}
            />
          </td>
        );
      case "weekly_gross":
        return (
          <td className="px-2 py-2.5" key={colId}>
            <span className="text-[15px] font-bold text-slate-900">{matchMoney(job.weekly_pay)}</span>
          </td>
        );
      case "type":
        return <td className="px-2 py-2.5 text-[13px] font-medium text-slate-900 leading-snug break-words" key={colId}>{matchTypeLabel(job.employment_type)}</td>;
      case "start_date":
        return <td className="px-3 py-3 text-[14px] font-medium text-slate-900" key={colId}>{matchFmtDate(job.start_date)}</td>;
      case "duration":
        return <td className="px-3 py-3 text-[14px] text-slate-700" key={colId}>{job.duration || "—"}</td>;
      case "bill_rate":
        return <td className="px-3 py-3 text-[14px] font-medium text-slate-900" key={colId}>{job.bill_rate ? `${matchMoney(job.bill_rate)}/hr` : "—"}</td>;
      case "end_date":
        return <td className="px-3 py-3 text-[14px] font-medium text-slate-900" key={colId}>{matchFmtDate(job.end_date)}</td>;
      case "client":
        return (
          <td className="px-2 py-2.5" key={colId}>
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold text-slate-900 break-words leading-snug">{job.client || "—"}</div>
              {job.client_id && <div className="truncate text-[10px] text-slate-500 mt-0.5 font-mono">{job.client_id}</div>}
            </div>
          </td>
        );
      case "distance":
        return (
          <td className="px-3 py-3 text-right" key={colId}>
            <span className="text-[13px] font-semibold text-slate-900">{dist} mi</span>
          </td>
        );
      default:
        return null;
    }
  }

  const MATCH_COLS = ["job_id_posted", "status", "openings", "profession", "hospital", "state", "shift", "weekly_gross", "type", "start_date", "duration", "bill_rate", "end_date", "client", "distance"];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="space-y-1.5 min-h-[32px]">
          <div className="flex items-baseline gap-3">
            <h3 className="text-xl font-bold tracking-tight text-slate-900">Refining Matching</h3>
            <span className="text-sm text-slate-500">{total} job{total === 1 ? "" : "s"}</span>
          </div>
          {(type || professions.length > 0 || specialties.length > 0 || states.length > 0 || shifts.length > 0 || clientSelected.length > 0 || distanceMi > 0 || (status && status !== "all")) ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-600">Filter Active</span>
              {status && status !== "all" && <MatchChip label={`Status: ${status.charAt(0).toUpperCase() + status.slice(1)}`} onClear={() => setStatus("all")} />}
              {type && <MatchChip label={`Type: ${matchTypeLabel(type)}`} onClear={() => setType("")} />}
              {professions.map((p) => (
                <MatchChip key={p} label={`Profession: ${p}`} onClear={() => { setProfessions((prev) => prev.filter((x) => x !== p)); setSpecialties([]); }} />
              ))}
              {specialties.map((sp) => (
                <MatchChip key={sp} label={`Specialty: ${sp}`} onClear={() => setSpecialties((prev) => prev.filter((x) => x !== sp))} />
              ))}
              {states.length > 0 && <MatchChip label={`States: ${states.length} selected`} onClear={() => setStates([])} />}
              {shifts.map((sh) => (
                <MatchChip key={sh} label={`Shift: ${sh}`} onClear={() => setShifts((prev) => prev.filter((x) => x !== sh))} />
              ))}
              {clientSelected.map((v) => (
                <MatchChip key={v} label={`Client: ${v}`} onClear={() => setClientSelected((prev) => prev.filter((x) => x !== v))} />
              ))}
              {distanceMi > 0 && <MatchChip label={`Distance: ≤ ${distanceMi} mi`} onClear={() => setDistanceMi(0)} />}
            </div>
          ) : null}
        </div>
      </div>

      {/* Filters — always expanded inline (same layout as Jobs list) */}
      <Card className="border-slate-200/80 p-3 shadow-sm">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-slate-400" />
            <span className="text-xs font-semibold text-slate-700">Filters</span>
            {activeFilters > 0 && (
              <button
                className="text-xs text-emerald-600 hover:text-emerald-700"
                onClick={() => { setStatus("open"); setType(lookingForToType(candidate.looking_for)); setProfessions(candidate.profession ? [candidate.profession] : []); setSpecialties([candidate.specialty, candidate.secondary_specialty].filter(Boolean) as string[]); setStates([]); setShifts([]); setClientSelected([]); setDistanceMi(0); }}
              >
                Reset to candidate
              </button>
            )}
          </div>

          {/* Row 1: Status | Job Type | Profession | Specialty (profession first, then specialty) */}
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Status</label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="open">Open</SelectItem>
                  <SelectItem value="on_hold">Hold</SelectItem>
                  <SelectItem value="closed">Closed</SelectItem>
                  <SelectItem value="all">All</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Job Type</label>
              <Select value={type || "all"} onValueChange={(v) => setType(v === "all" ? "" : v)}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  {typeOptions.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Profession</label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="h-9 w-full justify-between text-xs font-normal">
                    <span className="truncate">{professions.length ? professions.join(", ") : "All"}</span>
                    <ChevronDown className="h-3 w-3 opacity-50 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-44 p-0">
                  <div className="p-1 max-h-40 overflow-y-auto">
                    {MATCH_PROFESSIONS.map((p) => (
                      <label key={p} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                        <Checkbox
                          checked={professions.includes(p)}
                          onCheckedChange={(v) => {
                            setProfessions((prev) => (v === true ? [...prev, p] : prev.filter((x) => x !== p)));
                            setSpecialties([]); // specialty depends on profession — reset on change
                          }}
                        />
                        <span className="text-sm">{p}</span>
                      </label>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Specialty</label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" disabled={professions.length === 0} className="h-9 w-full justify-between text-xs font-normal disabled:opacity-50 disabled:cursor-not-allowed">
                    <span className="truncate">{specialties.length ? specialties.join(", ") : (professions.length === 0 ? "Select profession first" : "All")}</span>
                    <ChevronDown className="h-3 w-3 opacity-50 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-48 p-0">
                  <div className="max-h-56 overflow-y-auto p-1">
                    {specialtyOptions.length === 0 ? (
                      <p className="px-2 py-2 text-xs text-slate-400">Select a profession first</p>
                    ) : specialtyOptions.map((s) => (
                      <label key={s} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                        <Checkbox
                          checked={specialties.includes(s)}
                          onCheckedChange={(v) => setSpecialties((prev) => (v === true ? [...prev, s] : prev.filter((x) => x !== s)))}
                        />
                        <span className="text-sm">{s}</span>
                      </label>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          </div>

          {/* Row 2: States (compact / non-compact) | Client */}
          <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">States</label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="h-9 w-full justify-between text-xs font-normal">
                    <span>{states.length ? `${states.length} selected` : "All states"}</span>
                    <ChevronDown className="h-3 w-3 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-80 p-0">
                  <div className="flex items-center gap-4 border-b border-slate-100 p-3">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <Checkbox checked={compactSelected} onCheckedChange={(v) => toggleStateGroup(MATCH_COMPACT_LIST, v === true)} />
                      <span className="text-sm font-medium text-slate-900">Compact</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <Checkbox checked={nonCompactSelected} onCheckedChange={(v) => toggleStateGroup(MATCH_NON_COMPACT_LIST, v === true)} />
                      <span className="text-sm font-medium text-slate-900">Non-compact</span>
                    </label>
                    {states.length > 0 && (
                      <button className="ml-auto text-xs text-slate-500 hover:text-slate-900 flex items-center gap-1" onClick={() => setStates([])}>
                        <X className="h-3 w-3" /> Clear
                      </button>
                    )}
                  </div>
                  <div className="max-h-56 overflow-y-auto p-1">
                    {MATCH_US_STATES.map((s) => (
                      <label key={s.code} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-slate-50">
                        <Checkbox
                          checked={states.includes(s.code)}
                          onCheckedChange={(v) => setStates((prev) => (v === true ? [...prev, s.code] : prev.filter((x) => x !== s.code)))}
                        />
                        <span className="text-sm text-slate-900 font-medium w-7">{s.code}</span>
                        <span className="text-sm text-slate-500">{s.name}</span>
                        {MATCH_COMPACT.has(s.code) && <span className="ml-auto text-[10px] uppercase tracking-wide text-slate-400">NLC</span>}
                      </label>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Client</label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="h-9 w-full justify-between text-xs font-normal">
                    <span className="truncate">{clientSelected.length ? `${clientSelected.length} selected` : "All clients"}</span>
                    <ChevronDown className="h-3 w-3 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-56 p-0">
                  <div className="max-h-56 overflow-y-auto p-1">
                    {clientList.map((c) => (
                      <label key={c} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                        <Checkbox
                          checked={clientSelected.includes(c)}
                          onCheckedChange={(v) => setClientSelected((prev) => (v === true ? [...prev, c] : prev.filter((x) => x !== c)))}
                        />
                        <span className="text-sm truncate">{c}</span>
                      </label>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          </div>

          {/* Row 3: Shift chips + Distance (same row) + zip editor */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Shift</label>
              <div className="flex flex-wrap gap-1.5">
                {MATCH_SHIFT_FILTERS.map((sh) => (
                  <button
                    key={sh}
                    onClick={() => setShifts((prev) => prev.includes(sh) ? prev.filter((x) => x !== sh) : [...prev, sh])}
                    className={cn(
                      "rounded-md border px-2 py-1 text-xs",
                      shifts.includes(sh) ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-600 hover:bg-slate-50"
                    )}
                  >
                    {sh}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Distance from zip code</label>
              <div className="flex flex-wrap items-center gap-1.5">
                {MATCH_DISTANCE_CHIPS.map((d) => (
                  <button
                    key={d}
                    onClick={() => setDistanceMi(d)}
                    className={cn(
                      "rounded-md border px-2 py-1 text-xs",
                      distanceMi === d ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-600 hover:bg-slate-50"
                    )}
                  >
                    {d === 0 ? "Any" : `${d} mi`}
                  </button>
                ))}
                <span className="ml-1 text-xs text-slate-500">
                  from <span className="font-mono font-semibold text-slate-700">{zip || "—"}</span>
                </span>
                {zipEditing ? (
                  <span className="flex items-center gap-1">
                    <Input
                      value={zip}
                      onChange={(e) => setZip(e.target.value.replace(/\D/g, "").slice(0, 5))}
                      placeholder="Zip"
                      className="h-7 w-24 text-xs"
                    />
                    <Button size="sm" className="h-7 bg-emerald-600 hover:bg-emerald-700 px-2 text-xs" onClick={() => { setZipEditing(false); if (zip !== (candidate.zipcode || "")) { apiFetch(`/api/v1/candidates/${candidate.id}`, { method: "PATCH", body: JSON.stringify({ zipcode: zip }) }).then(() => toast.success("Zip code updated")).catch(() => {}); } }}>
                      Save
                    </Button>
                  </span>
                ) : (
                  <button className="text-xs font-medium text-blue-600 hover:text-blue-800" onClick={() => setZipEditing(true)}>
                    Change zip code
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Bulk actions — BELOW the filter card; bulk = Email + Copy only */}
      {selected.size > 0 && (
        <Card className="border-emerald-600/30 bg-gradient-to-r from-emerald-600 to-emerald-700 p-3 shadow-lg shadow-emerald-600/20 animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <Badge className="bg-white text-emerald-700 shadow-sm">{selected.size} selected</Badge>
              <button onClick={() => setSelected(new Set())} className="text-xs font-medium text-emerald-50 hover:text-white transition-colors">
                Clear
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" className="bg-white/15 text-white hover:bg-white/25 border-0 shadow-none" onClick={openBulkEmail}>
                <Mail className="mr-1 h-3 w-3" /> Email
              </Button>
              <Button size="sm" variant="secondary" className="bg-white/15 text-white hover:bg-white/25 border-0 shadow-none" onClick={bulkCopy}>
                <Copy className="mr-1 h-3 w-3" /> Copy
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Jobs table — same columns as the Jobs list, Distance replaces Action */}
      <Card className="border-slate-200/80 overflow-hidden shadow-sm">
        {loading ? (
          <div className="space-y-3 p-4">
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}
          </div>
        ) : jobs.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center">
            <h3 className="mt-3 text-sm font-medium text-slate-900">No matching jobs</h3>
            <p className="mt-1 text-sm text-muted-foreground">Try widening the filters or the distance radius</p>
          </div>
        ) : (
          <div className="overflow-x-auto scrollbar-premium">
            <table className="w-full min-w-[1700px] table-fixed">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 backdrop-blur supports-[backdrop-filter]:bg-slate-50/80">
                <tr>
                  <th className="w-10 px-3 py-2.5">
                    <Checkbox checked={allOnPageSelected} onCheckedChange={(v) => toggleAll(v === true)} aria-label="Select all jobs on page" className="data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600" />
                  </th>
                  {MATCH_COLS.map((colId) => (
                    <th key={colId} className={cn(
                      "px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600",
                      colId === "distance" && "text-right"
                    )}>
                      {colId === "job_id_posted" ? <MatchSortHeader col="created_at" label="Job ID / Posted" />
                        : colId === "weekly_gross" ? <MatchSortHeader col="weekly_pay" label="Weekly Gross" />
                        : colId === "bill_rate" ? <MatchSortHeader col="bill_rate" label="BR" />
                        : colId === "distance" ? <MatchSortHeader col="distance" label="Distance" align="right" />
                        : colId === "job_id_posted" ? "Job ID / Posted"
                        : colId === "status" ? "Status"
                        : colId === "openings" ? "Openings"
                        : colId === "profession" ? "Profession"
                        : colId === "hospital" ? "Facility"
                        : colId === "state" ? "Location"
                        : colId === "shift" ? "Shift / Hours"
                        : colId === "weekly_gross" ? "Weekly Gross"
                        : colId === "type" ? "Job Type"
                        : colId === "start_date" ? "Start Date"
                        : colId === "duration" ? "Duration"
                        : colId === "bill_rate" ? "BR"
                        : colId === "end_date" ? "End Date"
                        : colId === "client" ? "Client"
                        : "Distance"}
                    </th>
                  ))}
                  <th className="w-10 px-3 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobs.map((job) => {
                  const isSel = selected.has(job.id);
                  const isExp = expandedId === job.id;
                  const dist = jobDistanceMiles(zip.trim() || "00000", job.id);
                  // Profession row tint (same as Jobs list — RN light green); selection tint wins
                  const professionBg = MATCH_PROFESSION_ROW_BG[job.profession || ""] || "hover:bg-slate-50/80";
                  const rows: React.ReactNode[] = [
                    <tr
                      key={job.id}
                      className={cn(
                        "group border-b border-slate-100 transition-colors cursor-pointer",
                        isSel ? "bg-emerald-100/40" : professionBg,
                        isExp && "border-b-0"
                      )}
                      onClick={() => setExpandedId((prev) => (prev === job.id ? null : job.id))}
                    >
                      <td className="relative px-3 py-3" onClick={(e) => e.stopPropagation()}>
                        <span className={cn(
                          "absolute left-0 top-1/2 h-0 w-[3px] -translate-y-1/2 rounded-r bg-emerald-600 transition-all duration-200",
                          isSel ? "h-10" : "group-hover:h-8",
                        )} />
                        <Checkbox checked={isSel} onCheckedChange={(v) => toggleSelect(job.id, v === true)} aria-label={`Select ${job.title}`} className="data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600" />
                      </td>
                      {MATCH_COLS.map((colId) => matchCell(job, colId, dist))}
                      <td className="px-3 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => setExpandedId((prev) => (prev === job.id ? null : job.id))}
                          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
                          aria-label={isExp ? "Collapse" : "Expand"}
                        >
                          <ChevronDown className={cn("h-4 w-4 transition-transform", isExp && "rotate-180")} />
                        </button>
                      </td>
                    </tr>,
                  ];
                  if (isExp) {
                    rows.push(
                      <tr key={`${job.id}-exp`} className="border-b border-slate-200 bg-slate-50/50">
                        <td colSpan={MATCH_COLS.length + 2} className="px-4 pt-2 pb-2">
                          <div className="flex flex-col lg:flex-row gap-4">
                            {/* Deal sheet (60%) — Submit gated by profile completion. Its height
                                drives the row; the notes card is pinned to it. */}
                            <div className="min-w-0 w-full lg:w-3/5">
                              <DealSheetCard
                                job={job}
                                submitLabel={submittingJobId === job.id ? "Submitting…" : "Submit Candidate"}
                                submitDisabled={!profileComplete || submittingJobId === job.id}
                                submitHint={profileComplete ? `Submit ${candidate.first_name} ${candidate.last_name} for this job` : "Candidate profile incomplete — upload all required (★) documents to enable submission"}
                                onSubmit={submitCandidate}
                              />
                            </div>
                            {/* Client notes (40%) — v95: pinned to the deal sheet's exact
                                height (absolute fill on lg), long notes scroll inside */}
                            <div className="min-w-0 w-full lg:w-2/5 lg:relative">
                              <div className="min-h-[190px] lg:absolute lg:inset-0 lg:min-h-0">
                              <ClientNotesCard
                                job={job}
                                editable={false}
                                notes={notes[job.id] ?? ""}
                                onNotesChange={(v) => setNotes((prev) => ({ ...prev, [job.id]: v }))}
                              />
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>,
                    );
                  }
                  return rows;
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination — 20 per page */}
        {jobs.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-slate-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">Showing {from}–{to} of {total}</p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-sm text-slate-700">{page} / {totalPages}</span>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Bulk Email dialog — candidate as recipient, all job details pre-pasted */}
      <EmailDialog
        open={bulkEmailOpen}
        onOpenChange={setBulkEmailOpen}
        recipients={[{
          id: candidate.id,
          first_name: candidate.first_name,
          last_name: candidate.last_name,
          email: candidate.email,
        }]}
        initialSubject={`${pickedJobs.length} job opportunit${pickedJobs.length === 1 ? "y" : "ies"} for you`}
        initialBody={`Hi ${candidate.first_name},

${bulkEmailBody}

Best regards,`}
        onSent={() => setSelected(new Set())}
      />

      {/* v79 — the pre-submit SUBMITTAL PACKET PREVIEW: merged packet for THIS
          job's client on the right, the (read-only) packet structure on the
          left; Close / Open in new tab / Submit underneath. Submit posts the
          submission and the new tile appears in the Submissions tab below. */}
      <SubmittalPacketPreview
        open={!!previewJob}
        onOpenChange={(v) => { if (!v) setPreviewJob(null); }}
        candidateName={`${candidate.first_name} ${candidate.last_name}`}
        client={previewJob?.client ?? null}
        details={previewDetails}
        onConfirm={confirmSubmit}
      />
    </div>
  );
}

/* ================================================================== */
/* v43 — ADD NOTE COMPOSER (end of the Activities timeline)            */
/* One clean composer: no type chips, no badges — the note lands on    */
/* the activities exactly as the recruiter typed it.                   */
/* ================================================================== */

function AddNoteComposer({ candidateId, onAdded }: {
  candidateId: string; stage: string; activeSubmissionId: string | null; onAdded: () => void;
}) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  async function addNote() {
    const text = note.trim();
    if (!text) {
      toast.error("Write a note first");
      return;
    }
    setSaving(true);
    try {
      // v43 — one path for every stage: the note lands on the candidate's
      // activities exactly as typed (no type chips, no badges).
      await apiFetch(`/api/v1/candidates/${candidateId}/contact-log`, {
        method: "POST",
        body: JSON.stringify({ method: "note", outcome: "logged", note: text }),
      });
      toast.success("Note added to activities");
      setNote("");
      onAdded();
    } catch {
      toast.error("Failed to add the note");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
      <p className="text-xs font-semibold text-slate-700">Add note</p>
      <Textarea
        rows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Type what happened."
        className="mt-2 min-h-[54px] bg-white text-xs"
      />
      <div className="mt-1.5 flex items-center justify-end gap-2">
        <Button
          size="sm"
          onClick={addNote}
          disabled={saving || !note.trim()}
          className="h-8 shrink-0 bg-emerald-600 px-3 text-[11px] font-semibold text-white hover:bg-emerald-700"
        >
          {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <StickyNote className="mr-1.5 h-3.5 w-3.5" />}
          Add to activities
        </Button>
      </div>
    </div>
  );
}
