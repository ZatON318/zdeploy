import { eq, inArray } from "drizzle-orm";
import { ArrowLeft, Boxes, Plus } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

import { environments, getDb, projects, services } from "@zdeploy/db";

export const dynamic = "force-dynamic";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const db = getDb();

  const [project] = await db.select().from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!project) notFound();

  const environmentRows = await db
    .select()
    .from(environments)
    .where(eq(environments.projectId, project.id))
    .orderBy(environments.createdAt);

  const environmentIds = environmentRows.map((environment) => environment.id);
  const serviceRows =
    environmentIds.length > 0
      ? await db
          .select()
          .from(services)
          .where(inArray(services.environmentId, environmentIds))
          .orderBy(services.createdAt)
      : [];

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/projects"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          Projects
        </Link>
      </div>

      <PageHeader
        title={project.name}
        description={project.description ?? "No description."}
        actions={
          <Link
            href={`/projects/${project.slug}/services/new`}
            className={cn(buttonVariants())}
          >
            <Plus />
            New service
          </Link>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          {environmentRows.map((environment) => {
            const environmentServices = serviceRows.filter(
              (service) => service.environmentId === environment.id,
            );

            return (
              <Card key={environment.id}>
                <CardHeader className="flex-row items-center justify-between">
                  <div className="space-y-0.5">
                    <CardTitle className="capitalize">{environment.name}</CardTitle>
                    <p className="text-xs text-muted-foreground">{environment.slug}</p>
                  </div>
                  <Badge variant="muted">
                    {environmentServices.length}{" "}
                    {environmentServices.length === 1 ? "service" : "services"}
                  </Badge>
                </CardHeader>
                <CardContent>
                  {environmentServices.length === 0 ? (
                    <EmptyState
                      icon={Boxes}
                      title="No services yet"
                      description="Create a service to deploy an application from a git repository."
                      className="py-8"
                      action={
                        <Link
                          href={`/projects/${project.slug}/services/new`}
                          className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
                        >
                          <Plus />
                          New service
                        </Link>
                      }
                    />
                  ) : (
                    <ul className="divide-y divide-border/70">
                      {environmentServices.map((service) => (
                        <li key={service.id} className="flex items-center justify-between gap-3 py-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-foreground">
                              {service.name}
                            </p>
                            <p className="text-xs text-muted-foreground">{service.type}</p>
                          </div>
                          <Badge variant="muted">{service.status}</Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Slug</span>
              <code className="rounded bg-white/[0.04] px-1.5 py-0.5 font-mono text-xs text-foreground">
                {project.slug}
              </code>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Environments</span>
              <span className="text-foreground">{environmentRows.length}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Services</span>
              <span className="text-foreground">{serviceRows.length}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Created</span>
              <span className="text-foreground">{formatDate(project.createdAt)}</span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
