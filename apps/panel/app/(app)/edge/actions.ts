"use server";

import { randomBytes, randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { pushEdgeConfig } from "@zdeploy/edge";
import { getDb, servers } from "@zdeploy/db";
import { edgeCreateSchema, slugify } from "@zdeploy/shared";

import { requireUser } from "@/lib/auth/session";
import { encryptSecret } from "@/lib/crypto";
import { readField, type FormState } from "@/lib/form";
import { setSetting } from "@/lib/instance";
import { firstIssue, isUniqueViolation } from "@/lib/validation";

export async function createEdgeServerAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireUser();

  const parsed = edgeCreateSchema.safeParse({
    name: readField(formData, "name"),
    agentUrl: readField(formData, "agentUrl"),
    acmeEmail: readField(formData, "acmeEmail"),
  });

  if (!parsed.success) {
    return { error: firstIssue(parsed.error) };
  }

  const db = getDb();
  const baseSlug = slugify(parsed.data.name) || "edge";
  const token = randomBytes(32).toString("base64url");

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
      kind: "edge",
      status: "pending",
      agentUrl: parsed.data.agentUrl,
      agentTokenEncrypted: encryptSecret(token),
    });

    if (parsed.data.acmeEmail) {
      await setSetting("edge_acme_email", parsed.data.acmeEmail);
    }
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { error: "An edge with this name already exists." };
    }
    throw error;
  }

  revalidatePath("/edge");
  return {
    success: [
      "Edge registered. Put this token in .env.edge on the VPS:",
      `EDGE_TOKEN=${token}`,
      "Then run: docker compose --env-file .env.edge -f docker-compose.edge.yml up -d --build",
      "The token is shown only once.",
    ].join("\n\n"),
  };
}

export async function syncEdgeAction(
  _previous: FormState,
  _formData: FormData,
): Promise<FormState> {
  await requireUser();

  const result = await pushEdgeConfig({ force: true });

  revalidatePath("/edge");

  if (result.skipped) {
    return { error: result.error ?? "No edge is registered." };
  }
  if (!result.ok) {
    return { error: result.error ?? "The edge rejected the routes." };
  }

  const warnings =
    result.warnings.length > 0 ? ` Warnings: ${result.warnings.join("; ")}` : "";

  return {
    success: `Routes applied — ${result.result?.activeRoutes ?? 0} active.${warnings}`,
  };
}
