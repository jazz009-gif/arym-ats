import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getAuthUser } from "@/lib/auth-server";

export const runtime = "nodejs";

export async function GET(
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
    include: { skills: true },
  });
  if (!candidate) {
    return Response.json({ detail: "Candidate not found" }, { status: 404 });
  }

  // Fetch all open jobs in org
  const jobs = await db.job.findMany({
    where: {
      organizationId: user.organizationId,
      status: "open",
    },
    include: { skills: true },
  });

  // Score each job based on candidate preferences
  const scoredJobs = jobs.map((job) => {
    let score = 0;
    const reasons: string[] = [];

    // Profession match (specialty contains profession)
    if (candidate.profession && job.specialty?.toLowerCase().includes(candidate.profession.toLowerCase())) {
      score += 30;
      reasons.push("Profession match");
    }

    // Specialty match
    if (candidate.specialty && job.specialty?.toLowerCase().includes(candidate.specialty.toLowerCase().split(" ")[0])) {
      score += 25;
      reasons.push("Specialty match");
    }

    // Location match
    if (candidate.location && job.location?.toLowerCase().includes(candidate.location.toLowerCase().split(",")[0])) {
      score += 15;
      reasons.push("Location match");
    }

    // State match
    if (candidate.state && job.location?.includes(candidate.state)) {
      score += 10;
      reasons.push("State match");
    }

    // Job type match
    if (candidate.jobTypes && job.employmentType) {
      const types = candidate.jobTypes.split(",").map((t) => t.trim());
      if (types.includes(job.employmentType)) {
        score += 15;
        reasons.push("Job type match");
      }
    }

    // Experience match
    if (candidate.yearsExperience && job.requiredExperienceYears) {
      if (candidate.yearsExperience >= job.requiredExperienceYears) {
        score += 10;
        reasons.push("Meets experience requirement");
      } else {
        score -= 10;
        reasons.push("Below experience requirement");
      }
    }

    // Skills match
    const candidateSkills = new Set(candidate.skills.map((s) => s.name.toLowerCase()));
    const jobSkills = job.skills.map((s) => s.name.toLowerCase());
    const matchingSkills = jobSkills.filter((s) => candidateSkills.has(s));
    if (matchingSkills.length > 0) {
      score += matchingSkills.length * 5;
      reasons.push(`${matchingSkills.length} skill(s) match`);
    }

    return {
      id: job.id,
      title: job.title,
      client: job.client,
      location: job.location,
      employment_type: job.employmentType,
      openings: job.openings,
      required_experience_years: job.requiredExperienceYears,
      match_score: Math.min(score, 100),
      match_reasons: reasons,
    };
  });

  // Sort by score descending
  scoredJobs.sort((a, b) => b.match_score - a.match_score);

  // Return top matches (score > 0)
  const matches = scoredJobs.filter((j) => j.match_score > 0);

  return Response.json({
    candidate_name: `${candidate.firstName} ${candidate.lastName}`,
    candidate_preferences: {
      profession: candidate.profession,
      specialty: candidate.specialty,
      location: candidate.location,
      state: candidate.state,
      job_types: candidate.jobTypes,
      years_experience: candidate.yearsExperience,
    },
    matching_jobs: matches,
    note: matches.length === 0
      ? "No matching jobs found based on candidate preferences. Upload resume for better matching."
      : `Found ${matches.length} matching job(s). Upload resume for more accurate matching.`,
  });
}
