"use server";

import { randomUUID } from "node:crypto";

import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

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
import {
  domainCreateSchema,
  serviceConfigSchema,
  serviceCreateSchema,
  slugify,
} from "@zdeploy/shared";
import { pushEdgeConfig } from "@zdeploy/edge";

import { requireUser } from "@/lib/auth/session";
import { readField, type FormState } from "@/lib/form";
import { firstIssue, isUniqueViolation, UserError } from "@/lib/validation";

export async function createServiceAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireUser();

  const parsed = serviceCreateSchema.safeParse({
    name: readField(formData, "name"),
    environmentId: readField(formData, "environmentId"),
    serverId: readField(formData, "serverId"),
    repoUrl: readField(formData, "repoUrl"),
    branch: readField(formData, "branch"),
    dockerfile: readField(formData, "dockerfile"),
    context: readField(formData, "context"),
    internalPort: readField(formData, "internalPort"),
  });

  if (!parsed.success) {
    return { error: firstIssue(parsed.error) };
  }

  const db = getDb();
  let redirectPath: string | null = null;

  try {
    await db.transaction(async (tx) => {
      const [environment] = await tx
        .select({ id: environments.id, projectId: environments.projectId })
        .from(environments)
        .where(eq(environments.id, parsed.data.environmentId))
        .limit(1);

      if (!environment) throw new UserError("Environment not found");

      const [project] = await tx
        .select({ slug: projects.slug })
        .from(projects)
        .where(eq(projects.id, environment.projectId))
        .limit(1);

      if (!project) throw new UserError("Project not found");

      const [server] = await tx
        .select()
        .from(servers)
        .where(eq(servers.id, parsed.data.serverId))
        .limit(1);

      if (!server) throw new UserError("Server not found");
      if (!server.agentUrl) {
        throw new UserError("That server has no agent URL. Add one on the Servers page first.");
      }

      const baseSlug = slugify(parsed.data.name) || "service";
      const [existing] = await tx
        .select({ slug: services.slug })
        .from(services)
        .where(and(eq(services.environmentId, environment.id), eq(services.slug, baseSlug)))
        .limit(1);

      const slug = existing ? `${baseSlug}-${randomUUID().slice(0, 4)}` : baseSlug;

      const [inserted] = await tx
        .insert(services)
        .values({
          id: randomUUID(),
          environmentId: environment.id,
          name: parsed.data.name,
          slug,
          type: "application",
          status: "idle",
          serverId: server.id,
          source: {
            kind: "git",
            repoUrl: parsed.data.repoUrl,
            branch: parsed.data.branch,
          },
          config: {
            internalPort: parsed.data.internalPort,
            dockerfile: parsed.data.dockerfile,
            context: parsed.data.context,
            env: {},
          },
        })
        .returning({ id: services.id });

      if (!inserted) throw new UserError("Could not create the service");

      // Serialize port allocation per server so two services cannot race for
      // the same host port.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${server.id}))`);

      const usedRows = await tx
        .select({ port: portAllocations.port })
        .from(portAllocations)
        .where(eq(portAllocations.serverId, server.id));

      const used = new Set(usedRows.map((row) => row.port));
      const free: number[] = [];

      for (let port = server.portRangeStart; port <= server.portRangeEnd && free.length < 2; port += 1) {
        if (!used.has(port)) free.push(port);
      }

      if (free.length < 2) {
        throw new UserError("No free host ports left in this server's reserved range.");
      }

      await tx.insert(portAllocations).values([
        {
          id: randomUUID(),
          serverId: server.id,
          port: free[0],
          protocol: "tcp",
          serviceId: inserted.id,
          slot: "blue",
        },
        {
          id: randomUUID(),
          serverId: server.id,
          port: free[1],
          protocol: "tcp",
          serviceId: inserted.id,
          slot: "green",
        },
      ]);

      redirectPath = `/projects/${project.slug}/services/${slug}`;
    });
  } catch (error) {
    if (error instanceof UserError) return { error: error.message };
    if (isUniqueViolation(error)) {
      return { error: "A service with this name already exists." };
    }
    throw error;
  }

  if (!redirectPath) return { error: "Could not create the service" };

  revalidatePath("/projects");
  redirect(redirectPath);
}

