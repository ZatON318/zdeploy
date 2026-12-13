import type { ZodError } from "zod";

export function firstIssue(error: ZodError): string {
  return error.issues[0]?.message ?? "Invalid input";
}

/** Expected, user-facing failure. */
export class UserError extends Error {}

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "23505"
  );
}
