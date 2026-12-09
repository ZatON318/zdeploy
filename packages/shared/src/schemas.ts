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
  wgIp: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined))
    .refine((value) => value === undefined || z.ipv4().safeParse(value).success, {
      message: "WireGuard IP must be a valid IPv4 address",
    }),
});

export type SetupInput = z.infer<typeof setupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ProjectCreateInput = z.infer<typeof projectCreateSchema>;
export type ServerCreateInput = z.infer<typeof serverCreateSchema>;
