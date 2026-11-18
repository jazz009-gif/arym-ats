"use client";

import { useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Activity, Loader2, Lock, Mail, Building2, Stethoscope, ShieldCheck, Zap, BarChart3, UsersRound, User, UserCog, Briefcase, KeyRound } from "lucide-react";
import { cn } from "@/lib/utils";

/** v48 — one-tap role prefill (demo creds) */
// v89 — ADDITIVE: the Super Admin (4th role, platform level) joins the row
// v136 — the EMPLOYEE (5th role) joins too ("kaise karu mai employee me
// login mujhe bhi toh pta chale") — one tap fills employee@example.com.
// v139 — the SECONDARY ADMIN (6th role) joins: "manle agr secondary admin
// bnaya toh usko bhi employee me login krwa bs" — same one-tap flow, and
// their login lands on the permission-gated admin console row.
const DEMO_ROLES = [
  { role: "Recruiter", icon: User, email: "recruiter@example.com", password: "Recruiter@123", tone: "emerald" },
  { role: "Manager", icon: UsersRound, email: "manager@example.com", password: "Manager@123", tone: "violet" },
  { role: "Admin", icon: UserCog, email: "admin@example.com", password: "Admin@12345", tone: "slate" },
  { role: "Super Admin", icon: ShieldCheck, email: "superadmin@example.com", password: "Super@12345", tone: "indigo" },
  { role: "Employee", icon: Briefcase, email: "employee@example.com", password: "Employee@123", tone: "sky" },
  { role: "Secondary Admin", icon: KeyRound, email: "secondary@example.com", password: "Secondary@123", tone: "rose" },
] as const;

