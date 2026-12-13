import path from "node:path";

import { config as loadEnv } from "dotenv";
import type { NextConfig } from "next";

const repoRoot = path.resolve(process.cwd(), "../..");

// The panel lives in apps/panel; configuration is shared from the repo root.
loadEnv({ path: path.join(repoRoot, ".env") });
loadEnv({ path: path.join(repoRoot, ".env.local"), override: true });

const standalone = process.env.NEXT_OUTPUT === "standalone";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Used by the production image; local `next start` keeps the normal output.
  output: standalone ? "standalone" : undefined,
  outputFileTracingRoot: standalone ? repoRoot : undefined,
  serverExternalPackages: ["@node-rs/argon2", "postgres"],
  transpilePackages: ["@zdeploy/db", "@zdeploy/edge", "@zdeploy/shared"],
};

export default nextConfig;
