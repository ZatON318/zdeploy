import { count } from "drizzle-orm";

import { getDb, users } from "@zdeploy/db";

export async function userCount(): Promise<number> {
  const rows = await getDb().select({ value: count() }).from(users);
  return Number(rows[0]?.value ?? 0);
}

export async function isSetupComplete(): Promise<boolean> {
  return (await userCount()) > 0;
}