export function LoginPage() {
  const { login } = useAuth();
  const [orgName, setOrgName] = useState("Demo Healthcare Staffing");
  const [email, setEmail] = useState("recruiter@example.com");
  const [password, setPassword] = useState("Recruiter@123");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen bg-background">
      {/* ============ Left brand panel (desktop only) ============ */}
      <div className="relative hidden w-[46%] flex-col justify-between overflow-hidden bg-slate-950 p-10 lg:flex xl:p-14">
        {/* Emerald gradient glow */}
        <div className="absolute inset-0 brand-gradient opacity-95" />
        <div className="absolute inset-0 bg-grid-faint" />
        <div className="absolute -right-32 -top-32 h-96 w-96 rounded-full bg-white/10 blur-3xl" />
        <div className="absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-emerald-300/20 blur-3xl" />

        {/* Brand */}
        <div className="relative">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 backdrop-blur">
              <Stethoscope className="h-6 w-6 text-white" />
            </div>
            <div>
              <p className="text-base font-bold tracking-tight text-white">Healthcare Staffing ATS</p>
              <p className="text-xs font-medium text-emerald-100/80">Agency recruiting, refined</p>
            </div>
          </div>
        </div>

        {/* Value props */}
        <div className="relative space-y-7">
          <h1 className="max-w-md text-3xl font-bold leading-tight tracking-tight text-white xl:text-4xl">
            Place more clinicians,
            <br />
            <span className="text-emerald-200">with less friction.</span>
          </h1>
          <div className="space-y-4">
            {[
              { icon: BarChart3, title: "Pipeline intelligence", desc: "Funnel, submissions and deal sheets in one view" },
              { icon: Zap, title: "Deal sheet built-in", desc: "Bill rate to gross margin, instantly" },
              { icon: ShieldCheck, title: "Tenant-isolated by design", desc: "Your data, your agency — always separated" },
            ].map((f) => (
              <div key={f.title} className="flex items-start gap-3.5">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/12 backdrop-blur">
                  <f.icon className="h-4.5 w-4.5 text-emerald-100" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-white">{f.title}</p>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-emerald-100/75">{f.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer note */}
        <div className="relative">
          <p className="text-xs font-medium text-emerald-100/60">
            Trusted by healthcare staffing agencies across the US
          </p>
        </div>
      </div>

      {/* ============ Right form panel ============ */}
      <div className="flex flex-1 items-center justify-center bg-gradient-to-br from-slate-50 via-white to-emerald-50/40 p-6 sm:p-10">
        <div className="w-full max-w-md animate-rise">
          {/* Mobile brand (visible when left panel is hidden) */}
          <div className="mb-8 flex flex-col items-center gap-3 text-center lg:hidden">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-lg shadow-emerald-600/25">
              <Activity className="h-7 w-7" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">Healthcare Staffing ATS</h1>
              <p className="mt-0.5 text-sm text-muted-foreground">Sign in to your recruiting workspace</p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-7 shadow-xl shadow-slate-200/50 sm:p-8">
            <div className="mb-6">
              <h2 className="text-lg font-bold tracking-tight text-slate-900">Welcome back</h2>
              <p className="mt-1 text-sm text-muted-foreground">Enter your credentials to continue</p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <Alert variant="destructive" className="animate-in fade-in-0">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              {/* v48 — one-tap demo role prefill · v89 — 4 roles · v136 — 5
                  (Employee joins; 3+2 grid so every label keeps its room)
                  · v139 — 6 roles (Secondary Admin joins; 3+3 grid) */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {DEMO_ROLES.map((r) => {
                  const active = email === r.email;
                  const Icon = r.icon;
                  return (
                    <button
                      key={r.role}
                      type="button"
                      onClick={() => { setEmail(r.email); setPassword(r.password); }}
                      className={cn(
                        "flex flex-col items-center gap-1 rounded-lg border p-2 text-[11px] font-semibold transition-all",
                        active
                          ? r.tone === "violet"
                            ? "border-violet-400 bg-violet-50 text-violet-700 ring-1 ring-violet-200"
                            : r.tone === "emerald"
                            ? "border-emerald-400 bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                            : r.tone === "indigo"
                            ? "border-indigo-400 bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200"
                            : r.tone === "sky"
                            ? "border-sky-400 bg-sky-50 text-sky-700 ring-1 ring-sky-200"
                            : r.tone === "rose"
                            ? "border-rose-400 bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                            : "border-slate-400 bg-slate-50 text-slate-700 ring-1 ring-slate-200"
                          : "border-slate-200 text-slate-500 hover:border-slate-300 hover:bg-slate-50"
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      {r.role}
                    </button>
                  );
                })}
              </div>
              <div className="space-y-2">
                <Label htmlFor="org" className="text-[13px] font-medium">Organization name</Label>
                <div className="relative">
                  <Building2 className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    id="org"
                    type="text"
                    placeholder="Your agency name"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    className="h-10 border-slate-200 pl-9 shadow-none transition-all placeholder:text-slate-400 focus-visible:border-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20"
                    required
                    autoComplete="organization"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="email" className="text-[13px] font-medium">Email</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    id="email"
                    type="email"
                    placeholder="you@agency.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="h-10 border-slate-200 pl-9 shadow-none transition-all placeholder:text-slate-400 focus-visible:border-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20"
                    required
                    autoComplete="email"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="password" className="text-[13px] font-medium">Password</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    id="password"
                    type="password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="h-10 border-slate-200 pl-9 shadow-none transition-all placeholder:text-slate-400 focus-visible:border-emerald-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20"
                    required
                    autoComplete="current-password"
                  />
                </div>
              </div>
              <Button
                type="submit"
                className="h-10 w-full bg-emerald-600 font-semibold text-white shadow-sm shadow-emerald-600/25 transition-all hover:bg-emerald-700 hover:shadow-md hover:shadow-emerald-600/30 active:scale-[0.99]"
                disabled={loading}
              >
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  "Sign in"
                )}
              </Button>
            </form>

            <div className="mt-6 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-3.5 text-xs leading-relaxed text-slate-500">
              <p className="mb-1 font-semibold text-slate-700">Demo credentials</p>
              <p>Recruiter — <span className="font-mono text-slate-600">recruiter@example.com / Recruiter@123</span></p>
              <p>Manager — <span className="font-mono text-slate-600">manager@example.com / Manager@123</span></p>
              <p>Admin — <span className="font-mono text-slate-600">admin@example.com / Admin@12345</span></p>
              {/* v89 — ADDITIVE: super admin demo creds */}
              <p>Super Admin — <span className="font-mono text-slate-600">superadmin@example.com / Super@12345</span></p>
              {/* v136 — the employee demo creds (5th quick-role) */}
              <p>Employee — <span className="font-mono text-slate-600">employee@example.com / Employee@123</span></p>
              {/* v139 — the secondary admin demo creds (6th quick-role) */}
              <p>Secondary Admin — <span className="font-mono text-slate-600">secondary@example.com / Secondary@123</span></p>
            </div>
          </div>

          <p className="mt-6 text-center text-xs text-muted-foreground">
            Multi-tenant healthcare staffing platform • Tenant-isolated by design
          </p>
        </div>
      </div>
    </div>
  );
}
