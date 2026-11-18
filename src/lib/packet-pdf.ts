"use client";

/**
 * v84 — CLIENT-SIDE SUBMITTAL PACKET PDF ENGINE (coversheet + preview only).
 *
 * The v80/v82 AUTO-SPLIT is REMOVED (the user: "packet ko split mt hi kro
 * q ki tu glt karra h shyd tere se parse nhi hota h") — an arbitrary vendor
 * packet CANNOT be parsed reliably (mixed layouts, scanned pages with no text
 * layer, keyword collisions: resumes mention "LICENSES"/"Covid", cover sheets
 * mention everything). The packet is now treated as ONE whole file everywhere:
 * uploaded, previewed, downloaded, updated — never sliced.
 *
 * What remains, all in the browser (sandbox/mock-first — no server needed):
 *
 * 1. FILLED COVER SHEET (the user's AMN/Kaiser "Supplier Partner Candidate
 *    Checklist" sample): when the target client has NO uploaded coversheet, a
 *    cover sheet is generated in that sample format and FILLED with the
 *    candidate + job + recruiter data at submit time.
 *
 * 2. PREVIEW COMPOSITION ("kaiser submit krne pr kaiser ki cover sheet dikhe,
 *    osm ki cover sheet use ho"): the pre-submit packet preview = the client's
 *    OWN uploaded coversheet (manager's Coversheet manager) when one exists,
 *    otherwise the generated filled cover sheet, followed by the candidate's
 *    merged packet pages.
 *
 * Everything is session-scoped: uploaded files live in the in-memory
 * file-store (mock resets on reload).
 */

/* ------------------------------------------------------------------ */
/* 2. FILLED COVER SHEET (AMN/Kaiser sample format)                     */
/* ------------------------------------------------------------------ */

export interface CoversheetDetails {
  client: string;
  jobTitle: string;
  jobLocation: string;
  candidateName: string;
  profession: string;
  specialty: string;
  email: string;
  phone: string;
  location: string;
  years?: string;
  education?: string;
  license?: string;
  certifications?: string;
  recentEmployer?: string;
  recruiterName: string;
  recruiterContact: string;
  submittedOn: string;
  /** v82 — the requested start/time window. When the recruiter did not enter
   *  one, the cover sheet prints "N/A" (the user: "agr time request nhi
   *  dalkta toh N/A jati h" — same as the real packet). */
  timeRequest?: string;
  hasVaccines?: boolean;
  /** v85 — the staffing agency's name (fills the "Agency" field of client coversheets) */
  agencyName?: string;
  /* ---- v86 — real client coversheets (the user's Kaiser/AMN
     "Supplier Partner Candidate Checklist" ver 5/26) ---- */
  /** The HOSPITAL the candidate is submitted to (Kaiser form "Facility" line) */
  facility?: string;
  /** Masked SSN last-4 ONLY — the full SSN never leaves the secure store */
  ssnLast4?: string;
  /** Available start date (computed from the candidate's available_in) */
  availableStart?: string;
  /** Requested time off date(s) — free text, blank when the recruiter entered none */
  requestedTimeOff?: string;
  /** Recruiter contact split (Kaiser "Submitted by: Name/Agency/Phone/Email") */
  recruiterEmail?: string;
  recruiterPhone?: string;
  /** Structured education rows — Initial + Additional Nursing Education lines */
  educationEntries?: { school?: string; degree?: string; state?: string; gradYear?: string }[];
  /** Vaccine attestation per vaccine — "yes" | "no-exempt" | "no" | "unknown"; undefined = leave unticked */
  fluVaccine?: "yes" | "no-exempt" | "no" | "unknown";
  covidVaccine?: "yes" | "no-exempt" | "no" | "unknown";
  /** Section attestations on the checklist form */
  licenseOnFile?: boolean;
  experienceOnFile?: boolean;
  workHistoryOnFile?: boolean;
  skillsChecklistOnFile?: boolean;
}

