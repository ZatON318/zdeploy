/**
 * Wire protocol between the core and the agents.
 *
 * The edge receives a full desired-state snapshot and reconciles it; it never
 * receives deltas. Every config carries a monotonically increasing revision so
 * the core can detect a stale edge after a restart.
 */
import { z } from "zod";

export const edgeTlsModeSchema = z.enum(["http01", "external", "none"]);

export const edgeHttpRouteSchema = z.object({
  id: z.string(),
  domain: z.string(),
  /** `host:port` reachable over the WireGuard mesh. */
  upstream: z.string(),
  tls: edgeTlsModeSchema.default("http01"),
  redirectToHttps: z.boolean().default(true),
  /** Optional per-route hardening. */
  basicAuth: z
    .object({
      username: z.string(),
      passwordHash: z.string(),
    })
    .optional(),
});

export const edgeStreamRouteSchema = z.object({
  id: z.string(),
  protocol: z.enum(["tcp", "udp"]),
  publicPort: z.number().int().min(1).max(65535),
  upstream: z.string(),
});

export const edgeConfigSchema = z.object({
  revision: z.number().int().nonnegative(),
  /** ACME account email used by the edge in dedicated mode. */
  acmeEmail: z.string().optional(),
  httpRoutes: z.array(edgeHttpRouteSchema),
  streamRoutes: z.array(edgeStreamRouteSchema),
});

export const edgeApplyResultSchema = z.object({
  revision: z.number().int().nonnegative(),
  appliedAt: z.string(),
  nginxOk: z.boolean(),
  activeRoutes: z.number().int().nonnegative(),
  warnings: z.array(z.string()).default([]),
  message: z.string().optional(),
});

export type EdgeHttpRoute = z.infer<typeof edgeHttpRouteSchema>;
export type EdgeStreamRoute = z.infer<typeof edgeStreamRouteSchema>;
export type EdgeConfig = z.infer<typeof edgeConfigSchema>;
export type EdgeApplyResult = z.infer<typeof edgeApplyResultSchema>;

/** Roles a deployed slot can occupy during a blue/green rollout. */
export const deploymentSlotSchema = z.enum(["blue", "green"]);
export type DeploymentSlot = z.infer<typeof deploymentSlotSchema>;

export const edgeModeSchema = z.enum(["dedicated", "behind-proxy", "attach"]);
export type EdgeMode = z.infer<typeof edgeModeSchema>;

/* -------------------------------------------------------------------------- */
/* Core → node agent                                                          */
/* -------------------------------------------------------------------------- */

export const AGENT_PROTOCOL_VERSION = 1;

export const serviceSourceSchema = z.object({
  kind: z.enum(["git", "image"]).default("git"),
  repoUrl: z.string().optional(),
  branch: z.string().optional(),
  image: z.string().optional(),
});

export const serviceConfigSchema = z.object({
  internalPort: z.number().int().min(1).max(65535).default(80),
  dockerfile: z.string().default("Dockerfile"),
  context: z.string().default("."),
  env: z.record(z.string(), z.string()).default({}),
});

export type ServiceSource = z.infer<typeof serviceSourceSchema>;
export type ServiceConfig = z.infer<typeof serviceConfigSchema>;

export const agentDeployJobSchema = z.object({
  installId: z.string(),
  deploymentId: z.string(),
  serviceId: z.string(),
  serviceName: z.string(),
  slot: deploymentSlotSchema,
  image: z.string(),
  bindIp: z.string(),
  hostPort: z.number().int().min(1).max(65535),
  internalPort: z.number().int().min(1).max(65535),
  source: serviceSourceSchema,
  build: z.object({
    dockerfile: z.string(),
    context: z.string(),
  }),
  env: z.record(z.string(), z.string()),
});

export type AgentDeployJob = z.infer<typeof agentDeployJobSchema>;

export const agentEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("log"), message: z.string() }),
  z.object({
    type: z.literal("result"),
    ok: z.boolean(),
    containerId: z.string().optional(),
    containerName: z.string().optional(),
    error: z.string().optional(),
  }),
]);

export type AgentEvent = z.infer<typeof agentEventSchema>;

export const agentContainerSchema = z.object({
  id: z.string(),
  name: z.string(),
  state: z.string(),
  serviceId: z.string().optional(),
  deploymentId: z.string().optional(),
  slot: z.string().optional(),
});

export type AgentContainer = z.infer<typeof agentContainerSchema>;
