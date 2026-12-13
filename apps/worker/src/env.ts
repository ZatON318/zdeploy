import path from "node:path";

import { config } from "dotenv";

const repoRoot = path.resolve(process.cwd(), "../..");

config({ path: path.join(repoRoot, ".env") });
config({ path: path.join(repoRoot, ".env.local"), override: true });

export const DATA_DIR = path.resolve(process.env.ZDEPLOY_DATA_DIR ?? path.join(repoRoot, ".data"));

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set. Copy .env.example to .env first.");
}
