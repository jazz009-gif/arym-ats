"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch, type SettingsData } from "@/lib/api-client";
import { useAuth } from "@/lib/auth-context";
// v155 — Billing briefly lived inside Settings; v157 — Billing is a TOP-LEVEL
//        tab again and Settings is trimmed to the identity + security core:
//        the Clients / Email Sending / AI Parsing cards are GONE ("clients
//        bhi htao setting se, email sending bhi htao … super admin se connect
//        krlenge, ai parsing bhi hta") — their backend endpoints stay for the
//        super admin. The integrations cards, the console tools, the pipeline
//        settings, the feature flags and the deal-sheet finance card were
//        removed across v155–v157.
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Building2, User, AlertCircle, Plus, UsersRound } from "lucide-react";
import { toast } from "sonner";

export function Settings() {
  const { user } = useAuth();
  const [data, setData] = useState<SettingsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<SettingsData>("/api/v1/settings")
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <SettingsSkeleton />;
  if (error)
    return (
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  if (!data || !user) return null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">Settings</h2>
        <p className="text-sm text-muted-foreground">Manage your organization and preferences</p>
      </div>

      {/* v156 — Organization: naam + LOGO picture + website + LinkedIn
          ("organisation me naam aur logo ke picture aur fir usje baad company
          website, linkedin") — saves for real via /settings/org-profile */}
      <OrganizationCard initial={data.organization} />

      {/* v156 — Profile: the phone number joins ("profile me number bhi add
          krna"); the email is VERIFIED-LOCKED ("verify hone ke baad uska email
          aese change nhi hoga") */}
      <ProfileCard user={user} />

      {/* v157 — SECURITY, the only admin card left here: active logins are
          the ADMIN ACCOUNTS' sessions (the admin + the secondary admin) and
          the primary admin can TERMINATE the other's device; the password
          change is verified by an emailed code. Clients / Email Sending /
          AI Parsing moved out ("super admin se connect krlenge") — Billing
          is its own top-level tab now. */}
      {user.role === "admin" && <SecurityCard />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* v156 — Organization: name / logo picture / website / LinkedIn       */
/* ------------------------------------------------------------------ */

function OrganizationCard({ initial }: { initial: SettingsData["organization"] }) {
  const [name, setName] = useState(initial.name);
  const [website, setWebsite] = useState(initial.website || "");
  const [linkedin, setLinkedin] = useState(initial.linkedin || "");
  const [logo, setLogo] = useState<string>(initial.logo || "");
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  function pickLogo(file: File | undefined) {
    if (!file) return;
    if (file.size > 300 * 1024) return toast.error("Logo must be under 300 KB");
    const reader = new FileReader();
    reader.onload = () => setLogo(String(reader.result || ""));
    reader.readAsDataURL(file);
  }

  async function save() {
    setSaving(true);
    try {
      const next = await apiFetch<{ name: string; website: string; linkedin: string; logo: string }>("/api/v1/settings/org-profile", {
        method: "PATCH",
        body: JSON.stringify({ name, website, linkedin, logo }),
      });
      setName(next.name); setWebsite(next.website); setLinkedin(next.linkedin); setLogo(next.logo);
      toast.success("Organization profile saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save");
    } finally { setSaving(false); }
  }

  return (
    <Card className="border-slate-200">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Building2 className="h-5 w-5 text-emerald-600" />
          <CardTitle className="text-base">Organization</CardTitle>
        </div>
        <p className="text-sm text-muted-foreground">Your agency&apos;s identity — shown across ARYM and on billing receipts.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-4">
          {logo ? (
            <img src={logo} alt="Organization logo" className="h-14 w-14 rounded-xl border border-slate-200 object-cover" />
          ) : (
            <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-slate-400">
              <Building2 className="h-6 w-6" />
            </div>
          )}
          <div className="space-y-1.5">
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => pickLogo(e.target.files?.[0])} />
            <Button variant="outline" size="sm" className="h-8" onClick={() => fileRef.current?.click()}>
              <Plus className="mr-1.5 h-3.5 w-3.5" /> Upload logo
            </Button>
            {logo && (
              <button type="button" className="block text-xs text-red-500 hover:text-red-700" onClick={() => setLogo("")}>
                Remove logo
              </button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="org_name">Organization name</Label>
            <Input id="org_name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="org_slug">Slug</Label>
            <Input id="org_slug" defaultValue={initial.slug} disabled />
          </div>
          <div className="space-y-2">
            <Label htmlFor="org_website">Company website</Label>
            <Input id="org_website" placeholder="https://youragency.com" value={website} onChange={(e) => setWebsite(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="org_linkedin">LinkedIn</Label>
            <Input id="org_linkedin" placeholder="https://linkedin.com/company/…" value={linkedin} onChange={(e) => setLinkedin(e.target.value)} />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={initial.is_active ? "default" : "secondary"}
            className={initial.is_active ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100" : ""}>
            {initial.is_active ? "Active" : "Inactive"}
          </Badge>
        </div>
        <div className="flex justify-end">
          <Button onClick={save} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700">
            {saving ? "Saving…" : "Save organization"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* v156 — Profile: phone number + the verified-locked email            */
/* ------------------------------------------------------------------ */

function ProfileCard({ user }: { user: { first_name: string; last_name: string; email: string; role: string } }) {
  const [firstName, setFirstName] = useState(user.first_name);
  const [lastName, setLastName] = useState(user.last_name);
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<{ first_name?: string; last_name?: string; phone?: string }>("/api/v1/settings/my-profile")
      .then((p) => { setFirstName(p.first_name || user.first_name); setLastName(p.last_name || user.last_name); setPhone(p.phone || ""); })
      .catch(() => {});
  }, [user.first_name, user.last_name]);

  async function save() {
    setSaving(true);
    try {
      await apiFetch("/api/v1/settings/my-profile", {
        method: "PATCH",
        body: JSON.stringify({ first_name: firstName, last_name: lastName, phone }),
      });
      toast.success("Profile saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save");
    } finally { setSaving(false); }
  }

  return (
    <Card className="border-slate-200">
      <CardHeader>
        <div className="flex items-center gap-2">
          <User className="h-5 w-5 text-blue-600" />
          <CardTitle className="text-base">Profile</CardTitle>
        </div>
        <p className="text-sm text-muted-foreground">
          Your contact details. The email is verified and can&apos;t be changed here.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="first_name">First name</Label>
            <Input id="first_name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="last_name">Last name</Label>
            <Input id="last_name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <div className="flex items-center gap-2">
              <Input id="email" type="email" defaultValue={user.email} disabled />
              <Badge variant="outline" className="shrink-0 border-emerald-200 bg-emerald-50 text-emerald-700">Verified</Badge>
            </div>
            <p className="text-[11px] text-muted-foreground">Verified email — it can&apos;t be changed here.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="phone">Phone number</Label>
            <Input id="phone" type="tel" placeholder="+1 (555) 000-0000" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="role">Role</Label>
            <Input id="role" defaultValue={user.role} disabled />
          </div>
        </div>
        <div className="flex justify-end">
          <Button onClick={save} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700">
            {saving ? "Saving…" : "Save profile"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}




/* ------------------------------------------------------------------ */
/* Admin: Security — active logins + verified password change (v156)   */
/* ------------------------------------------------------------------ */

interface LoginSession {
  id: string;
  name: string;
  email: string;
  role: string;
  device: string;
  ip: string;
  created_at: string;
  last_active_at: string;
  /** v157 — the list is the admin accounts' logins; this badges Anita's row */
  is_secondary_admin?: boolean;
}

function SecurityCard() {
  const [sessions, setSessions] = useState<LoginSession[]>([]);
  const [curPw, setCurPw] = useState("");
  const [newPw, setNewPw] = useState("");
  // v157 — the EMAIL VERIFICATION code ("change password pr verify chahiye
  // uske email se"): send → a 6-digit code lands in the admin's inbox (the
  // demo renders the mock email inline) → enter it with the current password.
  const [emailCode, setEmailCode] = useState("");
  const [mockEmail, setMockEmail] = useState<{ email: string; code: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => {
    apiFetch<LoginSession[]>("/api/v1/auth/sessions").then(setSessions).catch(() => {});
  };
  useEffect(() => { load(); }, []);

  async function sendCode() {
    setBusy(true);
    try {
      const res = await apiFetch<{ sent: boolean; email: string; demo_code: string; expires_in_min: number }>("/api/v1/auth/send-password-code", { method: "POST" });
      setMockEmail({ email: res.email, code: res.demo_code });
      setEmailCode("");
      toast.success(`Verification code emailed to ${res.email}`);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send the code");
      return false;
    } finally { setBusy(false); }
  }

  async function revoke(id: string) {
    try {
      await apiFetch(`/api/v1/auth/sessions/${id}`, { method: "DELETE" });
      toast.success("Session terminated — that device is logged out");
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to revoke");
    }
  }

  // v158 — "jab wo change password pr click krta h toh tb verification code
  // aye uske email opr tb wo naya password dale": the FIRST click on Change
  // password emails the code (the demo email appears + the code field
  // opens), the SECOND click with the code + the new password switches it.
  async function changePassword() {
    if (newPw.length < 8) return toast.error("New password must be 8+ characters");
    if (!mockEmail) {
      await sendCode();
      return;
    }
    if (!emailCode.trim()) return toast.error("Enter the verification code from your email first");
    setBusy(true);
    try {
      await apiFetch("/api/v1/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ current_password: curPw, new_password: newPw, email_code: emailCode.trim() }),
      });
      toast.success("Password changed (verified by email) — all devices logged out, login again with the new password");
      setCurPw(""); setNewPw(""); setEmailCode(""); setMockEmail(null);
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally { setBusy(false); }
  }

  const roleLabel = (r: string) => r.replace("_", " ");

  return (
    <Card className="border-slate-300">
      <CardHeader>
        <div className="flex items-center gap-2">
          <UsersRound className="h-5 w-5 text-emerald-600" />
          <CardTitle className="text-base">Security</CardTitle>
          <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-700 text-xs">Admin only</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          {/* v157 — "active logins session admin ke aur secondary admin ke yaha
              dikhega aur wo terminate bhi kr sakta h dusre ke": the list is the
              admin accounts' sessions, and the primary admin can terminate the
              secondary admin's device too. One login per account. */}
          The admin&apos;s and the secondary admin&apos;s active sessions — the primary admin can terminate either device. One login per account: a new sign-in signs the older device out.
        </p>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Active logins — the admin accounts */}
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-slate-900">Active logins — admin accounts ({sessions.length})</h4>
          <p className="text-xs text-muted-foreground">The primary admin&apos;s and the secondary admin&apos;s open sessions. Terminate anything you don&apos;t recognize.</p>
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-100">
            {sessions.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">No active sessions yet — they appear as admins sign in.</p>}
            {sessions.map((sess) => (
              <div key={sess.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-900">
                    {sess.name}
                    <span className="ml-2 text-xs font-normal text-slate-400">{sess.email}</span>
                    {sess.is_secondary_admin && (
                      <Badge variant="outline" className="ml-2 border-violet-200 bg-violet-50 text-[10px] text-violet-700">Secondary admin</Badge>
                    )}
                  </p>
                  <p className="text-xs text-slate-500">
                    <span className="capitalize">{roleLabel(sess.role)}</span> · {sess.device} · IP <span className="font-mono">{sess.ip}</span> · since{" "}
                    {new Date(sess.created_at.endsWith("Z") ? sess.created_at : sess.created_at + "Z").toLocaleString()} · last active{" "}
                    {new Date(sess.last_active_at.endsWith("Z") ? sess.last_active_at : sess.last_active_at + "Z").toLocaleTimeString()}
                  </p>
                </div>
                <button className="text-xs text-red-500 hover:text-red-700" onClick={() => revoke(sess.id)}>
                  Terminate
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Change password — the FIRST click emails the verification code
            (v158: "jab change password pr click krta h tb verification code
            aye uske email opr tb wo naya password dale"), the SECOND click
            with the code finishes the switch */}
        <div className="space-y-2 border-t border-slate-100 pt-4">
          <h4 className="text-sm font-semibold text-slate-900">Change my password</h4>
          <p className="text-xs text-muted-foreground">
            Click Change password — a 6-digit code lands in your email; enter it with your current password and the new one to switch. The email stays verified-locked.
          </p>
          {mockEmail && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-emerald-800">Demo email preview</p>
                  <p className="mt-1 text-slate-600">
                    <span className="font-medium">To:</span> {mockEmail.email} · <span className="font-medium">From:</span> ARYM Security &lt;security@arym.com&gt;
                  </p>
                  <p className="mt-1 text-slate-700">
                    Your ARYM password verification code is <span className="font-mono text-base font-bold tracking-widest text-emerald-800">{mockEmail.code}</span> — it expires in 10 minutes and works once.
                  </p>
                </div>
                <button className="shrink-0 rounded border border-emerald-200 bg-white px-2 py-1 text-[11px] text-emerald-700 hover:bg-emerald-50" onClick={sendCode} disabled={busy}>
                  Resend
                </button>
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Input value={curPw} onChange={(e) => setCurPw(e.target.value)} placeholder="Current password" type="password" className="h-8 text-xs" />
            <Input value={newPw} onChange={(e) => setNewPw(e.target.value)} placeholder="New password (8+)" type="password" className="h-8 text-xs" />
            {mockEmail && (
              <Input value={emailCode} onChange={(e) => setEmailCode(e.target.value)} placeholder="Email code (6 digits)" inputMode="numeric" className="h-8 text-xs" />
            )}
            <Button size="sm" className="h-8 bg-slate-900 hover:bg-slate-800" onClick={changePassword} disabled={busy}>
              {mockEmail ? "Verify & change password" : "Change password"}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function SettingsSkeleton() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Skeleton className="h-7 w-32" />
        <Skeleton className="mt-1 h-4 w-64" />
      </div>
      {Array.from({ length: 4 }).map((_, i) => (
        <Card key={i} className="border-slate-200">
          <CardHeader><Skeleton className="h-5 w-40" /></CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
