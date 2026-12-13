import "./env";

import { sql } from "drizzle-orm";

import { getDb } from "@zdeploy/db";

import { processNextDeployment } from "./deploy";
import { DATA_DIR } from "./env";
import { heartbeatServers, reconcileDrift, reconcileEdge } from "./heartbeat";

function log(message: string): void {
  console.log(`[worker ${new Date().toISOString()}] ${message}`);
}

async function main(): Promise<void> {
  const db = getDb();
  await db.execute(sql`select 1`);

  log(`started; data dir ${DATA_DIR}`);

  let draining = false;

  const drain = async () => {
    if (draining) return;
    draining = true;
    try {
      while (await processNextDeployment()) {
        // Keep draining freshly queued deployments in this tick.
      }
    } catch (error) {
      console.error("[worker] deploy loop failed:", error);
    } finally {
      draining = false;
    }
  };

  await drain();
  setInterval(() => void drain(), 2_000);

  const beat = () => {
    heartbeatServers().catch((error) => console.error("[worker] heartbeat failed:", error));
  };
  void beat();
  setInterval(beat, 30_000);

  const drift = () => {
    reconcileDrift().catch((error) => console.error("[worker] drift check failed:", error));
  };
  setTimeout(drift, 10_000);
  setInterval(drift, 60_000);

  const edge = () => {
    reconcileEdge().catch((error) => console.error("[worker] edge reconcile failed:", error));
  };
  setTimeout(edge, 15_000);
  setInterval(edge, 60_000);

  log("watching for queued deployments");
}

main().catch((error) => {
  console.error("[worker] fatal:", error);
  process.exit(1);
});
