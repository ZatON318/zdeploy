"use server";

import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { getDb, servers } from "@zdeploy/db";
import { serverCreateSchema, slugify } from "@zdeploy/shared";

import { requireUser } from "@/lib/auth/session";
import { readField, type FormState } from "@/lib/form";
import { firstIssue, isUniqueViolation } from "@/lib/validation";

export async function createServerAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireUser();

  const parsed = serverCreateSchema.safeParse({
    name: readField(formData, "name"),
    wgIp: readField(formData, "wgIp"),
  });

  if (!parsed.success) {
    return { error: firstIssue(parsed.error) };
  }

  const baseSlug = slugify(parsed.data.name) || "server";
  const db = getDb();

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
      wgIp: parsed.data.wgIp ?? null,
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { error: "A server with this name or WireGuard IP already exists." };
    }
    throw error;
  }

  revalidatePath("/servers");
  return { success: "Server added. Agent onboarding arrives in milestone 1." };
}
