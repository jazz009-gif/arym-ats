/**
 * v104 — ARYM JOB FIELD MAP (pure — the ONE shared mapping layer)
 *
 * Single source of truth for spreadsheet/file → job-field mapping. Used by:
 *   - jobs-excel.ts        (the Add-Job / Excel-upload dialog + preview)
 *   - ingestion-sandbox.ts (the sandbox ingestion pipeline: File/Feed,
 *                          email attachments, API test imports)
 *   - mock-db.ts           (server-side wiring of the pipeline)
 *
 * The mapping targets are EXACTLY the variables of the job list (nothing
 * invented, nothing missing): Job ID · Status · Openings · Profession +
 * Speciality (the job title) · Speciality · Facility name · Location ·
 * State · City · Zip code · Shift · Guaranteed hours · BR · OT rate ·
 * Holidays · On Call · Call Back · Start date · End date · Duration ·
 * Client · Client notes.
 *
 * The sheet's Client-ID column becomes the JOB ID; Client is the client
 * name only; Client notes ride with the job.
 *
 * AI POLICY (§3): the suggestion layer is DETERMINISTIC (alias dictionary +
 * value-shape heuristics). It is wrapped by a clean interface that can later
 * call a real AI provider — in the sandbox the "AI" mode returns the same
 * deterministic suggestions flagged as mock, and a DISABLED/failed AI never
 * blocks a saved mapping or a manual mapping.
 */

/* ------------------------------------------------------------------ */
/* US states — "Minnesota" → "MN"                                      */
/* ------------------------------------------------------------------ */

