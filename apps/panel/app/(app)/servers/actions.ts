"use server";

import { randomBytes, randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { getDb, servers } from "@zdeploy/db";
import { serverCreateSchema, slugify, AGENT_DEFAULT_PORT } from "@zdeploy/shared";

import { requireUser } from "@/lib/auth/session";
import { encryptSecret } from "@/lib/crypto";
import { readField, type FormState } from "@/lib/form";
import { firstIssue, isUniqueViolation } from "@/lib/validation";

export async function createServerAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireUser();

  const parsed = serverCreateSchema.safeParse({
    name: readField(formData, "name"),
    agentUrl: readField(formData, "agentUrl"),
    wgIp: readField(formData, "wgIp"),
  });

  if (!parsed.success) {
    return { error: firstIssue(parsed.error) };
  }

  const baseSlug = slugify(parsed.data.name) || "server";
  const db = getDb();
  const agentToken = randomBytes(32).toString("base64url");

  try {
    const [existing] = await db
      .select({ slug: servers.slug })
      .from(servers)
      .where(eq(servers.slug, baseSlug))
      .limit(1);

    const slug = existing ? `${baseSlug}-${randomUUID().slice(0, 4)}` : baseSlug;

    await db.insert(servers).values({
      id: randomUUID(),
      name: parsed.data.name,
      slug,
      kind: "app",
      status: "pending",
      agentUrl: parsed.data.agentUrl ?? null,
      agentTokenEncrypted: encryptSecret(agentToken),
      wgIp: parsed.data.wgIp ?? null,
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { error: "A server with this name or WireGuard IP already exists." };
    }
    throw error;
  }

  revalidatePath("/servers");
  return {
    success: [
      "Server added. Start the agent on that machine with:",
      `zdeploy-agent --addr 0.0.0.0:${AGENT_DEFAULT_PORT} --token ${agentToken}`,
      "The token is shown only once — store it before leaving this page.",
    ].join("\n\n"),
  };
}
