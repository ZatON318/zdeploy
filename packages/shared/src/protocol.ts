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
  httpRoutes: z.array(edgeHttpRouteSchema),
  streamRoutes: z.array(edgeStreamRouteSchema),
});

export const edgeApplyResultSchema = z.object({
  revision: z.number().int().nonnegative(),
  appliedAt: z.string(),
  nginxOk: z.boolean(),
  activeRoutes: z.number().int().nonnegative(),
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
