import { count, isNotNull } from "drizzle-orm";
import { ArrowLeftRight, Cable, Network, ShieldCheck } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";

import { getDb, servers } from "@zdeploy/db";
import { WG_DEFAULTS } from "@zdeploy/shared";

export const metadata = { title: "Network" };
export const dynamic = "force-dynamic";

export default async function NetworkPage() {
  const [peerRow] = await getDb()
    .select({ value: count() })
    .from(servers)
    .where(isNotNull(servers.wgIp));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Network"
        description="WireGuard mesh and WarpScape integration. Everything the edge and the core reach goes through here."
        actions={
          <Button disabled title="WarpScape integration ships in milestone 2">
            <Cable />
            Connect WarpScape (M2)
          </Button>
        }
      />

      <Alert variant="info">
        ZDeploy never creates its own VPN or subnet. It asks WarpScape for peers on the existing
        10.8.0.0/24 hub and reuses the port-forward API for raw TCP/UDP routes.
      </Alert>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Hub" value={`${WG_DEFAULTS.hubIp}:${WG_DEFAULTS.listenPort}`} icon={Network} />
        <StatCard label="Subnet" value={WG_DEFAULTS.subnet} icon={ShieldCheck} />
        <StatCard label="Peers" value={Number(peerRow?.value ?? 0)} hint="Servers with a WG IP" icon={Cable} />
        <StatCard label="WarpScape API" value="Not connected" hint="M2" icon={ArrowLeftRight} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Integration surface</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <code className="font-mono text-xs text-foreground">POST /api/v1/peers</code>
              <Badge variant="muted">planned</Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <code className="font-mono text-xs text-foreground">GET /api/v1/peers/:id/config</code>
              <Badge variant="muted">planned</Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <code className="font-mono text-xs text-foreground">POST /api/v1/forwards</code>
              <Badge variant="muted">planned</Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <code className="font-mono text-xs text-foreground">GET /api/v1/status</code>
              <Badge variant="muted">planned</Badge>
            </div>
            <p className="pt-1 text-xs text-muted-foreground">
              Authenticated with an API key and scoped to peers tagged <code>zdeploy</code>.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Traffic paths</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              <span className="text-foreground">HTTP apps</span> — the edge proxies directly to
              <code className="mx-1 rounded bg-white/[0.04] px-1 py-0.5 font-mono text-xs">
                10.8.0.x:port
              </code>
              . No DNAT rules involved, so WarpScape forwards never collide with app routing.
            </p>
            <p>
              <span className="text-foreground">Raw TCP/UDP</span> — either an nginx stream route on
              the edge or a dedicated WarpScape DNAT rule, never both for the same port.
            </p>
            <p>
              <span className="text-foreground">Core UI and webhooks</span> — edge routes
              <code className="mx-1 rounded bg-white/[0.04] px-1 py-0.5 font-mono text-xs">
                deploy.example.com
              </code>
              to the panel over the tunnel. The panel is never exposed directly.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
