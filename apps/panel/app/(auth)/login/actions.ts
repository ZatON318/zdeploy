"use server";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getDb, users } from "@zdeploy/db";
import { loginSchema } from "@zdeploy/shared";

import { verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { isSetupComplete } from "@/lib/auth/setup";
import { readField, type FormState } from "@/lib/form";
import { allowAttempt } from "@/lib/rate-limit";
import { firstIssue } from "@/lib/validation";

export async function loginAction(_previous: FormState, formData: FormData): Promise<FormState> {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const parsed = loginSchema.safeParse({
    email: readField(formData, "email"),
    password: readField(formData, "password"),
  });

  if (!parsed.success) {
    return { error: firstIssue(parsed.error) };
  }

  const requestHeaders = await headers();
  const ip = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";

  if (!allowAttempt(`login:${ip}:${parsed.data.email}`)) {
    return { error: "Too many attempts. Try again in a few minutes." };
  }

  const rows = await getDb()
    .select()
    .from(users)
    .where(eq(users.email, parsed.data.email))
    .limit(1);

  const user = rows[0];
  if (!user) {
    return { error: "Invalid email or password." };
  }

  const valid = await verifyPassword(user.passwordHash, parsed.data.password);
  if (!valid) {
    return { error: "Invalid email or password." };
  }

  await createSession(user.id);
  redirect("/dashboard");
}
