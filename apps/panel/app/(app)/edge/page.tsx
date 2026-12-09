import { count, eq } from "drizzle-orm";
import { Globe2, Lock, Radio, Route } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";

import { domains, getDb, servers } from "@zdeploy/db";
import { getSetting } from "@/lib/instance";

export const metadata = { title: "Edge" };
export const dynamic = "force-dynamic";

const modeLabels: Record<string, string> = {
  dedicated: "Dedicated",
  "behind-proxy": "Behind proxy",
  attach: "Attached",
  unknown: "Not configured",
};

export default async function EdgePage() {
  const db = getDb();
  const [domainRow] = await db.select({ value: count() }).from(domains);
  const [edgeServerRow] = await db
    .select({ value: count() })
    .from(servers)
    .where(eq(servers.kind, "edge"));
  const edgeMode = await getSetting<string>("edge_mode");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Edge"
        description="The public face of the stack: nginx on the VPS that routes domains to services over WireGuard."
        actions={
          <Button disabled title="The edge agent ships in milestone 2">
            <Globe2 />
            Connect edge (M2)
          </Button>
        }
      />

      <Alert variant="info">
        The edge agent, nginx config reconciliation and ACME arrive in M2. The installer will detect
        what already owns ports 80/443 and pick dedicated, behind-proxy or attach mode automatically.
      </Alert>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Edge mode"
          value={modeLabels[edgeMode ?? "unknown"] ?? "Not configured"}
          hint="Decided at install"
          icon={Radio}
        />
        <StatCard label="Public routes" value={Number(domainRow?.value ?? 0)} icon={Route} />
        <StatCard label="Certificates" value={0} hint="ACME in M2" icon={Lock} />
        <StatCard label="Edge nodes" value={Number(edgeServerRow?.value ?? 0)} hint="None connected" icon={Globe2} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Routing</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-hidden rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="bg-white/[0.02] text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Domain</th>
                    <th className="px-4 py-2.5 font-medium">Upstream</th>
                    <th className="px-4 py-2.5 font-medium">TLS</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td colSpan={3} className="px-4 py-10 text-center text-sm text-muted-foreground">
                      No routes yet. Domains added to services will appear here.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>How 80/443 are chosen</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-start gap-3 rounded-lg border border-border bg-white/[0.02] p-3">
              <Badge>Dedicated</Badge>
              <p className="text-sm text-muted-foreground">
                Ports are free. The edge runs its own isolated nginx and owns ACME.
              </p>
            </div>
            <div className="flex items-start gap-3 rounded-lg border border-border bg-white/[0.02] p-3">
              <Badge variant="muted">Behind proxy</Badge>
              <p className="text-sm text-muted-foreground">
                An existing proxy owns TLS. The edge listens on 127.0.0.1:8080 and prints the vhost
                snippet you paste into it.
              </p>
            </div>
            <div className="flex items-start gap-3 rounded-lg border border-border bg-white/[0.02] p-3">
              <Badge variant="muted">Attach</Badge>
              <p className="text-sm text-muted-foreground">
                Keeps system nginx and adds one include file. The riskiest mode, hence M3.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
