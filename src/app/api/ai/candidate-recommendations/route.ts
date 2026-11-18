import { NextRequest } from "next/server";

export const runtime = "nodejs";

/**
 * AI candidate recommendations (the profile's "AI Assistant" → Job Matching).
 *
 * Contract: { recommendations: Rec[] } — the SOURCE (AI vs rule engine) is
 * INTERNAL: the recruiter never sees which one answered.
 *
 * Inputs are deliberately layered:
 *   - profile + specialty + state ONLY → specialty/state pitch ("she's a {spec}
 *     from {state} — this job is right there, pitch it, she might say yes")
 *   - resume highlights / experience added → the pitch sharpens with work
 *     history ("she's worked in {state} before — pitch again on familiar ground")
 *   - the float question is always in the mix ("ask if she'd float to a
 *     related specialty")
 *
 * The Groq pass is fully grounded: every job recommendation MUST reference a
 * job_id from the provided open-jobs list — anything else is dropped, so the
 * panel can never invent a job.
 */

interface RecJob {
  id: string;
  title?: string | null;
  client?: string | null;
  facility?: string | null;
  profession?: string | null;
  specialty?: string | null;
  location?: string | null;
  state?: string | null;
  weekly_pay?: number | null;
  bill_rate?: number | null;
  status?: string | null;
}

interface RecCandidate {
  first_name?: string | null;
  profession?: string | null;
  specialty?: string | null;
  secondary_specialty?: string | null;
  location?: string | null;
  state?: string | null;
  looking_for?: string | null;
  years_experience?: number | null;
}

interface Rec {
  id: string;
  kind: "pitch" | "experience" | "float" | "profile";
  title: string;
  body: string;
  job_id?: string | null;
}

const norm = (s?: string | null) => (s || "").toLowerCase().replace(/[^a-z]/g, "");
const specEq = (a?: string | null, b?: string | null) => {
  const x = norm(a); const y = norm(b);
  if (!x || !y) return false;
  return x === y || x.includes(y) || y.includes(x);
};

const US_STATES = ["AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY","DC"];

function safeJson(v: unknown): string {
  try { return JSON.stringify(v ?? ""); } catch { return ""; }
}

/** States the candidate has worked in, parsed out of the resume highlights / experience. */
function workedStatesOf(highlights: string, experience: unknown): string[] {
  const text = [highlights || "", typeof experience === "string" ? experience : safeJson(experience)]
    .join(" \n ").toUpperCase();
  const found = text.match(new RegExp(`\\b(${US_STATES.join("|")})\\b`, "g")) || [];
  return [...new Set(found)];
}

