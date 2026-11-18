/**
 * v102 — shared job calc helpers (used by the Excel import mapping, the manual
 * Add-Job form AND the mock server so every path calculates the SAME numbers).
 *
 * User spec:
 *  - Guaranteed Hours missing → derive from the SHIFT: 12h → 36/wk, 10h → 40/wk,
 *    8h → 40/wk. Sheet value always wins when present.
 *  - Travel type "Permanent" → Duration shows "Permanent".
 *  - Duration (e.g. "13 weeks") + Start date → End date auto-calculated.
 */

/** Shift length (hours) hidden in free text like "7AM-7PM", "12h Night", "5x8"? */
export function shiftHoursFromText(text?: string | null): number | null {
  const s = (text || "").toLowerCase().trim();
  if (!s) return null;
  // v103 — "5x8" / "3 x 12" / "4×10" (shifts × hours) → the hours-per-shift
  const nxn = s.match(/(?<!\d)(\d{1,2})\s*[x×]\s*(\d{1,2})(?!\d)/);
  if (nxn) {
    const h = parseInt(nxn[2], 10);
    if ([8, 10, 12].includes(h)) return h;
  }
  // Explicit "12h" / "10 hr" / "8 hours" style
  const explicit = s.match(/(\d{1,2})\s*(?:h|hr|hrs|hour|hours)\b/);
  if (explicit) {
    const h = parseInt(explicit[1], 10);
    if ([8, 10, 12].includes(h)) return h;
  }
  // Time range "7a-7p" / "7:00 AM - 3:30 PM" / "7am to 3pm"
  const m = s.match(/(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m?\.?\s*(?:-|–|—|to|till|until)\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m?\.?/);
  if (m) {
    const to24 = (hh: string, mm: string | undefined, ap: string) => {
      let h = parseInt(hh, 10) % 12;
      if (ap === "p") h += 12;
      return h + (mm ? parseInt(mm, 10) / 60 : 0);
    };
    const diff = to24(m[4], m[5], m[6]) - to24(m[1], m[2], m[3]);
    const hrs = Math.round(diff <= 0 ? diff + 24 : diff); // overnight shift wraps
    if ([8, 10, 12].includes(hrs)) return hrs;
  }
  return null;
}

/** Shift hours → weekly guaranteed hours (3×12, 4×10, 5×8). null = don't guess.
 *  v103 — "5x8" style EXPLICIT shifts × hours → the PRODUCT is the weekly GH
 *  (5x8 → 40, 3x12 → 36, 4x10 → 40, 6x8 → 48 …). Plain "12h" / "7PM-7AM" keeps
 *  the standard mapping: 12h→36, 10h→40, 8h→40. */
export function guaranteedHoursFromShift(shiftText?: string | null): number | null {
  const s = (shiftText || "").toLowerCase().trim();
  const nxn = s.match(/(?<!\d)(\d{1,2})\s*[x×]\s*(\d{1,2})(?!\d)/);
  if (nxn) {
    const n = parseInt(nxn[1], 10);
    const h = parseInt(nxn[2], 10);
    if ([8, 10, 12].includes(h) && n >= 1 && n <= 7) return n * h;
  }
  const h = shiftHoursFromText(shiftText);
  if (h === 12) return 36;
  if (h === 10) return 40;
  if (h === 8) return 40;
  return null;
}

/** Manual-form variant — shift given as separate start/end + AM/PM dropdowns. */
export function guaranteedHoursFromShiftParts(
  start: string, startAmpm: string, end: string, endAmpm: string,
): number | null {
  const sh = parseInt(start, 10);
  const eh = parseInt(end, 10);
  if (isNaN(sh) || isNaN(eh) || sh < 1 || sh > 12 || eh < 1 || eh > 12) return null;
  const to24 = (h: number, ap: string) => (h % 12) + (ap === "PM" ? 12 : 0);
  let diff = to24(eh, endAmpm) - to24(sh, startAmpm);
  if (diff <= 0) diff += 24; // overnight (7PM → 7AM = 12h)
  if (diff === 12) return 36;
  if (diff === 10) return 40;
  if (diff === 8) return 40;
  return null;
}

/** Shift length in hours from the manual form inputs (for the hint line). */
export function shiftHoursFromParts(
  start: string, startAmpm: string, end: string, endAmpm: string,
): number | null {
  const sh = parseInt(start, 10);
  const eh = parseInt(end, 10);
  if (isNaN(sh) || isNaN(eh) || sh < 1 || sh > 12 || eh < 1 || eh > 12) return null;
  const to24 = (h: number, ap: string) => (h % 12) + (ap === "PM" ? 12 : 0);
  let diff = to24(eh, endAmpm) - to24(sh, startAmpm);
  if (diff <= 0) diff += 24;
  return diff;
}

/** "permanent" in any spelling — Excel travel-type / job-type cells. */
export function isPermanentText(v?: string | null): boolean {
  return /\bperm/.test((v || "").toLowerCase());
}

/** "13 weeks" → 13 · "3 months" → 13 · "6 months" → 26 · "1 year" → 52.
 *  Permanent / Per Diem / anything unparseable → null (no end-date math). */
export function durationToWeeks(duration?: string | null): number | null {
  const s = (duration || "").toLowerCase().trim();
  if (!s) return null;
  const wk = s.match(/(\d+(?:\.\d+)?)\s*week/);
  if (wk) return Math.round(parseFloat(wk[1]));
  const mo = s.match(/(\d+(?:\.\d+)?)\s*month/);
  if (mo) return Math.round(parseFloat(mo[1]) * 52 / 12);
  const yr = s.match(/(\d+(?:\.\d+)?)\s*year/);
  if (yr) return Math.round(parseFloat(yr[1]) * 52);
  return null;
}

/** "2026-10-01" + 13 weeks → "2026-12-31" */
export function addWeeksISO(isoDate: string, weeks: number): string | null {
  if (!isoDate || !weeks || weeks <= 0) return null;
  const d = new Date(isoDate);
  if (isNaN(d.getTime())) return null;
  d.setDate(d.getDate() + Math.round(weeks) * 7);
  return d.toISOString().slice(0, 10);
}
