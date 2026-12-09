import { desc } from "drizzle-orm";
import { Info, Plus, Server } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";

import { getDb, servers, type Server as ServerRow } from "@zdeploy/db";
import { ServerForm } from "./server-form";

export const metadata = { title: "Servers" };
export const dynamic = "force-dynamic";

function statusBadge(status: ServerRow["status"]) {
  switch (status) {
    case "online":
      return <Badge variant="success">online</Badge>;
    case "offline":
      return <Badge variant="muted">offline</Badge>;
    case "unreachable":
      return <Badge variant="danger">unreachable</Badge>;
    default:
      return <Badge variant="warning">pending</Badge>;
  }
}

export default async function ServersPage() {
  const rows = await getDb().select().from(servers).orderBy(desc(servers.createdAt));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Servers"
        description="Nodes that run your containers. Each one joins the WireGuard mesh and dials the core."
        actions={
          <button
            type="button"
            disabled
            title="Agent onboarding arrives in milestone 1"
            className={buttonVariants({ variant: "secondary" })}
          >
            <Plus />
            Generate install command
          </button>
        }
      />

      <Alert variant="info">
        Adding a server now only reserves its record. The node agent, WireGuard onboarding and port
        allocation arrive in milestone 1 — nothing is installed or opened on the machine yet.
      </Alert>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          {rows.length === 0 ? (
            <CardContent>
              <EmptyState
                icon={Server}
                title="No servers yet"
                description="Register the machine that will run your containers. In M1 this creates a WarpScape peer and prints a one-line installer."
              />
            </CardContent>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>WireGuard IP</TableHead>
                  <TableHead>Port range</TableHead>
                  <TableHead className="text-right">Added</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((server) => (
                  <TableRow key={server.id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <span className="flex size-8 items-center justify-center rounded-lg border border-border bg-elevated">
                          <Server className="size-4 text-indigo-300" />
                        </span>
                        <div>
                          <p className="font-medium text-foreground">{server.name}</p>
                          <p className="text-xs text-muted-foreground">{server.slug}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>{statusBadge(server.status)}</TableCell>
                    <TableCell>
                      {server.wgIp ? (
                        <code className="rounded bg-white/[0.04] px-1.5 py-0.5 font-mono text-xs text-foreground">
                          {server.wgIp}
                        </code>
                      ) : (
                        <span className="text-muted-foreground">assigned at onboarding</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {server.portRangeStart}–{server.portRangeEnd}
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground">
                      {formatDate(server.createdAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Register a server</CardTitle>
            </CardHeader>
            <CardContent>
              <ServerForm />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>How onboarding will work</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <p className="flex gap-2">
                <Info className="mt-0.5 size-4 shrink-0 text-indigo-300" />
                The core asks WarpScape for a peer, the agent joins the mesh and registers itself
                over the tunnel.
              </p>
              <p>
                Install tokens are single-use and shown once. Reimaging a node means removing it here
                and creating a fresh peer.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