/** The rule engine — the same brain the AI pass falls back to. */
function buildRecommendations(
  candidate: RecCandidate,
  highlights: string,
  experience: unknown,
  jobs: RecJob[]
): Rec[] {
  const name = candidate.first_name || "She";
  const spec = candidate.specialty || "";
  const spec2 = candidate.secondary_specialty || "";
  const prof = candidate.profession || "";
  const state = (candidate.state || "").toUpperCase();
  const open = (jobs || []).filter((j) => (j.status || "open").toLowerCase() === "open");
  const homeStateJobs = open.filter((j) => (j.state || "").toUpperCase() === state);
  const specHome = homeStateJobs.filter((j) => specEq(j.specialty, spec));
  const spec2Home = spec2 ? homeStateJobs.filter((j) => specEq(j.specialty, spec2)) : [];
  const specAnywhere = open.filter((j) => specEq(j.specialty, spec) && (j.state || "").toUpperCase() !== state);

  const worked = workedStatesOf(highlights, experience).filter((s) => s !== state);
  const resumeStateJobs = open.filter(
    (j) => worked.includes((j.state || "").toUpperCase()) && specEq(j.specialty, spec)
  );

  const recs: Rec[] = [];
  let n = 0;
  const push = (r: Omit<Rec, "id">) => { if (recs.length < 4) recs.push({ id: `rec-${++n}`, ...r }); };

  // 1 — the strongest pitch: specialty + close to home
  if (specHome[0]) {
    const j = specHome[0];
    push({
      kind: "pitch",
      title: `Pitch ${j.title} — ${j.specialty} in ${j.state}`,
      body: `${name} is a ${spec} based in ${candidate.location || state} and this opening is in ${j.state} — close to home. Pitch it today; a short commute is an easy yes.`,
      job_id: j.id,
    });
  } else if (resumeStateJobs[0]) {
    // 1b — resume geography: she has worked there before
    const j = resumeStateJobs[0];
    push({
      kind: "experience",
      title: `${name} has worked in ${j.state} before — pitch ${j.title}`,
      body: `The resume shows work in ${j.state}. ${j.title} (${j.specialty}) is open there — familiar ground closes faster, pitch it.`,
      job_id: j.id,
    });
  } else if (specAnywhere[0]) {
    const j = specAnywhere[0];
    push({
      kind: "pitch",
      title: `${j.title} in ${j.state} — pitch it and ask about relocating`,
      body: `${j.specialty} opening in ${j.state}. ${name} is a ${spec} in ${state} — pitch the role and ask if the move works${candidate.looking_for ? ` for a ${candidate.looking_for.toLowerCase()} contract` : ""}.`,
      job_id: j.id,
    });
  }

  // 2 — the float question (ask whether they would take a float in any specialty)
  const floatJob =
    (spec2Home[0] && !specEq(spec2Home[0].specialty, spec) ? spec2Home[0] : undefined) ||
    homeStateJobs.find((j) => !specEq(j.specialty, spec) && norm(j.profession) === norm(prof)) ||
    open.find((j) => !specEq(j.specialty, spec) && norm(j.profession) === norm(prof));
  if (spec2 && spec2Home[0]) {
    push({
      kind: "pitch",
      title: `${spec2Home[0].title} fits her ${spec2} secondary`,
      body: `Her secondary specialty is ${spec2} and this job needs exactly that — a second pitch doubles the odds.`,
      job_id: spec2Home[0].id,
    });
  } else if (floatJob) {
    push({
      kind: "float",
      title: `Ask if she'd float to ${floatJob.specialty}`,
      body: `While you have her, ask whether she'd float to ${floatJob.specialty} — ${floatJob.title} could be a fit, and floats fill faster.`,
      job_id: floatJob.id,
    });
  } else {
    push({
      kind: "float",
      title: `Ask if she'd float across specialties`,
      body: `While you have her on the phone, ask if she'd float to a related specialty — it quietly doubles the jobs you can pitch her.`,
    });
  }

  // 3 — work-history credibility when the resume has more geography than the match
  if (worked.length && !resumeStateJobs.length && recs.length < 4) {
    push({
      kind: "experience",
      title: `Her resume covers ${worked.slice(0, 2).join(" and ")}`,
      body: `She's worked in ${worked.join(", ")} before. Check open roles in those states and lead with that — prior geography is the easiest ice-breaker.`,
    });
  }

  // 4 — thin profile nudge
  if (!highlights) {
    push({
      kind: "profile",
      title: `Add resume highlights for sharper pitches`,
      body: `Matching right now runs on ${spec ? `specialty (${spec})` : "the basics"} and ${state ? `home state (${state})` : "location"} alone. Drop in resume highlights and every pitch gets specific — where she's worked, which states, what she's strong at.`,
    });
  }

  if (!recs.length) {
    push({
      kind: "pitch",
      title: `No obvious match in the open jobs right now`,
      body: `Nothing lines up with ${spec || "her profile"} today. Keep her warm and re-check when new jobs land.`,
    });
  }
  return recs;
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const candidate: RecCandidate = body.candidate || {};
  const highlights: string = typeof body.highlights === "string" ? body.highlights : "";
  const experience: unknown = body.experience ?? null;
  const jobs: RecJob[] = Array.isArray(body.jobs) ? body.jobs : [];

  const fallback = () => Response.json({ recommendations: buildRecommendations(candidate, highlights, experience, jobs) });

  const groqApiKey = process.env.GROQ_API_KEY;
  if (!groqApiKey) return fallback();

  try {
    const open = jobs.filter((j) => (j.status || "open").toLowerCase() === "open").slice(0, 60);
    const system = `You are the job-matching copilot for a healthcare staffing recruiter. You get ONE candidate's profile (profession, specialty, secondary specialty, home state/location, looking-for) and a list of OPEN jobs. Return short, concrete pitching recommendations.

STRICT RULES:
- ONLY reference jobs from the provided list, with their exact job_id. Never invent jobs, clients or facts.
- Weave in what the resume shows when highlights are provided (states she has worked in, facilities) — "she has worked in TX before, pitch the TX job again".
- With no resume, pitch on specialty + home state proximity alone ("close to home — pitch it, she might say yes").
- ALWAYS include one "float" recommendation: ask the candidate whether she would float to a related specialty that has an open job.
- kind is one of: pitch | experience | float | profile. Max 4 recommendations, most compelling first.
- title: one line. body: 1-2 sentences of concrete pitch advice in a recruiter's voice.
- Respond ONLY with JSON: {"recommendations":[{"kind","title","body","job_id"}]} — job_id null for non-job advice.`;

    const user = `CANDIDATE: ${JSON.stringify({
      first_name: candidate.first_name,
      profession: candidate.profession,
      specialty: candidate.specialty,
      secondary_specialty: candidate.secondary_specialty,
      state: candidate.state,
      location: candidate.location,
      looking_for: candidate.looking_for,
      years_experience: candidate.years_experience,
    })}
RESUME HIGHLIGHTS: ${highlights ? highlights.slice(0, 2500) : "(none yet)"}
EXPERIENCE: ${safeJson(experience).slice(0, 1500)}
OPEN JOBS: ${JSON.stringify(open)}`;

    const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${groqApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature: 0.4,
        max_tokens: 700,
        response_format: { type: "json_object" },
      }),
    });
    if (!resp.ok) return fallback();
    const data = await resp.json();
    const raw = JSON.parse(data.choices?.[0]?.message?.content || "{}");
    const validIds = new Set(open.map((j) => j.id));
    const recs: Rec[] = (raw.recommendations || [])
      .filter((r: any) => r && r.title && r.body && (!r.job_id || validIds.has(r.job_id)))
      .slice(0, 4)
      .map((r: any, idx: number) => ({
        id: `rec-${idx + 1}`,
        kind: ["pitch", "experience", "float", "profile"].includes(r.kind) ? r.kind : "pitch",
        title: String(r.title).slice(0, 140),
        body: String(r.body).slice(0, 320),
        job_id: r.job_id || null,
      }));
    if (!recs.length) return fallback();
    return Response.json({ recommendations: recs });
  } catch {
    return fallback();
  }
}
