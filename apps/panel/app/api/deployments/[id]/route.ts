import { eq } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import { z } from "zod";

import { deployments, getDb } from "@zdeploy/db";
import { getSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const idSchema = z.uuid();

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!idSchema.safeParse(id).success) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const [deployment] = await getDb()
    .select()
    .from(deployments)
    .where(eq(deployments.id, id))
    .limit(1);

  if (!deployment) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  let logs = "";
  if (deployment.logPath) {
    try {
      logs = (await readFile(deployment.logPath, "utf8")).slice(-200_000);
    } catch {
      logs = "";
    }
  }

  return Response.json(
    {
      status: deployment.status,
      logs,
      error: deployment.errorMessage,
      slot: deployment.slot,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