export async function deployAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const serviceId = readField(formData, "serviceId");

  if (!serviceId) throw new UserError("Missing service ID");

  const db = getDb();
  const [service] = await db.select().from(services).where(eq(services.id, serviceId)).limit(1);

  if (!service) throw new UserError("Service not found");
  if (!service.serverId) throw new UserError("Assign a server to this service first");

  const [busy] = await db
    .select({ id: deployments.id })
    .from(deployments)
    .where(
      and(
        eq(deployments.serviceId, service.id),
        inArray(deployments.status, ["queued", "building", "deploying"]),
      ),
    )
    .limit(1);

  if (busy) throw new UserError("A deployment is already in progress for this service");

  const slot = service.activeSlot === "blue" ? "green" : "blue";

  const [deployment] = await db
    .insert(deployments)
    .values({
      id: randomUUID(),
      serviceId: service.id,
      status: "queued",
      slot,
      triggeredBy: user.id,
    })
    .returning({ id: deployments.id });

  if (!deployment) throw new UserError("Could not queue the deployment");

  revalidatePath("/dashboard");
  redirect(`/deployments/${deployment.id}`);
}

export async function createDomainAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireUser();

  const parsed = domainCreateSchema.safeParse({
    serviceId: readField(formData, "serviceId"),
    host: readField(formData, "host"),
    tls: readField(formData, "tls") || "letsencrypt",
  });

  if (!parsed.success) {
    return { error: firstIssue(parsed.error) };
  }

  const db = getDb();
  const [service] = await db
    .select()
    .from(services)
    .where(eq(services.id, parsed.data.serviceId))
    .limit(1);

  if (!service) return { error: "Service not found" };

  const config = serviceConfigSchema.safeParse(service.config);
  const internalPort = config.success ? config.data.internalPort : 80;

  try {
    await db.insert(domains).values({
      id: randomUUID(),
      serviceId: service.id,
      host: parsed.data.host,
      port: internalPort,
      tls: parsed.data.tls,
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { error: "That hostname is already assigned to a service." };
    }
    throw error;
  }

  const sync = await pushEdgeConfig();

  const projectSlug = readField(formData, "projectSlug");
  const serviceSlug = readField(formData, "serviceSlug");
  if (projectSlug && serviceSlug) {
    revalidatePath(`/projects/${projectSlug}/services/${serviceSlug}`);
  }
  revalidatePath("/edge");

  if (sync.skipped) {
    return { success: "Domain added. Register an edge to publish it." };
  }
  if (!sync.ok) {
    return { success: `Domain added, but the edge sync failed: ${sync.error ?? "unknown error"}` };
  }

  const warnings =
    sync.warnings.length > 0 ? ` Warnings: ${sync.warnings.join("; ")}` : "";
  return { success: `Domain added and routes applied.${warnings}` };
}

export async function deleteDomainAction(formData: FormData): Promise<void> {
  await requireUser();

  const domainId = readField(formData, "domainId");
  if (!domainId) throw new UserError("Missing domain ID");

  await getDb().delete(domains).where(eq(domains.id, domainId));

  const sync = await pushEdgeConfig();
  if (!sync.ok && !sync.skipped) {
    console.warn(`[panel] edge sync after domain delete failed: ${sync.error}`);
  }

  const projectSlug = readField(formData, "projectSlug");
  const serviceSlug = readField(formData, "serviceSlug");
  if (projectSlug && serviceSlug) {
    revalidatePath(`/projects/${projectSlug}/services/${serviceSlug}`);
  }
  revalidatePath("/edge");
}
