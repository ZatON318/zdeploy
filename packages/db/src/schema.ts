import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/* -------------------------------------------------------------------------- */
/* Enums                                                                      */
/* -------------------------------------------------------------------------- */

export const userRole = pgEnum("user_role", ["owner", "admin", "member"]);
export const serverKind = pgEnum("server_kind", ["core", "app", "edge"]);
export const serverStatus = pgEnum("server_status", ["pending", "online", "offline", "unreachable"]);
export const serviceType = pgEnum("service_type", ["application", "compose", "database"]);
export const serviceStatus = pgEnum("service_status", [
  "idle",
  "deploying",
  "running",
  "stopped",
  "failed",
  "drifted",
]);
export const deploymentStatus = pgEnum("deployment_status", [
  "queued",
  "building",
  "deploying",
  "running",
  "failed",
  "cancelled",
]);
export const tlsMode = pgEnum("tls_mode", ["letsencrypt", "external", "none"]);
export const portProtocol = pgEnum("port_protocol", ["tcp", "udp"]);
export const deploymentSlot = pgEnum("deployment_slot", ["blue", "green"]);
export const tokenKind = pgEnum("token_kind", ["agent", "edge", "api"]);

/* -------------------------------------------------------------------------- */
/* Auth                                                                       */
/* -------------------------------------------------------------------------- */

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: userRole("role").notNull().default("owner"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("sessions_user_id_idx").on(table.userId),
    uniqueIndex("sessions_token_hash_idx").on(table.tokenHash),
  ],
);

/* -------------------------------------------------------------------------- */
/* Infrastructure                                                             */
/* -------------------------------------------------------------------------- */

export const servers = pgTable(
  "servers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    kind: serverKind("kind").notNull().default("app"),
    status: serverStatus("status").notNull().default("pending"),
    /** Address on the WireGuard mesh (10.8.0.0/24 by default). */
    wgIp: text("wg_ip").unique(),
    publicHost: text("public_host"),
    agentVersion: text("agent_version"),
    /** Base URL the core uses to reach the agent over WireGuard, e.g. http://10.8.0.5:7717. */
    agentUrl: text("agent_url"),
    /** AES-GCM encrypted bearer token for the agent API. */
    agentTokenEncrypted: text("agent_token_encrypted"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    installTokenHash: text("install_token_hash"),
    portRangeStart: integer("port_range_start").notNull().default(20000),
    portRangeEnd: integer("port_range_end").notNull().default(29999),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("servers_status_idx").on(table.status)],
);

export const tokens = pgTable(
  "tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    kind: tokenKind("kind").notNull(),
    tokenHash: text("token_hash").notNull(),
    serverId: uuid("server_id").references(() => servers.id, { onDelete: "cascade" }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("tokens_token_hash_idx").on(table.tokenHash)],
);

/* -------------------------------------------------------------------------- */
/* Projects & services                                                        */
/* -------------------------------------------------------------------------- */

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const environments = pgTable(
  "environments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("environments_project_id_idx").on(table.projectId),
    uniqueIndex("environments_project_slug_idx").on(table.projectId, table.slug),
  ],
);

export const services = pgTable(
  "services",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    environmentId: uuid("environment_id")
      .notNull()
      .references(() => environments.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    type: serviceType("type").notNull().default("application"),
    status: serviceStatus("status").notNull().default("idle"),
    serverId: uuid("server_id").references(() => servers.id, { onDelete: "set null" }),
    /** Git source, image source and build settings. */
    source: jsonb("source").$type<Record<string, unknown>>().notNull().default({}),
    /** Runtime settings: ports, env, volumes, healthcheck. */
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    activeSlot: deploymentSlot("active_slot").notNull().default("blue"),
    activeDeploymentId: uuid("active_deployment_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("services_environment_id_idx").on(table.environmentId),
    uniqueIndex("services_environment_slug_idx").on(table.environmentId, table.slug),
  ],
);

export const deployments = pgTable(
  "deployments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    serviceId: uuid("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    status: deploymentStatus("status").notNull().default("queued"),
    slot: deploymentSlot("slot").notNull().default("blue"),
    commitSha: text("commit_sha"),
    commitMessage: text("commit_message"),
    imageTag: text("image_tag"),
    triggeredBy: uuid("triggered_by").references(() => users.id, { onDelete: "set null" }),
    logPath: text("log_path"),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("deployments_service_created_idx").on(table.serviceId, table.createdAt)],
);

export const domains = pgTable(
  "domains",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    serviceId: uuid("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    host: text("host").notNull().unique(),
    port: integer("port").notNull().default(80),
    tls: tlsMode("tls").notNull().default("letsencrypt"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("domains_service_id_idx").on(table.serviceId)],
);

export const portAllocations = pgTable(
  "port_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    port: integer("port").notNull(),
    protocol: portProtocol("protocol").notNull().default("tcp"),
    serviceId: uuid("service_id").references(() => services.id, { onDelete: "cascade" }),
    slot: deploymentSlot("slot"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("port_allocations_server_port_proto_idx").on(
      table.serverId,
      table.port,
      table.protocol,
    ),
    index("port_allocations_service_id_idx").on(table.serviceId),
  ],
);

/* -------------------------------------------------------------------------- */
/* Instance settings                                                          */
/* -------------------------------------------------------------------------- */

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* -------------------------------------------------------------------------- */
/* Inferred types                                                             */
/* -------------------------------------------------------------------------- */

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type Server = typeof servers.$inferSelect;
export type NewServer = typeof servers.$inferInsert;
export type Project = typeof projects.$inferSelect;
export type Environment = typeof environments.$inferSelect;
export type Service = typeof services.$inferSelect;
export type Deployment = typeof deployments.$inferSelect;
export type Domain = typeof domains.$inferSelect;
export type PortAllocation = typeof portAllocations.$inferSelect;
export type Setting = typeof settings.$inferSelect;
