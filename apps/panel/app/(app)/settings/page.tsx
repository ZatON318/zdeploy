import { LogOut } from "lucide-react";

import { logoutAction } from "@/app/actions/auth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requireUser } from "@/lib/auth/session";
import { getInstallId, getSetting } from "@/lib/instance";

import { APP_VERSION, PORT_RANGES, WG_DEFAULTS } from "@zdeploy/shared";

export const metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requireUser();
  const installId = await getInstallId();
  const edgeMode = (await getSetting<string>("edge_mode")) ?? "unknown";

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Instance identity, reserved resources and session." />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Instance</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Version</span>
              <Badge variant="muted">v{APP_VERSION}</Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Install ID</span>
              <code className="max-w-[220px] truncate rounded bg-white/[0.04] px-1.5 py-0.5 font-mono text-xs text-foreground">
                {installId ?? "not initialised"}
              </code>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Edge mode</span>
              <span className="capitalize text-foreground">{edgeMode}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Panel URL</span>
              <span className="text-foreground">{process.env.APP_URL ?? "http://localhost:3000"}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Session</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Signed in as</span>
              <span className="text-foreground">{user.email}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Role</span>
              <Badge variant="outline">{user.role}</Badge>
            </div>
            <form action={logoutAction}>
              <Button type="submit" variant="secondary">
                <LogOut />
                Sign out
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Reserved resources</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Node host ports</span>
              <code className="font-mono text-xs text-foreground">
                {PORT_RANGES.appHostPorts.start}–{PORT_RANGES.appHostPorts.end}
              </code>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Edge stream ports</span>
              <code className="font-mono text-xs text-foreground">
                {PORT_RANGES.edgeStreamPorts.start}–{PORT_RANGES.edgeStreamPorts.end}
              </code>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">WireGuard subnet</span>
              <code className="font-mono text-xs text-foreground">{WG_DEFAULTS.subnet}</code>
            </div>
            <p className="pt-1 text-xs text-muted-foreground">
              Ports are only handed out after checking real bindings on the node; nothing is reserved
              blindly.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Coexistence rules</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>ZDeploy only modifies Docker resources carrying its managed label and install id.</p>
            <p>Unmanaged containers (Portainer, existing stacks) are read-only in the console.</p>
            <p>Container, network, volume and compose names are prefixed with zdeploy-.</p>
            <p>App slots bind to the WireGuard address, not 0.0.0.0.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
