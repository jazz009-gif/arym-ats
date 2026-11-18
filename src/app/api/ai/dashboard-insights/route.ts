import { NextRequest } from "next/server";
import { buildInsightsFromLogs, type AiInsight, type DailyLog } from "@/lib/mock-db";

export const runtime = "nodejs";

/**
 * AI dashboard insights — reads ONLY the recruiter's 4 stage boxes' daily logs
 * (notes/activities from Active / Onboarding / Submitted / Funnel) and returns
 * short actionable suggestions.
 *
 * Contract: { insights: AiInsight[], source: "ai" | "fallback" } — the source is
 * INTERNAL (the UI never shows whether Groq or the rule engine answered).
 *
 * Groq pass (llama-3.3-70b) is fully grounded: every insight must reference a
 * candidate_id from the logs — anything else is dropped, so the panel can never
 * show a hallucinated candidate. No key / any failure → the same rule engine
 * the store uses, PLUS the candidate-less OPPORTUNITY insights (v54: the
 * manager's team-morale rules ride in the opportunities payload and are
 * re-emitted here verbatim — they must survive every no-Groq fallback).
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const logs: DailyLog[] = Array.isArray(body.logs) ? body.logs : [];
  const opportunities: AiInsight[] = Array.isArray(body.opportunities) ? body.opportunities : [];

  const fallback = () =>
    Response.json({
      insights: [
        ...buildInsightsFromLogs(logs, opportunities),
        // v54 — candidate-less insights in the opportunities payload (the
        // manager's team rules) are static advice: pass them through untouched
        ...opportunities.filter((o) => o && !o.candidate_id),
      ],
      source: "fallback",
    });

  const groqApiKey = process.env.GROQ_API_KEY;
  if (!groqApiKey || logs.length === 0) return fallback();

  try {
    const system = `You are the recruiting copilot for a healthcare staffing agency. You read the recruiter's daily notes and activity logs across four pipeline stages (active = on assignment, onboarding = offer accepted pre-start, submitted = in client workflow, funnel = being courted) and return short actionable recommendations.

STRICT RULES:
- ONLY reference candidates that appear in the logs (use their exact candidate_id). Never invent candidates or facts.
- priority: 1 = act now (termination, call-off, felony/BG/license hit, candidate not responding close to start date, pending timesheet, client feedback received on a submission, an offer on the table), 2 = do today (pending docs, extension confirmations, start-date re-confirmation, submission sitting with the client without response, rejected candidate needing a redirect, external-submission check, offer aging, pay-gap alignment, a funnel contact silent 24h+ after outreach — recommend "follow up once more or clean up and reach fresh candidates", calling a referral), 3 = good to do (touchbase, referral pitch, job match, client nudge, funnel docs/RTR chase, no matching job right now).
- title: one line, imperative, with the candidate's first name. why: 1-2 sentences of concrete advice a recruiter can act on (no-reply means: email, call AND text — every means, we need to get them started; BG/license trouble means: get an update and keep the client posted; funnel follow-ups are only for candidates who actually RESPONDED — attempts with no reply are cleanup candidates instead).
- task_title: a short imperative task line. task_key: "<signal>:<candidate_id>" where signal is one of timesheet|call_off|termination|extension|bg_flag|felony|license|docs_pending|drug_physical|no_reply|start_delayed|docs_expiring|sub_no_response|sub_feedback|sub_offer|sub_rejected|sub_external|funnel_docs|funnel_rtr|funnel_no_job|funnel_rate|funnel_referral|touchbase|job_match|cleanup|client_nudge.
- Respond ONLY with JSON: {"insights":[{"stage","priority","title","why","candidate_id","task_title","task_key"}]} — max 8 insights, sorted by priority.`;

    const user = `Today: ${body.today || new Date().toISOString().slice(0, 10)}\nDAILY LOGS (last 7 days):\n${JSON.stringify(logs).slice(0, 12000)}\n\nOPPORTUNITY CANDIDATES (precomputed, may include):\n${JSON.stringify(opportunities).slice(0, 4000)}`;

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
        temperature: 0.3,
        max_tokens: 1200,
        response_format: { type: "json_object" },
      }),
    });
    if (!resp.ok) return fallback();
    const data = await resp.json();
    const raw = JSON.parse(data.choices?.[0]?.message?.content || "{}");

    const validIds = new Set(logs.map((l) => l.candidate_id));
    const nameOf = (cid: string) => logs.find((l) => l.candidate_id === cid)?.candidate_name || null;
    const insights: AiInsight[] = (raw.insights || [])
      .filter((i: any) => i && i.candidate_id && validIds.has(i.candidate_id) && i.title)
      .slice(0, 10)
      .map((i: any, idx: number) => ({
        id: `ai-${idx + 1}`,
        stage: String(i.stage || "funnel"),
        priority: Math.min(3, Math.max(1, Number(i.priority) || 2)),
        title: String(i.title).slice(0, 150),
        why: String(i.why || "").slice(0, 320),
        candidate_id: String(i.candidate_id),
        candidate_name: nameOf(i.candidate_id),
        task_title: i.task_title ? String(i.task_title).slice(0, 100) : null,
        task_key: i.task_key ? String(i.task_key).slice(0, 80) : null,
      }));
    if (!insights.length) return fallback();
    insights.sort((a, b) => a.priority - b.priority);
    return Response.json({ insights, source: "ai" });
  } catch {
    return fallback();
  }
}
