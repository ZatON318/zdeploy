import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";

import { getDb, servers } from "@zdeploy/db";

import { encryptSecret } from "./crypto";

/**
 * Single-host compose deployments set LOCAL_AGENT_* so the bundled agent is
 * usable without manually registering a server. This owns the `local` server
 * row: env values win on every boot.
 */
export async function ensureLocalAgent(): Promise<void> {
  const token = process.env.LOCAL_AGENT_TOKEN?.trim();
  const agentUrl = process.env.LOCAL_AGENT_URL?.trim();
  if (!token || !agentUrl) return;

  const wgIp = process.env.LOCAL_AGENT_WG_IP?.trim() || null;
  const db = getDb();
  const encrypted = encryptSecret(token);

  const [existing] = await db
    .select({ id: servers.id })
    .from(servers)
    .where(eq(servers.slug, "local"))
    .limit(1);

  if (existing) {
    await db
      .update(servers)
      .set({
        agentUrl,
        agentTokenEncrypted: encrypted,
        wgIp,
        updatedAt: new Date(),
      })
      .where(eq(servers.id, existing.id));
    return;
  }

  await db.insert(servers).values({
    id: randomUUID(),
    name: "Local",
    slug: "local",
    kind: "app",
    status: "pending",
    agentUrl,
    agentTokenEncrypted: encrypted,
    wgIp,
  });
}
