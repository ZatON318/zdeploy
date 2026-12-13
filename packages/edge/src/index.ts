import { createDecipheriv, createHash } from "node:crypto";

import { and, eq, inArray, isNotNull } from "drizzle-orm";

import {
  domains,
  getDb,
  portAllocations,
  servers,
  services,
  settings,
  type Server,
} from "@zdeploy/db";
import {
  edgeApplyResultSchema,
  edgeConfigSchema,
  type EdgeApplyResult,
  type EdgeConfig,
  type EdgeHttpRoute,
} from "@zdeploy/shared";

function deriveKey(): Buffer {
  const secret = process.env.APP_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("APP_SECRET must be set to at least 16 characters.");
  }
  return createHash("sha256").update(secret).digest();
}

function decryptSecret(payload: string): string {
  const [version, ivPart, tagPart, ciphertextPart] = payload.split(".");
  if (version !== "v1" || !ivPart || !tagPart || !ciphertextPart) {
    throw new Error("Unsupported secret payload");
  }

  const decipher = createDecipheriv("aes-256-gcm", deriveKey(), Buffer.from(ivPart, "base64url"));
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));

  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextPart, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

async function setSetting(key: string, value: unknown): Promise<void> {
  await getDb()
    .insert(settings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

async function getSetting<T>(key: string): Promise<T | null> {
  const rows = await getDb()
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, key))
    .limit(1);

  return (rows[0]?.value as T | undefined) ?? null;
}

export async function getEdgeServer(): Promise<Server | null> {
  const rows = await getDb()
    .select()
    .from(servers)
    .where(and(eq(servers.kind, "edge"), isNotNull(servers.agentUrl)))
    .limit(1);

  return rows[0] ?? null;
}

export type EdgeConfigBuild = {
  config: EdgeConfig;
  warnings: string[];
};

/**
 * Builds the complete desired route set from the current database state.
 * Domains point at the service's active slot port on its node's WireGuard IP.
 */
export async function buildEdgeConfig(): Promise<EdgeConfigBuild> {
  const db = getDb();
  const warnings: string[] = [];

  const domainRows = await db
    .select({
      domainId: domains.id,
      host: domains.host,
      tls: domains.tls,
      serviceId: services.id,
      serviceName: services.name,
      activeSlot: services.activeSlot,
      wgIp: servers.wgIp,
      serverName: servers.name,
    })
    .from(domains)
    .innerJoin(services, eq(domains.serviceId, services.id))
    .leftJoin(servers, eq(services.serverId, servers.id));

  const serviceIds = [...new Set(domainRows.map((row) => row.serviceId))];
  const allocations =
    serviceIds.length > 0
      ? await db
          .select()
          .from(portAllocations)
          .where(
            and(
              inArray(portAllocations.serviceId, serviceIds),
              eq(portAllocations.protocol, "tcp"),
            ),
          )
      : [];

  const allocationKey = (serviceId: string, slot: string) => `${serviceId}:${slot}`;
  const allocationMap = new Map(
    allocations.map((allocation) => [
      allocationKey(allocation.serviceId ?? "", allocation.slot ?? ""),
      allocation.port,
    ]),
  );

  const httpRoutes: EdgeHttpRoute[] = [];

  for (const row of domainRows) {
    if (!row.wgIp) {
      warnings.push(
        `${row.host}: service "${row.serviceName}" has no node with a WireGuard IP; route skipped`,
      );
      continue;
    }

    const port = allocationMap.get(allocationKey(row.serviceId, row.activeSlot));
    if (!port) {
      warnings.push(
        `${row.host}: no ${row.activeSlot} host port allocated for "${row.serviceName}"; route skipped`,
      );
      continue;
    }

    const tls = row.tls === "letsencrypt" ? "http01" : row.tls === "none" ? "none" : "external";

    httpRoutes.push({
      id: row.domainId,
      domain: row.host,
      upstream: `${row.wgIp}:${port}`,
      tls,
      redirectToHttps: tls !== "none",
    });
  }

  const storedEmail = await getSetting<string>("edge_acme_email");
  const acmeEmail =
    typeof storedEmail === "string" && storedEmail.length > 0
      ? storedEmail
      : process.env.ZDEPLOY_EDGE_EMAIL || undefined;

  const config = edgeConfigSchema.parse({
    revision: Date.now(),
    acmeEmail,
    httpRoutes,
    streamRoutes: [],
  });

  return { config, warnings };
}

export type EdgePushResult = {
  ok: boolean;
  skipped?: boolean;
  unchanged?: boolean;
  error?: string;
  warnings: string[];
  config?: EdgeConfig;
  result?: EdgeApplyResult;
};

function configSignature(config: EdgeConfig): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        acmeEmail: config.acmeEmail ?? "",
        httpRoutes: config.httpRoutes,
        streamRoutes: config.streamRoutes,
      }),
    )
    .digest("hex");
}

/**
 * Pushes the full desired state to the registered edge. Safe to call
 * repeatedly; identical configs are not re-applied unless `force` is set.
 */
export async function pushEdgeConfig(options: { force?: boolean } = {}): Promise<EdgePushResult> {
  const edge = await getEdgeServer();

  if (!edge) {
    return { ok: false, skipped: true, error: "No edge server registered", warnings: [] };
  }
  if (!edge.agentUrl) {
    return { ok: false, skipped: true, error: "Edge server has no URL", warnings: [] };
  }
  if (!edge.agentTokenEncrypted) {
    return { ok: false, error: "Edge server has no token", warnings: [] };
  }

  const built = await buildEdgeConfig();
  const warnings = [...built.warnings];
  const signature = configSignature(built.config);

  if (!options.force) {
    const lastSignature = await getSetting<string>("edge_last_config_hash");
    if (lastSignature === signature) {
      return {
        ok: true,
        unchanged: true,
        warnings,
        config: built.config,
      };
    }
  }

  try {
    const token = decryptSecret(edge.agentTokenEncrypted);
    const response = await fetch(`${edge.agentUrl.replace(/\/+$/, "")}/v1/config`, {
      method: "PUT",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(built.config),
      signal: AbortSignal.timeout(300_000),
    });

    const text = await response.text();

    if (!response.ok) {
      const message = `Edge rejected the config (${response.status}): ${text.slice(0, 300)}`;
      await recordPush("error", message, built.config.revision);
      return { ok: false, error: message, warnings, config: built.config };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      const message = "Edge returned an invalid response";
      await recordPush("error", message, built.config.revision);
      return { ok: false, error: message, warnings, config: built.config };
    }

    const result = edgeApplyResultSchema.parse(parsed);
    warnings.push(...result.warnings);

    const message = result.message ?? (result.nginxOk ? "Routes applied" : "Edge reported a failure");
    await recordPush(result.nginxOk ? "ok" : "error", message, result.revision, signature);

    return {
      ok: result.nginxOk,
      error: result.nginxOk ? undefined : message,
      warnings,
      config: built.config,
      result,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await recordPush("error", message, built.config.revision).catch(() => undefined);
    return { ok: false, error: message, warnings, config: built.config };
  }
}

async function recordPush(
  status: "ok" | "error",
  message: string,
  revision: number,
  signature?: string,
): Promise<void> {
  await setSetting("edge_last_status", status);
  await setSetting("edge_last_message", message.slice(0, 500));
  await setSetting("edge_last_revision", revision);
  await setSetting("edge_last_push_at", new Date().toISOString());
  if (status === "ok" && signature) {
    await setSetting("edge_last_config_hash", signature);
  }
}
