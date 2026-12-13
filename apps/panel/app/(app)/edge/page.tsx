import { count, desc, eq } from "drizzle-orm";
import { Globe2, Lock, Route, Server as ServerIcon } from "lucide-react";
import Link from "next/link";

import { StatusBadge } from "@/components/status-badge";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { getSetting } from "@/lib/instance";

import {
  domains,
  environments,
  getDb,
  projects,
  servers,
  services,
} from "@zdeploy/db";

import { EdgeForm } from "./edge-form";
import { SyncButton } from "./sync-button";

export const metadata = { title: "Edge" };
export const dynamic = "force-dynamic";

const tlsLabel: Record<string, string> = {
  letsencrypt: "Let's Encrypt",
  external: "External TLS",
  none: "HTTP only",
};

export default async function EdgePage() {
  const db = getDb();

  const edgeServers = await db
    .select()
    .from(servers)
    .where(eq(servers.kind, "edge"))
    .orderBy(desc(servers.createdAt));

  const [domainRow] = await db.select({ value: count() }).from(domains);

  const routeRows = await db
    .select({
      id: domains.id,
      host: domains.host,
      tls: domains.tls,
      serviceName: services.name,
      serviceSlug: services.slug,
      projectSlug: projects.slug,
    })
    .from(domains)
    .innerJoin(services, eq(domains.serviceId, services.id))
    .innerJoin(environments, eq(services.environmentId, environments.id))
    .innerJoin(projects, eq(environments.projectId, projects.id))
    .orderBy(domains.host);

  const [lastStatus, lastMessage, lastPushAt, acmeEmail] = await Promise.all([
    getSetting<string>("edge_last_status"),
    getSetting<string>("edge_last_message"),
    getSetting<string>("edge_last_push_at"),
    getSetting<string>("edge_acme_email"),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Edge"
        description="Public nginx on the VPS. The core pushes the full route set; the edge applies it and keeps the last good config."
        actions={<SyncButton />}
      />

      {lastStatus === "error" && lastMessage ? (
        <Alert variant="error">Last edge sync failed: {lastMessage}</Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Edge nodes"
          value={edgeServers.length}
          hint={edgeServers.filter((edge) => edge.status === "online").length + " online"}
          icon={Globe2}
        />
        <StatCard label="Public routes" value={Number(domainRow?.value ?? 0)} icon={Route} />
        <StatCard
          label="Certificates"
          value="Edge-managed"
          hint={acmeEmail ? `ACME: ${acmeEmail}` : "Set an ACME email"}
          icon={Lock}
        />
        <StatCard
          label="Last sync"
          value={lastStatus === "ok" ? "ok" : lastStatus ?? "never"}
          hint={lastPushAt ? formatDate(lastPushAt) : "No pushes yet"}
          icon={Route}
        />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          <CardHeader>
            <CardTitle>Edge nodes</CardTitle>
          </CardHeader>
          <CardContent className="p-0 pb-1">
            {edgeServers.length === 0 ? (
              <div className="px-5 pb-5">
                <EmptyState
                  icon={Globe2}
                  title="No edge registered"
                  description="Register the VPS edge on the right, then start it with the generated token."
                />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>API URL</TableHead>
                    <TableHead className="text-right">Last seen</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {edgeServers.map((edge) => (
                    <TableRow key={edge.id}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <ServerIcon className="size-4 text-indigo-300" />
                          <span className="font-medium text-foreground">{edge.name}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={edge.status} />
                      </TableCell>
                      <TableCell>
                        <code className="rounded bg-white/[0.04] px-1.5 py-0.5 font-mono text-xs text-foreground">
                          {edge.agentUrl?.replace(/^https?:\/\//, "") ?? "—"}
                        </code>
                      </TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground">
                        {edge.lastSeenAt ? formatDate(edge.lastSeenAt) : "never"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card id="register-edge" className="scroll-mt-6">
          <CardHeader>
            <CardTitle>Register edge</CardTitle>
          </CardHeader>
          <CardContent>
            <EdgeForm />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Public routes</CardTitle>
        </CardHeader>
        <CardContent className="p-0 pb-1">
          {routeRows.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyState
                icon={Route}
                title="No domains yet"
                description="Open a service and add a domain. Routes point at the service's active blue/green slot."
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Host</TableHead>
                  <TableHead>Service</TableHead>
                  <TableHead>TLS</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {routeRows.map((route) => (
                  <TableRow key={route.id}>
                    <TableCell className="font-mono text-xs text-foreground">{route.host}</TableCell>
                    <TableCell>
                      <Link
                        href={`/projects/${route.projectSlug}/services/${route.serviceSlug}`}
                        className="text-sm text-foreground underline-offset-4 hover:underline"
                      >
                        {route.serviceName}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge variant={route.tls === "letsencrypt" ? "default" : "muted"}>
                        {tlsLabel[route.tls] ?? route.tls}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Deploy the edge on the VPS</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <p>
            Run this on the VPS when port 80/443 is free (or set{" "}
            <code className="font-mono text-xs">EDGE_MODE=behind-proxy</code> to listen on
            127.0.0.1:8080 behind an existing proxy):
          </p>
          <pre className="overflow-x-auto rounded-lg border border-border bg-black/40 p-3 font-mono text-xs text-zinc-300">
{`cp .env.edge.example .env.edge
# EDGE_TOKEN=<token from registration>
# EDGE_EMAIL=ops@example.com
docker compose --env-file .env.edge -f docker-compose.edge.yml up -d --build`}
          </pre>
          <p>
            The edge API listens on <code className="font-mono text-xs">:8443</code>; firewall it to
            the core. In dedicated mode it owns ports 80/443 and requests certificates with
            certbot. In behind-proxy mode TLS stays with your existing proxy.
          </p>
          <p>
            Run <code className="font-mono text-xs">install/detect.sh</code> first if you are unsure
            what already owns 80/443.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
