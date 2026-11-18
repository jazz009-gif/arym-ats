"use client";

import { useEffect, useState } from "react";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { LoginPage } from "@/components/ats/login-page";
import { AppShell } from "@/components/ats/app-shell";
import { SecureCandidateForm } from "@/components/ats/secure-candidate-form";
import { ReferenceFormPage } from "@/components/ats/reference-form";
import { Skeleton } from "@/components/ui/skeleton";

/** v80 — the candidate's SECURE LINK form (…/#/secure/{token}) is a standalone,
 *  no-login view: it must render BEFORE the auth gate so the candidate can open
 *  the recruiter's link in any tab without an account. */
function secureTokenFromHash(): string | null {
  if (typeof window === "undefined") return null;
  const m = window.location.hash.match(/^#\/secure\/([A-Za-z0-9_]+)$/);
  return m ? m[1] : null;
}

/** v85 — the REFERENCE SHARE LINK form (…/#/reference/{token}) — same idea:
 *  a standalone no-login page the REFEREE opens to complete the reference
 *  (name, employment, ratings, rehire, comment → Done). */
function referenceTokenFromHash(): string | null {
  if (typeof window === "undefined") return null;
  const m = window.location.hash.match(/^#\/reference\/([A-Za-z0-9_]+)$/);
  return m ? m[1] : null;
}

function AppContent() {
  const { user, loading } = useAuth();
  const [secureToken, setSecureToken] = useState<string | null>(secureTokenFromHash);
  const [referenceToken, setReferenceToken] = useState<string | null>(referenceTokenFromHash);

  useEffect(() => {
    const onHash = () => {
      setSecureToken(secureTokenFromHash());
      setReferenceToken(referenceTokenFromHash());
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  if (secureToken) {
    return <SecureCandidateForm token={secureToken} />;
  }

  if (referenceToken) {
    return <ReferenceFormPage token={referenceToken} />;
  }

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="space-y-4 text-center">
          <Skeleton className="mx-auto h-12 w-12 rounded-full" />
          <Skeleton className="mx-auto h-4 w-48" />
          <Skeleton className="mx-auto h-3 w-32" />
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return <AppShell />;
}

export default function Home() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
