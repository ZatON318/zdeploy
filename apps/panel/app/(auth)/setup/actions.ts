"use server";

import { randomUUID } from "node:crypto";

import { redirect } from "next/navigation";

import { getDb, users } from "@zdeploy/db";
import { setupSchema } from "@zdeploy/shared";

import { hashPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { isSetupComplete } from "@/lib/auth/setup";
import { readField, type FormState } from "@/lib/form";
import { ensureInstallId, setSetting } from "@/lib/instance";
import { firstIssue } from "@/lib/validation";

export async function setupAction(_previous: FormState, formData: FormData): Promise<FormState> {
  if (await isSetupComplete()) {
    return { error: "This instance is already set up." };
  }

  const parsed = setupSchema.safeParse({
    name: readField(formData, "name"),
    email: readField(formData, "email"),
    password: readField(formData, "password"),
  });

  if (!parsed.success) {
    return { error: firstIssue(parsed.error) };
  }

  if (readField(formData, "password") !== readField(formData, "confirmPassword")) {
    return { error: "Passwords do not match." };
  }

  const db = getDb();
  const userId = randomUUID();

  await db.insert(users).values({
    id: userId,
    name: parsed.data.name,
    email: parsed.data.email,
    passwordHash: await hashPassword(parsed.data.password),
    role: "owner",
  });

  await ensureInstallId();
  await setSetting("edge_mode", "unknown");
  await createSession(userId);

  redirect("/dashboard");
}
