import { count, desc, eq } from "drizzle-orm";
import { Activity, Boxes, FolderKanban, Plus, Server } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

import { deployments, environments, getDb, projects, servers, services } from "@zdeploy/db";

export const metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

const deploymentBadge: Record<string, "success" | "warning" | "danger" | "muted"> = {
  running: "success",
  failed: "danger",
  building: "warning",
  deploying: "warning",
  queued: "muted",
  cancelled: "muted",
};

export default async function DashboardPage() {
  const db = getDb();

  const [projectRow] = await db.select({ value: count() }).from(projects);
  const [serviceRow] = await db.select({ value: count() }).from(services);
  const [serverRow] = await db.select({ value: count() }).from(servers);
  const [deploymentRow] = await db.select({ value: count() }).from(deployments);
  const [onlineRow] = await db
    .select({ value: count() })
    .from(servers)
    .where(eq(servers.status, "online"));

  const recentDeployments = await db
    .select({
      id: deployments.id,
      status: deployments.status,
      createdAt: deployments.createdAt,
      serviceName: services.name,
      projectName: projects.name,
      projectSlug: projects.slug,
    })
    .from(deployments)
    .innerJoin(services, eq(deployments.serviceId, services.id))
    .innerJoin(environments, eq(services.environmentId, environments.id))
    .innerJoin(projects, eq(environments.projectId, projects.id))
    .orderBy(desc(deployments.createdAt))
    .limit(5);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Your fleets, projects and deployments at a glance."
        actions={
          <>
            <Link href="/servers" className={cn(buttonVariants({ variant: "secondary" }))}>
              <Server />
              Add server
            </Link>
            <Link href="/projects" className={cn(buttonVariants())}>
              <Plus />
              New project
            </Link>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Projects" value={Number(projectRow?.value ?? 0)} icon={FolderKanban} />
        <StatCard label="Services" value={Number(serviceRow?.value ?? 0)} icon={Boxes} />
        <StatCard
          label="Servers"
          value={Number(serverRow?.value ?? 0)}
          hint={`${Number(onlineRow?.value ?? 0)} online`}
          icon={Server}
        />
        <StatCard
          label="Deployments"
          value={Number(deploymentRow?.value ?? 0)}
          icon={Activity}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Recent deployments</CardTitle>
            <Badge variant="muted">M1</Badge>
          </CardHeader>
          <CardContent className="p-0 pb-1">
            {recentDeployments.length === 0 ? (
              <div className="px-5 pb-5">
                <EmptyState
                  icon={Activity}
                  title="No deployments yet"
                  description="Deployments show up here once the node agent and the deploy pipeline land in milestone 1."
                />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Service</TableHead>
                    <TableHead>Project</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">When</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentDeployments.map((deployment) => (
                    <TableRow key={deployment.id}>
                      <TableCell className="font-medium text-foreground">{deployment.serviceName}</TableCell>
                      <TableCell className="text-muted-foreground">{deployment.projectName}</TableCell>
                      <TableCell>
                        <Badge variant={deploymentBadge[deployment.status] ?? "muted"}>
                          {deployment.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">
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
            <CardTitle>Next up</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <Badge variant="success">M1</Badge>
                <span className="text-sm font-medium text-foreground">Deploy loop shipped</span>
              </div>
              <p className="text-sm text-muted-foreground">
                Node agent, Dockerfile builds, blue/green slots, live logs and drift detection are
                live.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <Badge variant="muted">M2</Badge>
                <span className="text-sm font-medium text-foreground">Edge &amp; WireGuard</span>
              </div>
              <p className="text-sm text-muted-foreground">
                Edge agent on the VPS, nginx route sync, ACME, and WarpScape peer onboarding.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
