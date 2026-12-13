import * as React from "react";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react";

import { cn } from "@/lib/utils";

const styles = {
  error: "border-danger/30 bg-danger/10 text-rose-300",
  warning: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  success: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  info: "border-primary/30 bg-primary/10 text-indigo-300",
} as const;

const icons = {
  error: AlertTriangle,
  warning: AlertTriangle,
  success: CheckCircle2,
  info: Info,
} as const;

export function Alert({
  variant = "info",
  className,
  children,
}: {
  variant?: keyof typeof styles;
  className?: string;
  children: React.ReactNode;
}) {
  const Icon = icons[variant];

  return (
    <div
      role="alert"
      className={cn("flex items-start gap-2 rounded-lg border px-3 py-2 text-sm", styles[variant], className)}
    >
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="text-pretty">{children}</div>
    </div>
  );
}
