#!/usr/bin/env python3
"""v94 — splice the IntegrationsCard out of settings.tsx (it MOVES to the
admin Clients page) and drop in a small ClientsMovedCard pointer instead.

Replaces lines 316..698 (1-indexed, inclusive) with:
  - kept interfaces: EmailConfig, AiConfig, IntegrationsData (without vms)
  - the new ClientsMovedCard
Everything before/after stays byte-identical.
"""
import io

PATH = "/home/z/my-project/src/components/ats/settings.tsx"
START = 316  # first line of the Clients section comment
END = 698    # closing brace of IntegrationsCard

NEW = '''/* ------------------------------------------------------------------ */
/* v94 — Clients / VMS / MSP settings MOVED to the Clients page        */
/* ------------------------------------------------------------------ */
/* The old IntegrationsCard (client fees + feeds + Excel import) used to
 * live here but /api/v1/integrations was never wired in the sandbox, so
 * the card never loaded. That whole hub now lives on the admin Clients
 * page — backed by the working /admin/client-connections store — with a
 * proper MSP fee per client and API / email-thread / manual connection
 * modes. Only a pointer card remains here.                            */

interface EmailConfig {
  provider: string; // sendgrid | smtp
  from_email: string;
  api_key: string;
  smtp_host: string;
  smtp_port: number;
}

interface AiConfig {
  provider: string;
  model: string;
  api_key: string;
  base_url: string;
}

interface IntegrationsData {
  email: EmailConfig;
  ai: AiConfig;
}

function ClientsMovedCard() {
  const { navigate } = useAppStore();
  return (
    <Card className="border-emerald-200 bg-emerald-50/40">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Building2 className="h-5 w-5 text-emerald-600" />
          <CardTitle className="text-base">Clients, VMS & MSP feeds</CardTitle>
          <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700 text-xs">Moved</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          Client / VMS / MSP settings — MSP fees, API & email-thread connections and the manual Excel import —
          now live on the <b>Clients</b> page, where they actually work. Jobs auto-link by client name there.
        </p>
      </CardHeader>
      <CardContent>
        <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => navigate("admin-clients")}>
          <Building2 className="mr-1.5 h-3.5 w-3.5" />Open the Clients page
        </Button>
      </CardContent>
    </Card>
  );
}
'''

with io.open(PATH, "r", encoding="utf-8") as f:
    lines = f.readlines()

assert "Admin: Clients (integrations + Excel import)" in lines[START], f"unexpected start: {lines[START]!r}"
assert lines[END - 1].rstrip() == "}", f"unexpected end: {lines[END-1]!r}"

out = lines[: START - 1] + [NEW] + lines[END:]
with io.open(PATH, "w", encoding="utf-8") as f:
    f.writelines(out)

print(f"spliced lines {START}..{END} -> ClientsMovedCard; file now {len(out)} lines")
