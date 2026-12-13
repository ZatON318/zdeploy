import { eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { readFile } from "node:fs/promises";

import { StatusBadge } from "@/components/status-badge";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";

import { deployments, environments, getDb, projects, services } from "@zdeploy/db";
import { LogViewer } from "./log-viewer";

export const dynamic = "force-dynamic";

export default async function DeploymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();

  const [row] = await db
    .select({
      deployment: deployments,
      service: services,
      environment: environments,
      project: projects,
    })
    .from(deployments)
    .innerJoin(services, eq(deployments.serviceId, services.id))
    .innerJoin(environments, eq(services.environmentId, environments.id))
    .innerJoin(projects, eq(environments.projectId, projects.id))
    .where(eq(deployments.id, id))
    .limit(1);

  if (!row) notFound();

  const { deployment, service, project } = row;

  let initialLogs = "";
  if (deployment.logPath) {
    try {
      initialLogs = (await readFile(deployment.logPath, "utf8")).slice(-200_000);
    } catch {
      initialLogs = "";
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          href={`/projects/${project.slug}/services/${service.slug}`}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          {service.name}
        </Link>
      </div>

      <PageHeader
        title={`Deployment ${deployment.id.slice(0, 8)}`}
        description={`${project.name} · ${service.name}`}
        actions={
          <Link
            href={`/projects/${project.slug}/services/${service.slug}`}
            className={cn(buttonVariants({ variant: "secondary" }))}
          >
            Service
          </Link>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={deployment.status} />
        <Badge variant="muted">slot: {deployment.slot}</Badge>
        {deployment.imageTag ? <Badge variant="outline">{deployment.imageTag}</Badge> : null}
      </div>

      {deployment.errorMessage ? <Alert variant="error">{deployment.errorMessage}</Alert> : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <LogViewer
          deploymentId={deployment.id}
          initialStatus={deployment.status}
          initialLogs={initialLogs}
          initialError={deployment.errorMessage}
        />

        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Started</span>
              <span className="text-foreground">
                {deployment.startedAt ? deployment.startedAt.toLocaleString() : "waiting"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Finished</span>
              <span className="text-foreground">
                {deployment.finishedAt ? deployment.finishedAt.toLocaleString() : "—"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Image</span>
              <code className="max-w-[180px] truncate font-mono text-xs text-foreground">
                {deployment.imageTag ?? "—"}
              </code>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Slot</span>
              <Badge variant="muted">{deployment.slot}</Badge>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
