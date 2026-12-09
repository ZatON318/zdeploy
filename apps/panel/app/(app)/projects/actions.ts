"use server";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { environments, getDb, projects } from "@zdeploy/db";
import { projectCreateSchema, slugify } from "@zdeploy/shared";

import { requireUser } from "@/lib/auth/session";
import { readField, type FormState } from "@/lib/form";
import { firstIssue, isUniqueViolation } from "@/lib/validation";

export async function createProjectAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireUser();

  const parsed = projectCreateSchema.safeParse({
    name: readField(formData, "name"),
    description: readField(formData, "description"),
  });

  if (!parsed.success) {
    return { error: firstIssue(parsed.error) };
  }

  const slug = slugify(parsed.data.name);
  if (!slug) {
    return { error: "Name must contain letters or numbers." };
  }

  const db = getDb();

  try {
    await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(projects)
        .values({
          id: randomUUID(),
          name: parsed.data.name,
          slug,
          description: parsed.data.description ?? null,
        })
        .returning({ id: projects.id });

      const projectId = inserted[0]?.id;
      if (!projectId) throw new Error("Project insert returned no row");

      await tx.insert(environments).values({
        id: randomUUID(),
        projectId,
        name: "Production",
        slug: "production",
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { error: "A project with this name already exists." };
    }
    throw error;
  }

  revalidatePath("/projects");
  redirect(`/projects/${slug}`);
}