export const US_STATES: { code: string; name: string }[] = [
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

/* ------------------------------------------------------------------ */
/* Field alias dictionary — header (normalized) → job field            */
/* ------------------------------------------------------------------ */

export const EXCEL_FIELD_ALIASES: Record<string, string[]> = {
  // the client's own ID for the job order — becomes the job's Job ID
  job_id: ["jobid", "jobids", "jobno", "jobnumber", "jobnumberid", "clientid", "clientcode", "clientnumber", "clientref", "clientjobid", "vmsid", "vendorid", "requisitionid", "reqid", "req", "reqno", "reqnum", "reqnumber", "positionid", "positionnumber", "mrfid", "jobreference", "jobref", "ref", "reference", "orderid", "joborderid", "externaljobid"],
  // v109 — a STANDALONE Job Title column (the owner's sheets may carry the
  // finished title instead of a Profession/Speciality pair)
  job_title: ["jobtitle", "jobtitles", "title", "jobname", "postingtitle", "positiontitle"],
  // a combined "name" column — maps to the Profession + Speciality pair.
  // v109 — the STANDALONE Profession column is its own variable now (it no
  // longer merges into the combined field); the pair still wins when the
  // sheet holds "RN - ICU" in one cell.
  profession_specialty: ["professionandspecialty", "professionspecialty", "professionspeciality", "profspeciality", "profspec", "position", "rolename", "role", "vacancy"],
  // v109 — Profession ALONE (the owner asked for it as a separate variable)
  profession: ["profession", "proffession", "discipline", "clinicaldiscipline", "licensure"],
  specialty: ["specialty", "speciality", "unit", "nurseunit", "department", "dept", "specialtyarea", "clinicalunit", "clinicalspecially", "clinicalspecialty"],
  facility: ["facility", "facilityname", "hospital", "hospitalname", "sitename", "account", "accountname", "clinic", "building", "facilityname1"],
  // v109 — the CLIENT variable is GONE from the mapping (no Client column in
  // the job feed or Excel): the client is ALWAYS the client whose page the
  // file is uploaded from — a sheet's client column is ignored on purpose.
  location: ["location", "joblocation", "worklocation", "fulllocation"],
  city: ["city", "cityname", "workcity"],
  state: ["state", "statecode", "workstate", "statename"],
  zipcode: ["zipcode", "zip", "zipcodes", "postalcode", "postal"],
  shift_time: ["shifttime", "shift", "shifts", "shiftdescription", "shifttiming", "shifthours", "schedulename", "shifttype"],
  guaranteed_hours: ["guaranteedhours", "guaranteedhrs", "guaranteedhour", "ghrs", "gh", "hours", "weeklyhours", "hrsperweek", "hoursperweek", "hoursweek"],
  bill_rate: ["billrate", "billrates", "br", "rate", "payrate", "billpay", "hourlyrate", "rateperhour", "billpayrate", "weeklypay"],
  ot_rate: ["otrate", "ot", "otr", "overtimerate", "otpay", "otpayrate", "otbillrate"],
  holidays: ["holidays", "holiday", "holidaypolicy", "holidayspolicy", "holidayrotation", "holidayrequirements", "holidaysrate", "holidayrate"],
  on_call: ["oncall", "oncallrate", "oncallpay", "oncallrequirements", "oncallreq", "oncallrotation"],
  call_back: ["callback", "callbackrate", "callbackpay", "callbackrequirements", "callbackreq"],
  // v109 — Hot Job ("hot", "priority", a 1/yes flag) drives the red Hot chip
  is_hot: ["hotjob", "hot", "ishot", "priority", "priorityjob"],
  // v109 — Posted Date: the day the client posted the order (the Jobs list's
  // "Posted" line under the Job ID shows it when the sheet carries it)
  posted_date: ["posteddate", "dateposted", "posted", "postingdate", "postedon"],
  start_date: ["startdate", "start", "startson", "startday", "availablefrom", "contractstart"],
  end_date: ["enddate", "end", "contractend"],
  duration: ["duration", "assignmentlength", "contractlength", "contractduration", "lengthofassignment", "durationweeks", "weeks", "contractweeks", "assignment"],
  openings: ["openings", "opening", "noofpositions", "noofopenings", "numberofopenings", "totalopenings", "positions", "vacancies", "positioncount", "noofopenposition"],
  status: ["status", "jobstatus", "postingstatus"],
  // the client's notes travel WITH the job — they are the job's description
  // (the "Client notes" card on the job row reads exactly this)
  client_notes: ["clientnotes", "clientnote", "notes", "note", "jobnotes", "comments", "comment", "remark", "remarks", "description", "jobdescription", "requirements", "details"],
};

/** normalized alias → field (built once; FIRST field claiming an alias wins) */
export const FIELD_BY_ALIAS: Record<string, string> = Object.entries(EXCEL_FIELD_ALIASES).reduce(
  (acc, [field, aliases]) => {
    aliases.forEach((a) => { if (!acc[a]) acc[a] = field; });
    return acc;
  },
  {} as Record<string, string>,
);

/** The mapping dropdown options — EXACTLY the job-list variables, in order.
 *  v109 — the owner's final list: Job Title and Profession as STANDALONE
 *  variables, "Bill Rate" (never "BR"), "Holidays Rate", Hot Job and Posted
 *  Date added — and NO Client variable (the client is the upload context,
 *  never a column). */
export const EXCEL_FIELD_OPTIONS: { value: string; label: string }[] = [
  { value: "job_id", label: "Job ID" },
  { value: "status", label: "Status" },
  { value: "openings", label: "Openings" },
  { value: "job_title", label: "Job Title" },
  { value: "profession", label: "Profession" },
  { value: "profession_specialty", label: "Profession + Speciality (Job title)" },
  { value: "specialty", label: "Speciality" },
  { value: "facility", label: "Facility name" },
  { value: "location", label: "Location" },
  { value: "state", label: "State" },
  { value: "city", label: "City" },
  { value: "zipcode", label: "Zip code" },
  { value: "shift_time", label: "Shift" },
  { value: "guaranteed_hours", label: "Guaranteed hours" },
  { value: "bill_rate", label: "Bill Rate" },
  { value: "ot_rate", label: "OT rate" },
  { value: "holidays", label: "Holidays Rate" },
  { value: "on_call", label: "On Call" },
  { value: "call_back", label: "Call Back" },
  { value: "is_hot", label: "Hot Job" },
  { value: "posted_date", label: "Posted Date" },
  { value: "start_date", label: "Start date" },
  { value: "end_date", label: "End date" },
  { value: "duration", label: "Duration" },
  { value: "client_notes", label: "Client notes" },
];

/** The one IDENTITY field — a file without it can never auto-import. */
export const IDENTITY_FIELD = "job_id";
/** Fields the pipeline expects on a job file (warn when missing, not blocking).
 *  v109 — the job's NAME can arrive three ways (combined pair, standalone Job
 *  Title, standalone Profession), so the name check accepts any of them. */
export const EXPECTED_FIELDS = ["job_id", "facility"];
export const NAME_FIELDS = ["profession_specialty", "job_title", "profession"];

export const norm = (k: unknown) => String(k ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Professions the combined "Profession + Speciality" value can start with
 *  when the sheet holds them in ONE cell without a separator ("RN ICU"). */
const KNOWN_PROFESSIONS = ["RN", "LPN/LVN", "LPN", "LVN", "CNA", "PT", "PTA", "OT", "COTA", "SLP", "RRT", "MLT", "MT", "Allied", "IT"];

/* ------------------------------------------------------------------ */
/* Value helpers (pure)                                                */
/* ------------------------------------------------------------------ */

export const firstNum = (v: string): number | null => {
  const cleaned = String(v ?? "").replace(/,/g, "");
  const m = cleaned.match(/\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
};

// "5x8" / "5 x 8s" → 40 · "$52.50" → 52.5 · "40" → 40
export const hoursVal = (v: string): number | null => {
  const m = String(v ?? "").match(/(\d+)\s*[xX×]\s*(\d+)/);
  if (m) return parseInt(m[1]) * parseInt(m[2]);
  return firstNum(v);
};

// "Minnesota" → "MN" (falls back to the raw uppercase value)
export const stateCode = (v: string): string => {
  const raw = String(v ?? "").trim();
  if (!raw) return "";
  const byName = US_STATES.find((s) => s.name.toLowerCase() === raw.toLowerCase());
  if (byName) return byName.code;
  const byCode = US_STATES.find((s) => s.code.toLowerCase() === raw.toLowerCase());
  if (byCode) return byCode.code;
  return raw.toUpperCase();
};

/* ------------------------------------------------------------------ */
/* Row → payload (the ONLY payload builder — import AND preview)       */
/* ------------------------------------------------------------------ */

export interface JobImportOptions {
  /** rows with NO client value get this client (upload from a client row) */
  defaultClient?: string;
}

/**
 * ONE mapped data row → the job payload. Shared by the REAL import and the
 * mapping PREVIEW, so the preview always shows exactly what will import:
 * the client's own ID becomes the Job ID, the title comes from the Job Title
 * variable when the sheet has one (otherwise composed from Profession +
 * Speciality - Shift - Facility), "5x8" hours convert, OT rate / Holidays
 * Rate / On Call / Call Back ride on the job's calculation inputs, Client
 * notes become the job's notes, unknown statuses land open.
 *
 * v109 — TWO hard rules from the owner:
 *   • the CLIENT is ALWAYS the upload context (opts.defaultClient) — a
 *     Client value inside the sheet is NEVER read, so every row of an
 *     upload lands on exactly the client whose page the file came from;
 *   • a standalone Job Title column, when mapped, IS the job's name.
 */
export function jobPayloadFromRow(row: Record<string, string>, opts: JobImportOptions = {}): Record<string, unknown> | null {
  const pick = (...keys: string[]): string => {
    for (const k of keys) if (row[k] && row[k].trim()) return row[k].trim();
    return "";
  };

  // Profession + Speciality: from the COMBINED variable (one cell, e.g.
  // "RN - ICU") or from the standalone Profession / Speciality columns —
  // everything merges into the pair.
  const combo = pick("profession_specialty");
  let prof = pick("profession");
  let spec = pick("specialty");
  if (combo) {
    const parts = combo.split(/\s+[-–—|:]\s+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      if (!prof) prof = parts[0];
      if (!spec) spec = parts.slice(1).join(" - ");
    } else {
      // one chunk — try a known profession prefix ("RN ICU"), else it is
      // whichever of the two is still empty
      const kp = KNOWN_PROFESSIONS.find((p) =>
        combo.toLowerCase().startsWith(p.toLowerCase()) && combo.length > p.length + 1);
      if (kp && !prof && !spec) {
        prof = kp;
        spec = combo.slice(kp.length).replace(/^[\s,\/-]+/, "");
      } else if (!prof && !spec) prof = combo;
      else if (!spec && (!prof || combo.toLowerCase() !== prof.toLowerCase())) spec = combo;
      else if (!prof && combo.toLowerCase() !== spec.toLowerCase()) prof = combo;
    }
  }

  const shift = pick("shift_time");
  const fac = pick("facility");
  // the job's name: the standalone Job Title column wins; without one the
  // name is composed from Profession + Speciality - Shift - Facility
  const title = pick("job_title") || [prof, spec, shift, fac].filter(Boolean).join(" - ") || "Imported Job";

  // v109 — the client is ALWAYS the upload context (never a sheet value)
  const clientVal = opts.defaultClient || "";
  // the sheet's Client ID column IS the job's Job ID
  const requestedJobId = firstNum(pick("job_id"));

  // Hot Job: "1", "yes", "y", "true", "hot", "priority" → the red chip
  const hotRaw = pick("is_hot").toLowerCase();
  const isHot = ["1", "yes", "y", "true", "hot", "priority", "urgent"].includes(hotRaw);

  // OT rate / Holidays Rate / On Call / Call Back are job-list variables:
  // they attach to the job's calculation inputs (the deal sheet reads them)
  const deal: Record<string, unknown> = {};
  const otRate = firstNum(pick("ot_rate"));
  if (otRate != null) deal.ot_rate = otRate;
  if (pick("holidays")) deal.holidays = pick("holidays");
  if (pick("on_call")) deal.on_call = pick("on_call");
  if (pick("call_back")) deal.call_back = pick("call_back");

  return {
    title,
    employment_type: "travel,contract",
    client: clientVal || null,
    clients: clientVal ? [clientVal] : [],
    facility: fac || null,
    profession: prof || null,
    specialty: spec || null,
    // Location is its own variable; it falls back to the City so the
    // location line on the Jobs list is never emptier than the sheet's data
    location: pick("location") || pick("city") || null,
    city: pick("city") || null,
    state: stateCode(pick("state")) || null,
    zipcode: pick("zipcode") || null,
    shift_time: shift || null,
    guaranteed_hours: hoursVal(pick("guaranteed_hours")),
    bill_rate: firstNum(pick("bill_rate")),
    duration: pick("duration") || null,
    duration_weeks: (() => { const m = pick("duration").match(/(\d+)\s*week/i); return m ? parseInt(m[1]) : null; })(),
    start_date: pick("start_date") || null,
    end_date: pick("end_date") || null,
    // v109 — Posted Date: stored on the job; the Jobs list shows it under the
    // Job ID when the sheet carries it (created_at stays the fallback)
    posted_at: pick("posted_date") || null,
    is_hot: isHot,
    openings: firstNum(pick("openings")) || 1,
    ...(Number.isFinite(requestedJobId) && requestedJobId! > 0 ? { internal_job_id: requestedJobId } : {}),
    ...(Object.keys(deal).length ? { calculation_inputs: deal } : {}),
    // Client notes: stored as the job's notes (the row's Client-notes card)
    description: pick("client_notes") || null,
    status: (() => {
      const s = pick("status").toLowerCase().replace(/[\s_]+/g, "_");
      if (["open", "on_hold", "hold", "closed", "filled"].includes(s)) return s === "hold" ? "on_hold" : s;
      return "open";
    })(),
  };
}

/** Collect ONE physical row's mapped cells ("first column wins"). */
export function mappedRowOf(cells: string[], mapping: Record<number, string>): Record<string, string> | null {
  const row: Record<string, string> = {};
  let hasValue = false;
  for (const [idx, field] of Object.entries(mapping)) {
    if (!field) continue;
    const v = cells[Number(idx)] || "";
    if (v) {
      hasValue = true;
      if (!row[field]) row[field] = v;
    }
  }
  return hasValue ? row : null;
}

/* ------------------------------------------------------------------ */
/* Mapping suggestions — deterministic, with per-column confidence     */
/* ------------------------------------------------------------------ */

export type ColumnConfidence = "exact" | "alias" | "inferred" | "none";

export interface MappingSuggestionResult {
  /** column index → job field */
  mapping: Record<number, string>;
  /** column index → how sure the suggestion is */
  confidence: Record<number, ColumnConfidence>;
  /** columns nothing could be suggested for (the admin assigns or ignores) */
  unmapped: number[];
  /** expected fields with NO column (e.g. no Job ID column) */
  missing_required: string[];
  /** one-line human explanation for the banner */
  note: string;
  /** true when the deterministic layer alone produced the suggestion */
  ai_used: boolean;
}

/** Value-shape heuristics for a header the alias dictionary does not know. */
function inferFromShape(header: string, values: string[]): ColumnConfidence {
  const h = norm(header);
  const sample = values.find((v) => v && v.trim()) || "";
  if (/^(open|active|filled|closed|hold)/i.test(sample)) return "inferred";
  if (/^\d{3,}(-[a-z0-9]+)?$/i.test(sample) && /(id|no|num|ref|#)/.test(h)) return "inferred";
  if (/(hospital|medical|center|health|care)/i.test(sample)) return "inferred";
  return "none";
}

/**
 * Suggest a column → field mapping for a sheet (DETERMINISTIC + value-shape
 * inference only — never a paid AI call). Confidence:
 *   exact    — the header is a known primary alias of the field
 *   alias    — the header normalizes into a known alias
 *   inferred — inferred from the column's VALUES (uncertain, flagged)
 *   none     — no suggestion (admin decides; the column stays unmapped)
 * Ambiguity is NEVER auto-approved: the first field claiming a column wins,
 * a field already claimed by an earlier column is NOT claimed twice, and
 * inferred mappings are marked so the UI shows them as uncertain.
 */
export function suggestJobFieldMapping(headers: string[], sampleRows: string[][], aiMode: "auto" | "off" | "mock" = "auto"): MappingSuggestionResult {
  const mapping: Record<number, string> = {};
  const confidence: Record<number, ColumnConfidence> = {};
  const taken = new Set<string>();

  // pass 1 — deterministic alias hits (exact ≡ normalized alias match)
  headers.forEach((h, i) => {
    const n = norm(h);
    if (!n) return;
    const field = FIELD_BY_ALIAS[n];
    if (field && !taken.has(field)) {
      mapping[i] = field;
      confidence[i] = "exact";
      taken.add(field);
    }
  });

  // pass 2 — value-shape inference for unknown columns (only when AI mode
  // allows it; "off" keeps the suggestion 100% alias-dictionary driven)
  const ai_used = aiMode !== "off";
  if (ai_used) {
    headers.forEach((h, i) => {
      if (mapping[i]) return;
      const n = norm(h);
      if (!n) return;
      const values = sampleRows.slice(0, 25).map((r) => String(r[i] ?? ""));
      const conf = inferFromShape(h, values);
      if (conf !== "none") {
        // value-shape alone cannot be trusted for the identity — an unknown
        // column is NEVER auto-assigned job_id; the admin maps identity.
        confidence[i] = conf;
      }
    });
  }

  const unmapped = headers.map((_, i) => i).filter((i) => !mapping[i] && norm(headers[i]));
  // v109 — the job's NAME can arrive as the combined pair, a standalone Job
  // Title or a standalone Profession — any one of the three satisfies it.
  const mappedFields = new Set(Object.values(mapping));
  const missing = EXPECTED_FIELDS.filter((f) => !mappedFields.has(f));
  if (!NAME_FIELDS.some((f) => mappedFields.has(f))) missing.push("profession_specialty");
  const inferredCount = Object.values(confidence).filter((c) => c === "inferred").length;

  let note: string;
  if (!Object.keys(mapping).length) {
    note = "No columns could be auto-mapped — assign each column manually (or ignore it).";
  } else if (missing.includes(IDENTITY_FIELD)) {
    note = "No Job ID column found — map the client's job-number column to Job ID. Jobs are matched by client + Job ID.";
  } else if (inferredCount > 0) {
    note = `${Object.keys(mapping).length} column${Object.keys(mapping).length === 1 ? "" : "s"} auto-mapped · ${inferredCount} uncertain suggestion${inferredCount === 1 ? "" : "s"} — review the marked columns before importing.`;
  } else {
    note = `All ${Object.keys(mapping).length} columns auto-mapped with high confidence.`;
  }

  return { mapping, confidence, unmapped, missing_required: missing, note, ai_used: ai_used && inferredCount > 0 };
}

/** Auto-assign columns to fields via the alias dictionary (first column wins). */
export function autoMapHeaders(headers: string[]): Record<number, string> {
  const map: Record<number, string> = {};
  headers.forEach((h, i) => {
    const f = FIELD_BY_ALIAS[norm(h)];
    if (f && !Object.values(map).includes(f)) map[i] = f;
  });
  return map;
}

/** Compare a saved mapping against a new file's headers — how compatible is it?
 *  Used to decide reuse vs review WITHOUT trusting the filename (§10). */
export function evaluateSavedMapping(
  saved: Record<number | string, string>,
  headers: string[],
): { identityPresent: boolean; missingSavedColumns: string[]; matchedColumns: number } {
  const normToIdx = new Map<string, number>();
  headers.forEach((h, i) => { const n = norm(h); if (n && !normToIdx.has(n)) normToIdx.set(n, i); });
  const entries = Object.entries(saved).filter(([k, v]) => v && norm(k));
  let matched = 0;
  const missing: string[] = [];
  let identityPresent = false;
  for (const [col, field] of entries) {
    const idx = normToIdx.get(norm(col));
    if (idx !== undefined) {
      matched += 1;
      if (field === IDENTITY_FIELD) identityPresent = true;
    } else {
      missing.push(String(col));
    }
  }
  return { identityPresent, missingSavedColumns: missing, matchedColumns: matched };
}
