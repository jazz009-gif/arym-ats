import { NextRequest } from "next/server";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const body = await req.json();

  // Try Groq API if configured
  const groqApiKey = process.env.GROQ_API_KEY;

  if (!groqApiKey) {
    // Fallback: return a template-based draft
    const name = body.recipient_name || "candidate";
    const purpose = body.purpose || "introduction";
    return Response.json({
      body: `Hi ${name},

I hope this email finds you well. I'm reaching out regarding an exciting healthcare opportunity that matches your profile.

Would you be available for a brief call this week to discuss?

Best regards,
Your Recruiter`,
      draft_source: "template",
    });
  }

  try {
    const prompt = `Write a professional ${body.tone || "professional"} email for ${body.purpose || "introduction"} to a healthcare candidate named ${body.recipient_name || "the candidate"}.
${body.profession ? `Profession: ${body.profession}` : ""}
${body.specialty ? `Specialty: ${body.specialty}` : ""}
${body.location ? `Location: ${body.location}` : ""}

Keep it concise, friendly, and under 150 words. Use {{firstName}} as a variable for the candidate's first name. Use {{company}} for the company name. Use {{recruiterName}} for the recruiter's name.

Return only the email body, no subject line.`;

    const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${groqApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        messages: [
          { role: "system", content: "You are a professional email writer for a healthcare staffing agency. Write concise, warm, and effective recruitment emails." },
          { role: "user", content: prompt },
        ],
        max_tokens: 300,
        temperature: 0.7,
      }),
    });

    if (!resp.ok) {
      throw new Error("Groq API error");
    }

    const data = await resp.json();
    const draft = data.choices?.[0]?.message?.content || "";

    return Response.json({
      body: draft,
      draft_source: "ai",
    });
  } catch (e) {
    // Fallback to template
    const name = body.recipient_name || "candidate";
    return Response.json({
      body: `Hi ${name},

I hope this email finds you well. I'm reaching out regarding an exciting healthcare opportunity that matches your profile.

Would you be available for a brief call this week to discuss?

Best regards,
Your Recruiter`,
      draft_source: "template_fallback",
    });
  }
}
