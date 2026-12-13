export const APP_NAME = "ZDeploy";
export const APP_VERSION = "0.1.0";

/**
 * Host ports are allocated from these ranges only after checking real
 * bindings on the node. Never assume a port is free.
 */
export const PORT_RANGES = {
  /** App slots on a node (blue/green). Bound to the WireGuard address. */
  appHostPorts: { start: 20000, end: 29999 },
  /** Public TCP/UDP routes exposed by the edge on the VPS. */
  edgeStreamPorts: { start: 30000, end: 30999 },
} as const;

/**
 * Every Docker object created by ZDeploy carries these labels. The agent
 * filters all destructive operations by `managed` + `install`.
 */
export const LABELS = {
  managed: "io.zdeploy.managed",
  install: "io.zdeploy.install",
  project: "io.zdeploy.project",
  service: "io.zdeploy.service",
  deployment: "io.zdeploy.deployment",
  slot: "io.zdeploy.slot",
  role: "io.zdeploy.role",
} as const;

/** Matches WarpScape's defaults. Change together with the VPN setup. */
export const WG_DEFAULTS = {
  subnet: "10.8.0.0/24",
  hubIp: "10.8.0.1",
  listenPort: 51820,
} as const;

export const SESSION_COOKIE = "zdeploy_session";
export const SESSION_TTL_DAYS = 30;

export const AGENT_DEFAULT_PORT = 7717;

export const MANAGED_BY = "zdeploy";
