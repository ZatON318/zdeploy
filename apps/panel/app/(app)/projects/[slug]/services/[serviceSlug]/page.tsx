import { and, desc, eq } from "drizzle-orm";
import { ArrowLeft, GitBranch, Play, Server as ServerIcon, TerminalSquare, Trash2 } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

import {
  deployments,
  domains,
  environments,
  getDb,
  portAllocations,
  projects,
  servers,
  services,
} from "@zdeploy/db";
import { serviceConfigSchema, serviceSourceSchema } from "@zdeploy/shared";

import { deleteDomainAction, deployAction } from "../actions";
import { DomainForm } from "./domain-form";

export const dynamic = "force-dynamic";

export default async function ServicePage({
  params,
}: {
  params: Promise<{ slug: string; serviceSlug: string }>;
}) {
  const { slug, serviceSlug } = await params;
  const db = getDb();

  const [row] = await db
    .select({ service: services, environment: environments, project: projects })
    .from(services)
    .innerJoin(environments, eq(services.environmentId, environments.id))
    .innerJoin(projects, eq(environments.projectId, projects.id))
    .where(and(eq(projects.slug, slug), eq(services.slug, serviceSlug)))
    .limit(1);

  if (!row) notFound();

  const { service, project, environment } = row;

  const server = service.serverId
    ? (
        await db.select().from(servers).where(eq(servers.id, service.serverId)).limit(1)
      )[0] ?? null
    : null;

  const allocations = await db
    .select()
    .from(portAllocations)
    .where(eq(portAllocations.serviceId, service.id));

  const domainRows = await db
    .select()
    .from(domains)
    .where(eq(domains.serviceId, service.id))
    .orderBy(domains.host);

  const deploymentRows = await db
    .select()
    .from(deployments)
    .where(eq(deployments.serviceId, service.id))
    .orderBy(desc(deployments.createdAt))
    .limit(10);

  const sourceParsed = serviceSourceSchema.safeParse(service.source);
  const configParsed = serviceConfigSchema.safeParse(service.config);
  const source = sourceParsed.success ? sourceParsed.data : null;
  const config = configParsed.success ? configParsed.data : null;

  const isBusy = deploymentRows.some((deployment) =>
    ["queued", "building", "deploying"].includes(deployment.status),
  );

  const bluePort = allocations.find((allocation) => allocation.slot === "blue")?.port;
  const greenPort = allocations.find((allocation) => allocation.slot === "green")?.port;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href={`/projects/${project.slug}`}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          {project.name}
        </Link>
      </div>

      <PageHeader
        title={service.name}
        description={source?.repoUrl ?? "Image-based service"}
        actions={
          <form action={deployAction}>
            <input type="hidden" name="serviceId" value={service.id} />
            <Button type="submit" disabled={!server?.agentUrl || isBusy}>
              <Play />
              {isBusy ? "Deployment in progress" : "Deploy"}
            </Button>
          </form>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={service.status} />
        <Badge variant="muted">{environment.name}</Badge>
        <Badge variant="outline">{service.type}</Badge>
        {service.activeSlot ? <Badge variant="muted">active: {service.activeSlot}</Badge> : null}
      </div>

      {!server?.agentUrl ? (
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          This service&apos;s server has no agent URL. Add one on the{" "}
          <Link href="/servers" className="underline">
            Servers page
          </Link>
          .
        </div>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Deployments</CardTitle>
            <Badge variant="muted">{deploymentRows.length}</Badge>
          </CardHeader>
          <CardContent className="p-0 pb-1">
            {deploymentRows.length === 0 ? (
              <div className="px-5 pb-5">
                <EmptyState
                  icon={TerminalSquare}
                  title="No deployments yet"
                  description="Press Deploy to queue the first build. Logs stream on the deployment page."
                />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Deployment</TableHead>
                    <TableHead>Slot</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Created</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {deploymentRows.map((deployment) => (
                    <TableRow key={deployment.id}>
                      <TableCell>
                        <Link
                          href={`/deployments/${deployment.id}`}
                          className="font-mono text-xs text-foreground underline-offset-4 hover:underline"
                        >
                          {deployment.id.slice(0, 8)}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <Badge variant="muted">{deployment.slot}</Badge>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={deployment.status} />
                      </TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground">
                        {formatDate(deployment.createdAt)}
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
            <CardTitle>Configuration</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <ServerIcon className="size-3.5" /> Server
              </span>
              <span className="text-foreground">{server?.name ?? "none"}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <GitBranch className="size-3.5" /> Branch
              </span>
              <code className="font-mono text-xs text-foreground">{source?.branch ?? "main"}</code>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Dockerfile</span>
              <code className="font-mono text-xs text-foreground">
                {config?.dockerfile ?? "Dockerfile"}
              </code>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Context</span>
              <code className="font-mono text-xs text-foreground">{config?.context ?? "."}</code>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Container port</span>
              <code className="font-mono text-xs text-foreground">{config?.internalPort ?? 80}</code>
            </div>
            <div className="border-t border-border/70 pt-3">
              <p className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">
                Host ports
              </p>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Blue</span>
                <Badge variant={service.activeSlot === "blue" ? "success" : "muted"}>
                  {bluePort ?? "—"}
                </Badge>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Green</span>
                <Badge variant={service.activeSlot === "green" ? "success" : "muted"}>
                  {greenPort ?? "—"}
                </Badge>
              </div>
            </div>
            {service.activeDeploymentId ? (
              <Link
                href={`/deployments/${service.activeDeploymentId}`}
                className={cn(
                  buttonVariants({ variant: "secondary", size: "sm" }),
                  "mt-2 w-full",
                )}
              >
                Active deployment
              </Link>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>Domains</CardTitle>
          <Badge variant="muted">{domainRows.length}</Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          {domainRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No domains yet. Add one below; the edge routes it to this service&apos;s active
              blue/green slot.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Host</TableHead>
                  <TableHead>TLS</TableHead>
                  <TableHead>Target port</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {domainRows.map((domain) => (
                  <TableRow key={domain.id}>
                    <TableCell className="font-mono text-xs text-foreground">
                      {domain.host}
                    </TableCell>
                    <TableCell>
                      <Badge variant={domain.tls === "letsencrypt" ? "default" : "muted"}>
                        {domain.tls === "letsencrypt"
                          ? "Let's Encrypt"
                          : domain.tls === "external"
                            ? "External TLS"
                            : "HTTP only"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="muted">
                        {service.activeSlot === "blue" ? bluePort : greenPort}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <form action={deleteDomainAction} className="inline-flex">
                        <input type="hidden" name="domainId" value={domain.id} />
                        <input type="hidden" name="projectSlug" value={project.slug} />
                        <input type="hidden" name="serviceSlug" value={service.slug} />
                        <Button type="submit" variant="danger" size="sm">
                          <Trash2 />
                          Remove
                        </Button>
                      </form>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          <div className="border-t border-border/70 pt-4">
            <DomainForm
              serviceId={service.id}
              projectSlug={project.slug}
              serviceSlug={service.slug}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
