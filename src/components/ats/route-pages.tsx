"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { useAppStore, type ViewType } from "@/lib/app-store";
import { AppShell } from "@/components/ats/app-shell";
import { LoginPage } from "@/components/ats/login-page";
import { Skeleton } from "@/components/ui/skeleton";

/** URL ↔ store-view mapping for the routed recruiter pages. Views not listed
 *  here (funnel, onboarding, settings, admin console…) stay in-SPA and leave
 *  the URL untouched. */
const VIEW_ROUTES: Partial<Record<ViewType, string>> = {
  dashboard: "/dashboard",
  jobs: "/jobs",
  "job-create": "/jobs",
  "job-edit": "/jobs",
  candidates: "/candidates",
  "candidate-detail": "/candidates",
  "candidate-add": "/candidates",
  submissions: "/submissions",
  submitted: "/submissions",
  network: "/network",
  // v172 — the freelancer directory gets its own routed page like the rest
  freelancers: "/freelancers",
};

function FullPageSkeleton() {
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

function LoginContent() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && user) router.replace("/dashboard");
  }, [loading, user, router]);

  if (loading || user) return <FullPageSkeleton />;
  return <LoginPage />;
}

/** /login — POST /auth/login via the shared auth context (JWT stored by the
 *  existing setAuth logic), then on to the dashboard. */
export function LoginRoutePage() {
  return (
    <AuthProvider>
      <LoginContent />
    </AuthProvider>
  );
}

function AuthedContent({ view }: { view: ViewType }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const navigate = useAppStore((s) => s.navigate);
  const storeView = useAppStore((s) => s.view);

  // Land on this page's view.
  useEffect(() => {
    if (storeView !== view) navigate(view);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  // Auth guard — no session, back to /login.
  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  // Keep the URL in step with in-app navigation between the routed pages.
  // Reads the live store value (not the render-time closure) so the stale
  // pre-sync view can't bounce a fresh page load back to another route.
  useEffect(() => {
    const route = VIEW_ROUTES[useAppStore.getState().view];
    if (route && route !== pathname) router.replace(route);
  }, [storeView, pathname, router]);

  if (loading || !user) return <FullPageSkeleton />;
  return <AppShell />;
}

/** Authenticated recruiter page — renders the shared AppShell pinned to the
 *  given view (dashboard / jobs / candidates / submissions / network /
 *  freelancers). */
export function AuthedRoutePage({ view }: { view: ViewType }) {
  return (
    <AuthProvider>
      <AuthedContent view={view} />
    </AuthProvider>
  );
}
