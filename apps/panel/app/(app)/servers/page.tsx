import { desc } from "drizzle-orm";
import { Plus, Server } from "lucide-react";
import Link from "next/link";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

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
          <Link href="#add-server" className={cn(buttonVariants({ variant: "secondary" }))}>
            <Plus />
            Add server
          </Link>
        }
      />

      <Alert variant="info">
        Register the machine and point the core at its agent. The core generates a one-time bearer
        token shown after you add the server; start{" "}
        <code className="font-mono text-xs">zdeploy-agent</code> with it. Host ports bind to the
        WireGuard address, or to 127.0.0.1 when no WG IP is set.
      </Alert>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          {rows.length === 0 ? (
            <CardContent>
              <EmptyState
                icon={Server}
                title="No servers yet"
                description="Register the machine that runs your containers, then start its agent with the generated token."
              />
            </CardContent>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Agent</TableHead>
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
                      {server.agentUrl ? (
                        <code className="rounded bg-white/[0.04] px-1.5 py-0.5 font-mono text-xs text-foreground">
                          {server.agentUrl.replace(/^https?:\/\//, "")}
                        </code>
                      ) : (
                        <span className="text-muted-foreground">not configured</span>
                      )}
                    </TableCell>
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
          <Card id="add-server" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>Register a server</CardTitle>
            </CardHeader>
            <CardContent>
              <ServerForm />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Agent model</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <p>
                The agent exposes a small token-protected API. The core pushes deploy jobs to it
                over WireGuard; nothing on the node listens publicly.
              </p>
              <p>
                Tokens are encrypted at rest with <code className="font-mono text-xs">APP_SECRET</code>{" "}
                and shown only once at creation.
              </p>
              <p>
                WarpScape peer onboarding replaces manual URLs and tokens in milestone 2.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
