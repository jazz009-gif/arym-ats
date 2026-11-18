import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser } from "@/lib/auth-server";

export const runtime = "nodejs";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return Response.json({ detail: "Could not validate credentials" }, { status: 401 });
  }

  const { id } = await params;
  const candidate = await db.candidate.findFirst({
    where: { id, organizationId: user.organizationId },
  });
  if (!candidate) {
    return Response.json({ detail: "Candidate not found" }, { status: 404 });
  }

  const resumeFile = await db.file.findFirst({
    where: { candidateId: id, kind: "resume" },
    orderBy: { createdAt: "desc" },
  });

  if (!resumeFile) {
    return Response.json({ detail: "No resume uploaded." }, { status: 400 });
  }

  try {
    const ZAI = (await import("z-ai-web-dev-sdk")).default;
    const zai = await ZAI.create();

    const prompt = `You are a professional resume parser for a healthcare staffing agency.

Candidate: ${candidate.firstName} ${candidate.lastName}
Profession: ${candidate.profession || "Unknown"}
Specialty: ${candidate.specialty || "Unknown"}
Experience: ${candidate.yearsExperience || "Unknown"} years

Generate JSON with:
1. "highlights": 3-4 sentences about key strengths
2. "education": array of {degree, field, college, state, gradMonth, gradYear}
3. "experience": array of {hospital, profession, specialty, fromMonth, fromYear, toMonth, toYear, current, jobType, charting}
4. "skills": array of skill names

Return ONLY valid JSON.`;

    const completion = await zai.chat.completions.create({
      messages: [
        { role: "system", content: "You are a resume parser. Return only valid JSON." },
        { role: "user", content: prompt },
      ],
    });

    const content = completion.choices?.[0]?.message?.content || "";
    let parsed: any = {};
    try { parsed = JSON.parse(content); } catch {
      const m = content.match(/\{[\s\S]*\}/);
      if (m) { try { parsed = JSON.parse(m[0]); } catch {} }
    }

    const highlights = parsed.highlights || `Experienced ${candidate.profession} with ${candidate.yearsExperience || "several"} years in ${candidate.specialty || "healthcare"}.`;
    const updateData: Record<string, unknown> = { aiHighlights: highlights };
    if (parsed.education?.length) updateData.educationData = JSON.stringify(parsed.education);
    if (parsed.experience?.length) updateData.experienceData = JSON.stringify(parsed.experience);

    await db.candidate.update({ where: { id }, data: updateData });

    return Response.json({ success: true, highlights, education: parsed.education || [], experience: parsed.experience || [], skills: parsed.skills || [], note: "AI parsed. Please review." });
  } catch (e) {
    console.error("AI error:", e);
    const fallback = `Experienced ${candidate.profession} with ${candidate.yearsExperience || "several"} years in ${candidate.specialty || "healthcare"}.`;
    await db.candidate.update({ where: { id }, data: { aiHighlights: fallback } });
    return Response.json({ success: true, highlights: fallback, education: [], experience: [], skills: [], note: "AI fallback. Add data manually.", error: String(e) });
  }
}
