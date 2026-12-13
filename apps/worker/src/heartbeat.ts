import { and, eq, isNotNull } from "drizzle-orm";

import { getDb, servers, services } from "@zdeploy/db";
import { pushEdgeConfig } from "@zdeploy/edge";

import { agentHealth, listAgentContainers } from "./agent";
import { decryptSecret } from "./crypto";

/** Keeps server status and agent versions current. */
export async function heartbeatServers(): Promise<void> {
  const db = getDb();

  const rows = await db.select().from(servers).where(isNotNull(servers.agentUrl));

  await Promise.all(
    rows.map(async (server) => {
      if (!server.agentUrl || !server.agentTokenEncrypted) return;

      try {
        const token = decryptSecret(server.agentTokenEncrypted);
        const health = await agentHealth(server.agentUrl, token);

        await db
          .update(servers)
          .set({
            status: health.ok ? "online" : "offline",
            lastSeenAt: health.ok ? new Date() : server.lastSeenAt,
            agentVersion: health.version ?? server.agentVersion,
            updatedAt: new Date(),
          })
          .where(eq(servers.id, server.id));
      } catch {
        await db
          .update(servers)
          .set({ status: "offline", updatedAt: new Date() })
          .where(eq(servers.id, server.id));
      }
    }),
  );
}

/**
 * Marks running services whose active container vanished as drifted. Only
 * observable state changes; nothing is recreated automatically.
 */
export async function reconcileDrift(): Promise<void> {
  const db = getDb();

  const rows = await db
    .select({ service: services, server: servers })
    .from(services)
    .innerJoin(servers, eq(services.serverId, servers.id))
    .where(and(eq(services.status, "running"), isNotNull(services.activeDeploymentId)));

  for (const { service, server } of rows) {
    if (!service.activeDeploymentId || !server.agentUrl || !server.agentTokenEncrypted) continue;

    try {
      const token = decryptSecret(server.agentTokenEncrypted);
      const containers = await listAgentContainers(server.agentUrl, token, service.id);
      const active = containers.some(
        (container) =>
          container.deploymentId === service.activeDeploymentId && container.state === "running",
      );

      if (!active) {
        await db
          .update(services)
          .set({ status: "drifted", updatedAt: new Date() })
          .where(eq(services.id, service.id));
        console.warn(`[worker] service ${service.slug} is drifted: active container is missing`);
      }
    } catch (error) {
      console.warn(
        `[worker] drift check failed for ${service.slug}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

/** Re-pushes the desired route set so a restarted edge heals itself. */
export async function reconcileEdge(): Promise<void> {
  const result = await pushEdgeConfig();

  if (result.skipped) return;
  if (!result.ok) {
    console.warn(`[worker] edge reconcile failed: ${result.error ?? "unknown error"}`);
    return;
  }

  if (result.warnings.length > 0) {
    console.warn(`[worker] edge reconcile warnings: ${result.warnings.join("; ")}`);
  }
}