/* Keep every drawn string inside WinAnsi (pdf-lib standard fonts) */
function ascii(s: string): string {
  return (s || "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2014/g, "-")
    .replace(/\u2013/g, "-")
    .replace(/\u2022/g, "-")
    .replace(/[^\x00-\xFF]/g, "");
}

function clip(s: string, max: number): string {
  const t = ascii(s.trim());
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

/* v85 — shared with the packet builder (src/lib/packet-build.ts) */
export const pdfAscii = ascii;
export const pdfClip = clip;

/* ------------------------------------------------------------------ */
/* v85 — FILL THE CLIENT'S OWN COVER SHEET (AcroForm fields)            */
/*                                                                      */
/* The user: "coversheet me toh information tu input kr sakta h na?     */
/* agr maanle manager ne coversheet upload kro toh usme tu bhar sakta   */
/* h na." — YES when the uploaded coversheet has REAL form fields       */
/* (text fields / checkboxes): they are matched by name and filled      */
/* with the candidate + job + recruiter data, then flattened so every   */
/* viewer shows the values. A coversheet with NO fillable fields is     */
/* attached as-is (unchanged v80 behaviour) — flat scans can only be    */
/* attached, never typed into.                                          */
/* ------------------------------------------------------------------ */

/** normalized-name → value, first match wins.
 *  v86 — the Kaiser/AMN form's EXACT field names come FIRST so they win over
 *  the generic rules (e.g. "submittedbyagency" must hit the AGENCY rule before
 *  the generic /recruiter|submittedby/ rule filled it with the recruiter's
 *  name, and "degreetype1" must not be swallowed by /education|degree/). */
const COVERSHEET_TEXT_MAP: [RegExp, (d: CoversheetDetails) => string][] = [
  // ---- v86 — Kaiser/AMN "Supplier Partner Candidate Checklist" (norm() strips
  //      non-alphanumerics: "Candidate Legal Name" → candidatelegalname) ----
  [/^candidatelegalname$/, (d) => d.candidateName],
  [/^candidateemail$/, (d) => d.email],
  [/^candidatephone$/, (d) => d.phone],
  [/^candidatefacility$/, (d) => d.facility || d.client],
  [/^candidatespecialty$/, (d) => d.specialty],
  [/^candidatelast4ssn$/, (d) => d.ssnLast4 || ""],
  [/^availabilitystart$/, (d) => d.availableStart || ""],
  [/^rto$/, (d) => d.requestedTimeOff || ""],
  [/^submittedbyagency$/, (d) => d.agencyName || d.recruiterName],
  [/^submittedbyemail$/, (d) => d.recruiterEmail || d.recruiterContact],
  [/^submittedbyphone$/, (d) => d.recruiterPhone || ""],
  [/^submittedbyname$/, (d) => d.recruiterName],
  [/^schoolname1$/, (d) => d.educationEntries?.[0]?.school || ""],
  [/^degreetype1$/, (d) => d.educationEntries?.[0]?.degree || ""],
  [/^schoolstate1$/, (d) => d.educationEntries?.[0]?.state || ""],
  [/^schoolgraddate1$/, (d) => d.educationEntries?.[0]?.gradYear || ""],
  [/^schoolname2$/, (d) => d.educationEntries?.[1]?.school || ""],
  [/^degreetype2$/, (d) => d.educationEntries?.[1]?.degree || ""],
  [/^schoolstate2$/, (d) => d.educationEntries?.[1]?.state || ""],
  [/^schoolgraddate2$/, (d) => d.educationEntries?.[1]?.gradYear || ""],
  // ---- generic rules (unchanged — every earlier coversheet keeps working) ----
  [/candidatename|^candidate$|^name$/, (d) => d.candidateName],
  [/^agency$|agencyname|suppliername|vendorname/, (d) => (d as CoversheetDetails & { agencyName?: string }).agencyName || d.recruiterName],
  [/agencycontact|agencyphone|recruitercontact|contactphone/, (d) => d.recruiterContact],
  [/recruiter|submittedby|submittedperson/, (d) => d.recruiterName],
  [/position|jobtitle|^title$|^role$/, (d) => d.jobTitle],
  [/clientname|^client$|vms|vendor/, (d) => d.client],
  [/specialty|unit/, (d) => d.specialty],
  [/profession/, (d) => d.profession],
  [/joblocation|worklocation|facilitylocation/, (d) => d.jobLocation],
  [/^location$|candidateLocation/, (d) => d.location],
  [/email/, (d) => d.email],
  [/phone|mobile/, (d) => d.phone],
  [/education|degree/, (d) => d.education || ""],
  [/license|licence/, (d) => d.license || ""],
  [/certification|certs/, (d) => d.certifications || ""],
  [/years|totalexperience/, (d) => (d.years ? `${d.years} years` : "")],
  [/employer|recentemployer/, (d) => d.recentEmployer || ""],
  [/timerequest|shift|schedule/, (d) => d.timeRequest || "N/A"],
  [/^date$|submittedon|submissiondate|dateofsubmission/, (d) => d.submittedOn],
];

/** v86 — checkbox fields: name → should-it-be-ticked. Specific rules win; the
 *  legacy generic vaccine rule stays as the FALLBACK for coversheets whose
 *  boxes carry no recognisable names (previously ALL vaccine boxes were ticked
 *  together — on the Kaiser form that would tick Yes AND No AND Unknown). */
const COVERSHEET_CHECKBOX_MAP: [RegExp, (d: CoversheetDetails) => boolean][] = [
  [/licen[sc]edcertified|licensedcertified/, (d) => Boolean(d.licenseOnFile ?? d.license)],
  [/experienceverified/, (d) => Boolean(d.experienceOnFile ?? d.years)],
  [/workhistory/, (d) => Boolean(d.workHistoryOnFile ?? d.recentEmployer)],
  [/skillschecklist/, (d) => Boolean(d.skillsChecklistOnFile)],
  [/^fluvaccyes$/, (d) => d.fluVaccine === "yes"],
  [/^fluvaccnoexempt$/, (d) => d.fluVaccine === "no-exempt"],
  [/^fluvaccno$/, (d) => d.fluVaccine === "no"],
  [/^fluvaccunknown$/, (d) => d.fluVaccine === "unknown"],
  [/^covidvaccyes$/, (d) => d.covidVaccine === "yes"],
  [/^covidvaccnoexempt$/, (d) => d.covidVaccine === "no-exempt"],
  [/^covidvaccno$/, (d) => d.covidVaccine === "no"],
  [/^covidvaccunknown$/, (d) => d.covidVaccine === "unknown"],
];

/**
 * Try to fill the AcroForm fields of an UPLOADED coversheet PDF with the
 * submission data. Returns true when at least one field was filled.
 * Never throws — an unfilled (attached-as-is) coversheet stays the fallback.
 */
export function fillCoversheetForm(src: import("pdf-lib").PDFDocument, details: CoversheetDetails): boolean {
  try {
    const form = src.getForm();
    const fields = form.getFields();
    if (!fields.length) return false;
    const norm = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    let filled = 0;
    for (const field of fields) {
      const name = norm(field.getName());
      if (!name) continue;
      try {
        if (field.constructor.name === "PDFTextField") {
          const tf = field as import("pdf-lib").PDFTextField;
          const hit = COVERSHEET_TEXT_MAP.find(([re]) => re.test(name));
          if (hit) {
            const value = pdfClip(hit[1](details), 120);
            if (value) {
              tf.setText(value);
              // v86 — long values clip inside narrow AcroForm boxes at the
              // template's fixed font size; shrink long ones so everything reads
              try {
                if (value.length > 36) tf.setFontSize(6.5);
                else if (value.length > 24) tf.setFontSize(7.5);
                else if (value.length > 16) tf.setFontSize(8.5);
              } catch { /* field may lock its own size */ }
              filled++;
            }
          }
        } else if (field.constructor.name === "PDFCheckBox") {
          const cb = field as import("pdf-lib").PDFCheckBox;
          const specific = COVERSHEET_CHECKBOX_MAP.find(([re]) => re.test(name));
          if (specific) {
            // v86 — named attestation box: tick ONLY when its own condition holds
            if (specific[1](details)) {
              cb.check();
              filled++;
            }
          } else if (/vaccin|covid|flu/.test(name) && details.hasVaccines) {
            // legacy fallback — coversheets with unnamed vaccine boxes
            cb.check();
            filled++;
          }
        }
      } catch {
        /* one stubborn field never blocks the rest */
      }
    }
    if (!filled) return false;
    try {
      form.flatten(); // bake the values into the page so ANY viewer shows them
    } catch {
      form.updateFieldAppearances();
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Build the one-page cover sheet in the user's sample format:
 * header band → CANDIDATE DETAILS → SUBMISSION DETAILS → EDUCATION & LICENSE
 * ATTESTATION → EXPERIENCE & SKILLS → ADDITIONAL ATTESTATIONS → signature.
 */
export async function buildFilledCoversheet(d: CoversheetDetails): Promise<import("pdf-lib").PDFDocument> {
  const { PDFDocument, rgb, StandardFonts } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([612, 792]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.12, 0.16, 0.22);
  const slate = rgb(0.35, 0.42, 0.5);
  const emerald = rgb(0.02, 0.55, 0.42);
  const bandBg = rgb(0.11, 0.18, 0.28);
  const chipBg = rgb(0.9, 0.96, 0.93);

  const text = (x: number, y: number, s: string, size = 8.5, isBold = false, color = ink) =>
    page.drawText(clip(s, 110), { x, y, size, font: isBold ? bold : font, color });

  const sectionBar = (y: number, title: string) => {
    page.drawRectangle({ x: 48, y: y - 5, width: 516, height: 15, color: chipBg });
    page.drawText(ascii(title), { x: 54, y, size: 8.5, font: bold, color: rgb(0.06, 0.4, 0.3) });
  };

  const kv = (y: number, label: string, value: string) => {
    text(54, y, label, 8, true, slate);
    text(220, y, value, 8.5);
  };

  const check = (y: number, label: string, checked: boolean) => {
    page.drawRectangle({ x: 54, y: y - 1.5, width: 8, height: 8, borderColor: slate, borderWidth: 0.8 });
    if (checked) {
      page.drawLine({ start: { x: 55.5, y: y - 0.2 }, end: { x: 61.5, y: y + 5.4 }, thickness: 0.9, color: emerald });
      page.drawLine({ start: { x: 61.5, y: y - 0.2 }, end: { x: 55.5, y: y + 5.4 }, thickness: 0.9, color: emerald });
    }
    text(68, y, label, 8.5);
  };

  // Header band
  page.drawRectangle({ x: 0, y: 742, width: 612, height: 50, color: bandBg });
  page.drawRectangle({ x: 0, y: 739, width: 612, height: 3, color: emerald });
  page.drawText(ascii(`${d.client} - SUPPLIER PARTNER CANDIDATE CHECKLIST`).toUpperCase(), {
    x: 48, y: 766, size: 12, font: bold, color: rgb(1, 1, 1),
  });
  page.drawText(ascii("Submittal cover sheet - completed by the agency at submission"), {
    x: 48, y: 751, size: 8, font, color: rgb(0.75, 0.82, 0.88),
  });

  let y = 714;
  sectionBar(y, "1  CANDIDATE DETAILS"); y -= 17;
  kv(y, "Candidate name", d.candidateName || "-"); y -= 14;
  kv(y, "Profession / Specialty", [d.profession, d.specialty].filter(Boolean).join(" / ") || "-"); y -= 14;
  kv(y, "Email", d.email || "-"); y -= 14;
  kv(y, "Phone", d.phone || "-"); y -= 14;
  kv(y, "Location", d.location || "-"); y -= 14;
  kv(y, "Total experience", d.years ? `${d.years} years` : "-"); y -= 20;

  sectionBar(y, "2  SUBMISSION DETAILS"); y -= 17;
  kv(y, "Position / Job title", d.jobTitle || "-"); y -= 14;
  kv(y, "Client", d.client || "-"); y -= 14;
  kv(y, "Job location", d.jobLocation || "-"); y -= 14;
  kv(y, "Submitted by", d.recruiterName || "-"); y -= 14;
  kv(y, "Submitted on", d.submittedOn); y -= 14;
  // v82 — time request: prints N/A when the recruiter didn't enter one
  kv(y, "Time request", d.timeRequest || "N/A"); y -= 14;
  kv(y, "Agency contact", d.recruiterContact || "-"); y -= 20;

  sectionBar(y, "3  EDUCATION & LICENSE ATTESTATION"); y -= 17;
  check(y, `Education verified - ${d.education || "no degree on file"}`, Boolean(d.education && d.education !== "-")); y -= 14;
  check(y, `License verified - ${d.license || "none on file"}`, Boolean(d.license && d.license !== "-")); y -= 14;
  check(y, `Certifications - ${d.certifications || "none on file"}`, Boolean(d.certifications && d.certifications !== "-")); y -= 20;

  sectionBar(y, "4  EXPERIENCE & SKILLS"); y -= 17;
  kv(y, "Recent employer", d.recentEmployer || "-"); y -= 14;
  check(y, `${d.specialty || d.profession || "Specialty"} Skills Checklist attached - self-assessment completed`, true); y -= 20;

  sectionBar(y, "5  ADDITIONAL ATTESTATIONS"); y -= 17;
  check(y, "Influenza vaccination per facility policy", Boolean(d.hasVaccines));
  y -= 14;
  check(y, "COVID-19 vaccination per facility policy", Boolean(d.hasVaccines));
  y -= 26;

  // Signature
  page.drawLine({ start: { x: 54, y: y + 8 }, end: { x: 300, y: y + 8 }, thickness: 0.8, color: slate });
  text(54, y - 4, `Electronically signed by ${d.recruiterName || "agency"}`, 8, true);
  text(310, y - 4, d.submittedOn, 8, false, slate);

  text(48, 40, "Generated by ATS - the candidate's merged submittal packet follows this cover sheet", 7, false, slate);
  return pdf;
}

/* ------------------------------------------------------------------ */
/* 3. PREVIEW COMPOSITION (coversheet + packet)                         */
/* ------------------------------------------------------------------ */

function sniff(buf: Uint8Array): "pdf" | "png" | "jpg" | "other" {
  if (buf[0] === 0x25 && buf[1] === 0x50) return "pdf";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
  if (buf[0] === 0xff && buf[1] === 0xd8) return "jpg";
  return "other";
}

export interface ComposedPreview {
  url: string;
  /** "uploaded" = the client's own coversheet form; "generated" = auto-filled sample-format cover sheet */
  coversheet: "uploaded" | "generated";
}

/**
 * Build the pre-submit preview PDF:
 *   [client's uploaded coversheet  OR  generated filled cover sheet]
 *   + the candidate's merged packet pages.
 */
export async function composeSubmittalPreview(opts: {
  packetUrl: string | null;
  coversheetUrl?: string | null;
  coversheetName?: string | null;
  details: CoversheetDetails;
}): Promise<ComposedPreview> {
  const { PDFDocument } = await import("pdf-lib");
  const merged = await PDFDocument.create();
  let coversheet: ComposedPreview["coversheet"] = "generated";
  let attached = false;

  // 1) The client's OWN coversheet (manager's Coversheet manager upload)
  if (opts.coversheetUrl) {
    try {
      const res = await fetch(opts.coversheetUrl);
      if (res.ok) {
        const buf = new Uint8Array(await res.arrayBuffer());
        const kind = sniff(buf);
        if (kind === "pdf") {
          const src = await PDFDocument.load(buf, { ignoreEncryption: true });
          // v85 — FILL the client's own form when it has real form fields
          fillCoversheetForm(src, opts.details);
          const pages = await merged.copyPages(src, src.getPageIndices());
          pages.forEach((p) => merged.addPage(p));
          attached = true;
          coversheet = "uploaded";
        } else if (kind === "png" || kind === "jpg") {
          const img = kind === "png" ? await merged.embedPng(buf) : await merged.embedJpg(buf);
          const page = merged.addPage([img.width, img.height]);
          page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
          attached = true;
          coversheet = "uploaded";
        }
      }
    } catch {
      attached = false;
    }
  }

  // 2) Fallback: generated cover sheet in the sample format, FILLED
  if (!attached) {
    const cs = await buildFilledCoversheet(opts.details);
    const pages = await merged.copyPages(cs, cs.getPageIndices());
    pages.forEach((p) => merged.addPage(p));
  }

  // 3) The candidate's merged packet
  if (opts.packetUrl) {
    try {
      const res = await fetch(opts.packetUrl);
      if (res.ok) {
        const src = await PDFDocument.load(new Uint8Array(await res.arrayBuffer()), { ignoreEncryption: true });
        const pages = await merged.copyPages(src, src.getPageIndices());
        pages.forEach((p) => merged.addPage(p));
      }
    } catch {
      // packet missing — the cover sheet alone still previews
    }
  }

  const bytes = await merged.save();
  return {
    url: URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: "application/pdf" })),
    coversheet,
  };
}
