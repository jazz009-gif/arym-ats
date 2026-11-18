"use client";

import { useParams } from "next/navigation";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { LoginPage } from "@/components/ats/login-page";
import { CandidateDetail } from "@/components/ats/candidate-detail";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Standalone candidate profile — /candidate/:id
 * Opened in a NEW TAB from dashboard tasks ("Open profile") — the recruiter keeps
 * their dashboard while reading the candidate's full timeline.
 */
function CandidatePageInner() {
  const { user, loading } = useAuth();
  const { id } = useParams<{ id: string }>();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="space-y-4 text-center">
          <Skeleton className="mx-auto h-12 w-12 rounded-full" />
          <Skeleton className="mx-auto h-4 w-48" />
          <Skeleton className="mx-auto h-3 w-32" />
        </div>
      </div>
    );
  }

  if (!user) return <LoginPage />;

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <CandidateDetail fixedId={id} />
      </div>
    </div>
  );
}

export default function CandidatePage() {
  return (
    <AuthProvider>
      <CandidatePageInner />
    </AuthProvider>
  );
}
