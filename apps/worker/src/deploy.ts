import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";

import { and, asc, eq } from "drizzle-orm";

import {
  deployments,
  getDb,
  portAllocations,
  servers,
  services,
  settings,
  type Deployment,
} from "@zdeploy/db";
import {
  agentDeployJobSchema,
  serviceConfigSchema,
  serviceSourceSchema,
  type AgentDeployJob,
} from "@zdeploy/shared";
import { pushEdgeConfig } from "@zdeploy/edge";

import { streamDeploy, teardownAgent } from "./agent";
import { decryptSecret } from "./crypto";
import { DATA_DIR } from "./env";

function timestamp(): string {
  return new Date().toISOString();
}

/**
 * Claims one queued deployment atomically. `skip locked` makes it safe to run
 * several workers later without extra coordination.
 */
export async function processNextDeployment(): Promise<boolean> {
  const db = getDb();

  const claimed = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(deployments)
      .where(eq(deployments.status, "queued"))
      .orderBy(asc(deployments.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });

    if (!row) return null;

    const [updated] = await tx
      .update(deployments)
      .set({ status: "building", startedAt: new Date() })
      .where(eq(deployments.id, row.id))
      .returning();

    return updated ?? null;
  });

  if (!claimed) return false;

  await runDeployment(claimed);
  return true;
}

async function runDeployment(deployment: Deployment): Promise<void> {
  const db = getDb();
  const logFilePath = path.join(DATA_DIR, "deployments", `${deployment.id}.log`);

  await mkdir(path.dirname(logFilePath), { recursive: true });
  const logStream = createWriteStream(logFilePath, { flags: "a" });
  const write = (line: string) => {
    logStream.write(`${line}\n`);
  };

  await db.update(deployments).set({ logPath: logFilePath }).where(eq(deployments.id, deployment.id));

  try {
    const [service] = await db
      .select()
      .from(services)
      .where(eq(services.id, deployment.serviceId))
      .limit(1);

    if (!service) throw new Error("Service no longer exists");
    if (!service.serverId) throw new Error("Service has no server assigned");

    const [server] = await db
      .select()
      .from(servers)
      .where(eq(servers.id, service.serverId))
      .limit(1);

    if (!server) throw new Error("Server no longer exists");
    if (!server.agentUrl) throw new Error("Server has no agent URL configured");
    if (!server.agentTokenEncrypted) throw new Error("Server has no agent token configured");

    const source = serviceSourceSchema.safeParse(service.source);
    const config = serviceConfigSchema.safeParse(service.config);
    if (!source.success || !config.success) {
      throw new Error("Service configuration is invalid; edit the service and try again");
    }

    if (source.data.kind === "git" && !source.data.repoUrl) {
      throw new Error("Service has no repository URL");
    }
    if (source.data.kind === "image" && !source.data.image) {
      throw new Error("Service has no image reference");
    }

    const [allocation] = await db
      .select()
      .from(portAllocations)
      .where(
        and(
          eq(portAllocations.serviceId, service.id),
          eq(portAllocations.slot, deployment.slot),
          eq(portAllocations.protocol, "tcp"),
        ),
      )
      .limit(1);

    if (!allocation) {
      throw new Error(`No ${deployment.slot} host port allocated for this service`);
    }

    const [installRow] = await db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, "install_id"))
      .limit(1);

    const token = decryptSecret(server.agentTokenEncrypted);
    const image =
      source.data.kind === "image"
        ? (source.data.image as string)
        : `zdeploy/${service.slug}:${deployment.id.slice(0, 12)}`;

    const job: AgentDeployJob = agentDeployJobSchema.parse({
      installId: typeof installRow?.value === "string" ? installRow.value : "unknown",
      deploymentId: deployment.id,
      serviceId: service.id,
      serviceName: service.name,
      slot: deployment.slot,
      image,
      bindIp: server.wgIp ?? "127.0.0.1",
      hostPort: allocation.port,
      internalPort: config.data.internalPort,
      source: source.data,
      build: {
        dockerfile: config.data.dockerfile,
        context: config.data.context,
      },
      env: config.data.env,
    });

    write(`[${timestamp()}] Deploying "${service.name}" on ${server.name} (slot ${deployment.slot})`);
    write(`[${timestamp()}] Agent ${server.agentUrl} · image ${image}`);
    write(`[${timestamp()}] Target ${job.bindIp}:${job.hostPort} -> container:${job.internalPort}`);

    const result = await streamDeploy(server.agentUrl, token, job, (line) => write(line));

    if (!result.ok) {
      throw new Error(result.error ?? "Agent reported a failed deploy");
    }

    const finishedAt = new Date();

    await db
      .update(deployments)
      .set({ status: "running", finishedAt, imageTag: image })
      .where(eq(deployments.id, deployment.id));

    await db
      .update(services)
      .set({
        status: "running",
        activeSlot: deployment.slot,
        activeDeploymentId: deployment.id,
        updatedAt: finishedAt,
      })
      .where(eq(services.id, service.id));

    write(`[${timestamp()}] Deployment is live at ${job.bindIp}:${job.hostPort}`);

    try {
      const sync = await pushEdgeConfig();
      if (sync.skipped) {
        write(`[${timestamp()}] No edge registered; route sync skipped`);
      } else if (!sync.ok) {
        write(`[${timestamp()}] Edge route sync failed: ${sync.error ?? "unknown error"}`);
      } else {
        const warnings =
          sync.warnings.length > 0 ? ` (${sync.warnings.join("; ")})` : "";
        write(
          `[${timestamp()}] Edge routes updated: ${sync.result?.activeRoutes ?? 0} active${warnings}`,
        );
      }
    } catch (error) {
      write(
        `[${timestamp()}] Warning: edge route sync crashed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    try {
      await teardownAgent(server.agentUrl, token, service.id, deployment.id);
      write(`[${timestamp()}] Previous slot stopped`);
    } catch (error) {
      write(
        `[${timestamp()}] Warning: could not stop the previous slot: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const finishedAt = new Date();

    write(`[${timestamp()}] ERROR: ${message}`);

    await db
      .update(deployments)
      .set({ status: "failed", errorMessage: message.slice(0, 2000), finishedAt })
      .where(eq(deployments.id, deployment.id));

    const [service] = await db
      .select()
      .from(services)
      .where(eq(services.id, deployment.serviceId))
      .limit(1);

    // Never overwrite a healthy active deployment with a failed one.
    if (service && !service.activeDeploymentId) {
      await db
        .update(services)
        .set({ status: "failed", updatedAt: finishedAt })
        .where(eq(services.id, service.id));
    }
  } finally {
    await new Promise<void>((resolve) => {
      logStream.end(resolve);
    });
  }
}
