import { count, countDistinct, desc, eq } from "drizzle-orm";
import { ChevronRight, FolderKanban, Plus } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

import { getDb, environments, projects, services } from "@zdeploy/db";
import { ProjectForm } from "./project-form";

export const metadata = { title: "Projects" };
export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  const rows = await getDb()
    .select({
      id: projects.id,
      name: projects.name,
      slug: projects.slug,
      description: projects.description,
      createdAt: projects.createdAt,
      serviceCount: count(services.id),
      environmentCount: countDistinct(environments.id),
    })
    .from(projects)
    .leftJoin(environments, eq(environments.projectId, projects.id))
    .leftJoin(services, eq(services.environmentId, environments.id))
    .groupBy(projects.id)
    .orderBy(desc(projects.createdAt));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        description="Group applications, compose stacks and databases that belong together."
        actions={
          <Link href="#new-project" className={cn(buttonVariants())}>
            <Plus />
            New project
          </Link>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div>
          {rows.length === 0 ? (
            <EmptyState
              icon={FolderKanban}
              title="No projects yet"
              description="Create your first project to start describing what should run on your servers."
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {rows.map((project) => (
                <Link
                  key={project.id}
                  href={`/projects/${project.slug}`}
                  className="group rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/40 hover:bg-white/[0.02]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex size-9 items-center justify-center rounded-lg border border-border bg-elevated">
                      <FolderKanban className="size-4 text-indigo-300" />
                    </span>
                    <Badge variant="muted">
                      {Number(project.serviceCount)} {Number(project.serviceCount) === 1 ? "service" : "services"}
                    </Badge>
                  </div>

                  <h3 className="mt-4 truncate text-sm font-semibold text-foreground">{project.name}</h3>
                  <p className="mt-1 line-clamp-2 min-h-10 text-sm text-muted-foreground">
                    {project.description ?? "No description."}
                  </p>

                  <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      {Number(project.environmentCount)}{" "}
                      {Number(project.environmentCount) === 1 ? "environment" : "environments"} ·{" "}
                      {formatDate(project.createdAt)}
                    </span>
                    <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div id="new-project" className="scroll-mt-6">
          <div className="rounded-xl border border-border bg-card">
            <div className="border-b border-border px-5 py-4">
              <h2 className="text-sm font-semibold text-foreground">Create project</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                A production environment is created automatically.
              </p>
            </div>
            <div className="px-5 py-5">
              <ProjectForm />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
