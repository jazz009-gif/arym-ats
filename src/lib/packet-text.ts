"use client";

/**
 * v85 — PDF TEXT EXTRACTION (content-level, the packet is NEVER split).
 *
 * The user: "packet ko split mt hi kro" (v84) — and "usme resume bs AI pdhle
 * aur usse recommend kre" (v85). So when a vendor packet is uploaded, the AI
 * needs the RESUME text — read CONTENT-wise out of the whole file, with no
 * page extraction, no section PDFs, nothing removed from the packet.
 *
 * extractPdfPagesText(url) → per-page text via pdfjs (the worker ships in
 * /public). findResumeText(pages) → the contiguous run of pages that LOOKS
 * like the resume (keyword scoring: "RESUME", "CURRICULUM VITAE", "WORK
 * HISTORY", "EDUCATION", …). Scanned pages (no text layer) simply contribute
 * nothing — the caller shows an honest message instead of guessing.
 */

let workerReady = false;

async function pdfjs() {
  const lib = await import("pdfjs-dist");
  if (!workerReady) {
    lib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    workerReady = true;
  }
  return lib;
}

/** Extract the text layer of every page ("" for scanned / image-only pages). */
export async function extractPdfPagesText(url: string): Promise<string[]> {
  const lib = await pdfjs();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not read the packet (${res.status})`);
  const data = new Uint8Array(await res.arrayBuffer());
  const doc = await lib.getDocument({ data, isEvalSupported: false, useWorkerFetch: false }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    try {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      let line = "";
      for (const item of tc.items) {
        if ("str" in item) line += (line && !line.endsWith(" ") ? " " : "") + item.str;
      }
      pages.push(line.replace(/\s+/g, " ").trim());
    } catch {
      pages.push("");
    }
  }
  return pages;
}

const RESUME_HINTS: [RegExp, number][] = [
  [/curriculum vitae/i, 6],
  [/\bresumes?\b/i, 6],
  [/work history/i, 4],
  [/employment history/i, 4],
  [/professional experience/i, 4],
  [/\bexperience\b/i, 2],
  [/\beducation\b/i, 2],
  [/\bskills?\b/i, 2],
  [/certif/i, 1],
  [/\blicens/i, 1],
  [/\bsummary\b/i, 1],
];

function pageScore(text: string): number {
  if (!text || text.length < 40) return 0;
  let score = 0;
  for (const [re, w] of RESUME_HINTS) if (re.test(text)) score += w;
  return score;
}

/**
 * The contiguous run of pages that reads like the candidate's resume.
 * Content-level ONLY — the packet file itself is never split or sliced.
 */
export function findResumeText(pages: string[]): string {
  const scores = pages.map(pageScore);
  const best = scores.reduce((bi, s, i) => (s > scores[bi] ? i : bi), 0);
  if (scores[best] === 0) return "";
  // expand while neighbouring pages still look resume-ish (score ≥ 2)
  let lo = best;
  let hi = best;
  while (lo > 0 && scores[lo - 1] >= 2 && hi - lo < 5) lo--;
  while (hi < pages.length - 1 && scores[hi + 1] >= 2 && hi - lo < 5) hi++;
  return pages
    .slice(lo, hi + 1)
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 6000);
}
