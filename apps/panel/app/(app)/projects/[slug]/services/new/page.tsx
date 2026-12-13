import { eq, isNotNull } from "drizzle-orm";
import { ArrowLeft, Info } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

import { environments, getDb, projects, servers } from "@zdeploy/db";
import { ServiceForm } from "./service-form";

export const dynamic = "force-dynamic";

export default async function NewServicePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const db = getDb();

  const [project] = await db.select().from(projects).where(eq(projects.slug, slug)).limit(1);
  if (!project) notFound();

  const environmentRows = await db
    .select({ id: environments.id, name: environments.name })
    .from(environments)
    .where(eq(environments.projectId, project.id))
    .orderBy(environments.createdAt);

  const serverRows = await db
    .select({ id: servers.id, name: servers.name, agentUrl: servers.agentUrl, wgIp: servers.wgIp })
    .from(servers)
    .where(isNotNull(servers.agentUrl))
    .orderBy(servers.name);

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
        title="New service"
        description="Deploy an application from git with its Dockerfile. Blue/green host ports are reserved automatically."
      />

      {serverRows.length === 0 ? (
        <Alert variant="warning">
          No server has an agent URL yet. Add one on the{" "}
          <Link href="/servers" className="font-medium underline">
            Servers page
          </Link>{" "}
          and start the agent before creating a service.
        </Alert>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Card>
            <CardHeader>
              <CardTitle>Service settings</CardTitle>
            </CardHeader>
            <CardContent>
              <ServiceForm
                environments={environmentRows}
                servers={serverRows.map((server) => ({ id: server.id, name: server.name }))}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>How M1 deploys</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <p className="flex gap-2">
                <Info className="mt-0.5 size-4 shrink-0 text-indigo-300" />
                The worker clones the branch, runs <code className="font-mono text-xs">docker build</code>{" "}
                and starts the container on the inactive slot.
              </p>
              <p>
                On success the new container becomes the active slot and the previous one is removed.
                A failed build leaves the running slot untouched.
              </p>
              <p>
                Ports come from the server&apos;s reserved range and bind to its WireGuard address, not
                0.0.0.0.
              </p>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
