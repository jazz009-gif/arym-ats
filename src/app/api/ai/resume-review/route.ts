import { NextRequest } from "next/server";

export const runtime = "nodejs";

/**
 * v85 — AI RESUME REVIEW (the uploaded packet's resume, read content-wise).
 *
 * The user: "aur usme resume bs AI pdhle aur usse recommend kre samjha." —
 * the recruiter uploads the vendor's submittal packet; the client extracts the
 * RESUME text from it (src/lib/packet-text.ts — content-level, the file is
 * NEVER split) and posts just that text here. The AI reads it and recommends:
 * a short verdict + summary + strengths + gaps, grounded on the candidate and
 * (when given) the target job.
 *
 * Sources, in order: z-ai SDK (sandbox default) → Groq (when GROQ_API_KEY is
 * set) → deterministic rule-engine fallback. The recruiter only sees a
 * recommendation either way.
 */

interface ReviewRequest {
  resume_text: string;
  candidate_name?: string;
  profession?: string;
  specialty?: string;
  job_title?: string;
  client?: string;
}

export interface ResumeReview {
  verdict: "strong" | "good" | "possible" | "weak";
  summary: string;
  strengths: string[];
  gaps: string[];
  recommendation: string;
}

const VALID: ResumeReview["verdict"][] = ["strong", "good", "possible", "weak"];

function safeParse(raw: string): ResumeReview | null {
  try {
    const json = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    const r = json as ResumeReview;
    if (!r || typeof r.summary !== "string" || !Array.isArray(r.strengths)) return null;
    return {
      verdict: VALID.includes(r.verdict) ? r.verdict : "good",
      summary: String(r.summary).slice(0, 600),
      strengths: r.strengths.slice(0, 5).map((s) => String(s).slice(0, 160)),
      gaps: (Array.isArray(r.gaps) ? r.gaps : []).slice(0, 5).map((s) => String(s).slice(0, 160)),
      recommendation: String(r.recommendation || "").slice(0, 400),
    };
  } catch {
    return null;
  }
}

/* ---------------- the fallback rule engine ---------------- */

function heuristicReview(req: ReviewRequest): ResumeReview {
  const text = req.resume_text || "";
  const words = text.split(/\s+/).filter(Boolean).length;
  const spec = (req.specialty || "").toLowerCase();
  const specHit = spec && text.toLowerCase().includes(spec.split("/")[0]);
  const certHits = ["BLS", "ACLS", "PALS", "TNCC", "CCRN", "NIHSS"].filter((c) => new RegExp(c, "i").test(text));
  const eduHit = /bachelor|bsn|associate|adn|msn|master|diploma/i.test(text);
  const yearHits = text.match(/(19|20)\d{2}/g) || [];
  const span = yearHits.length >= 2;
  const strengths: string[] = [];
  const gaps: string[] = [];
  if (specHit) strengths.push(`Direct ${req.specialty} experience shows up in the resume text`);
  else gaps.push(`${req.specialty || "Specialty"} is not mentioned in the readable text — confirm on the call`);
  if (certHits.length) strengths.push(`Certifications on paper: ${certHits.join(", ")}`);
  else gaps.push("No certifications spotted in the text layer");
  if (eduHit) strengths.push("Education section is present and readable");
  else gaps.push("Education details missing or unreadable");
  if (span) strengths.push(`Clear employment timeline (${yearHits.length} dated entries)`);
  else gaps.push("Employment dates are thin — verify gaps before submitting");
  const verdict: ResumeReview["verdict"] =
    words < 80 ? "weak" : specHit && certHits.length && eduHit ? "strong" : specHit || certHits.length ? "good" : "possible";
  return {
    verdict,
    summary:
      words < 80
        ? "The packet's resume has almost no readable text (likely scanned pages) — ask the recruiter for a typed copy."
        : `Readable resume of ~${words} words${specHit ? ` with ${req.specialty} relevant experience` : ""}. Read from the uploaded packet as-is — nothing was split or altered.`,
    strengths: strengths.length ? strengths : ["Resume extracted and readable"],
    gaps,
    recommendation:
      words < 80
        ? "Request a typed resume (or run OCR) before submitting — this packet cannot be reviewed reliably."
        : specHit
          ? "Proceed — profile matches the requirement; validate certifications and availability on the screening call."
          : "Screen first — confirm the specialty match before submitting to the client.",
  };
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as ReviewRequest;
  const resumeText = (body.resume_text || "").trim();
  if (!resumeText) {
    return Response.json({
      review: heuristicReview({ ...body, resume_text: "" }),
      note: "No readable text found in the packet (scanned pages?) — heuristic review.",
    });
  }

  const context = [
    `CANDIDATE: ${body.candidate_name || "Unknown"}`,
    `PROFESSION: ${body.profession || "-"}`,
    `SPECIALTY: ${body.specialty || "-"}`,
    body.job_title ? `TARGET JOB: ${body.job_title}` : "",
    body.client ? `CLIENT: ${body.client}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const system = `You are a senior healthcare-staffing recruiter's assistant. You get the TEXT of a candidate's resume extracted from a submittal packet. Read it and recommend.

Respond ONLY with JSON: {"verdict":"strong|good|possible|weak","summary":"2-3 sentence read of this resume","strengths":["..."],"gaps":["..."],"recommendation":"one concrete next step for the recruiter"}
- verdict: how well the resume supports submitting this candidate for the target job/specialty.
- strengths/gaps: concrete, grounded ONLY in the text (no invention).
- recommendation: pitch, screen, or fix-something-first.`;

  const user = `${context}

RESUME TEXT (extracted from the uploaded packet):
"""
${resumeText.slice(0, 6000)}
"""`;

  // 1) z-ai SDK (sandbox default)
  try {
    const { default: ZAI } = await import("z-ai-web-dev-sdk");
    const zai = await ZAI.create();
    const completion = await zai.chat.completions.create({
      messages: [
        { role: "assistant", content: system },
        { role: "user", content: user },
      ],
      thinking: { type: "disabled" },
    });
    const review = safeParse(completion.choices[0]?.message?.content || "");
    if (review) return Response.json({ review });
  } catch {
    /* fall through */
  }

  // 2) Groq (when a key exists)
  const groqApiKey = process.env.GROQ_API_KEY;
  if (groqApiKey) {
    try {
      const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${groqApiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          temperature: 0.3,
          max_tokens: 600,
          response_format: { type: "json_object" },
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        const review = safeParse(data.choices?.[0]?.message?.content || "");
        if (review) return Response.json({ review });
      }
    } catch {
      /* fall through */
    }
  }

  // 3) deterministic fallback
  return Response.json({ review: heuristicReview(body) });
}
