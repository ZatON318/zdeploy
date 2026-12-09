import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";

import { getDb, settings } from "@zdeploy/db";

export async function getSetting<T>(key: string): Promise<T | null> {
  const rows = await getDb()
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, key))
    .limit(1);

  return (rows[0]?.value as T | undefined) ?? null;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await getDb()
    .insert(settings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value, updatedAt: new Date() },
    });
}

/**
 * Stable identifier for this installation. Every Docker object and every
 * integration token created by ZDeploy is scoped to it.
 */
export async function ensureInstallId(): Promise<string> {
  const existing = await getSetting<string>("install_id");
  if (existing) return existing;

  const generated = randomUUID();
  await getDb().insert(settings).values({ key: "install_id", value: generated }).onConflictDoNothing();

  return (await getSetting<string>("install_id")) ?? generated;
}

export async function getInstallId(): Promise<string | null> {
  return getSetting<string>("install_id");
}
