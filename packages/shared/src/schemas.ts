import { z } from "zod";

export const setupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(80, "Name must be at most 80 characters"),
  email: z.email("Enter a valid email address").transform((value) => value.toLowerCase()),
  password: z
    .string()
    .min(10, "Password must be at least 10 characters")
    .max(200, "Password must be at most 200 characters"),
});

export const loginSchema = z.object({
  email: z.email("Enter a valid email address").transform((value) => value.toLowerCase()),
  password: z.string().min(1, "Password is required"),
});

export const projectCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Project name must be at least 2 characters")
    .max(64, "Project name must be at most 64 characters"),
  description: z
    .string()
    .trim()
    .max(240, "Description must be at most 240 characters")
    .optional()
    .transform((value) => (value ? value : undefined)),
});

export const serverCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Server name must be at least 2 characters")
    .max(64, "Server name must be at most 64 characters"),
  agentUrl: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined))
    .refine((value) => value === undefined || /^https?:\/\/[^\s]+$/.test(value), {
      message: "Agent URL must start with http:// or https://",
    }),
  wgIp: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined))
    .refine((value) => value === undefined || z.ipv4().safeParse(value).success, {
      message: "WireGuard IP must be a valid IPv4 address",
    }),
});

export const serviceCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Service name must be at least 2 characters")
    .max(64, "Service name must be at most 64 characters"),
  environmentId: z.uuid("Choose an environment"),
  serverId: z.uuid("Choose a server"),
  repoUrl: z
    .string()
    .trim()
    .min(1, "Repository URL is required")
    .refine((value) => /^(https?:\/\/|git@|ssh:\/\/|file:\/\/)/.test(value), {
      message: "Enter an http(s), git@, ssh:// or file:// repository URL",
    }),
  branch: z.string().trim().min(1, "Branch is required").max(120).default("main"),
  dockerfile: z.string().trim().min(1).max(255).default("Dockerfile"),
  context: z.string().trim().min(1).max(255).default("."),
  internalPort: z.coerce
    .number()
    .int("Port must be an integer")
    .min(1, "Port must be between 1 and 65535")
    .max(65535, "Port must be between 1 and 65535")
    .default(80),
});

export type SetupInput = z.infer<typeof setupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ProjectCreateInput = z.infer<typeof projectCreateSchema>;
export type ServerCreateInput = z.infer<typeof serverCreateSchema>;
export type ServiceCreateInput = z.infer<typeof serviceCreateSchema>;

export const edgeCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Edge name must be at least 2 characters")
    .max(64, "Edge name must be at most 64 characters"),
  agentUrl: z
    .string()
    .trim()
    .min(1, "Edge URL is required")
    .refine((value) => /^https?:\/\/[^\s]+$/.test(value), {
      message: "Edge URL must start with http:// or https://",
    }),
  acmeEmail: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined))
    .refine((value) => value === undefined || z.email().safeParse(value).success, {
      message: "Enter a valid ACME email address",
    }),
});

export const domainCreateSchema = z.object({
  serviceId: z.uuid(),
  host: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "Hostname is too short")
    .max(253, "Hostname is too long")
    .refine(
      (value) =>
        /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(value),
      "Enter a hostname like app.example.com",
    ),
  tls: z.enum(["letsencrypt", "external", "none"]).default("letsencrypt"),
});

export type EdgeCreateInput = z.infer<typeof edgeCreateSchema>;
export type DomainCreateInput = z.infer<typeof domainCreateSchema>;
