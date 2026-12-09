import { cn } from "@/lib/utils";

export function Brand({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 via-primary to-fuchsia-500 text-sm font-bold text-white shadow-[0_0_20px_rgba(108,92,231,0.35)]">
        Z
      </span>
      {!compact ? (
        <span className="flex items-baseline gap-1.5">
          <span className="text-[15px] font-semibold tracking-tight text-foreground">ZDeploy</span>
          <span className="rounded border border-border bg-white/[0.03] px-1.5 py-px text-[10px] font-medium text-muted-foreground">
            v0.1
          </span>
        </span>
      ) : null}
    </div>
  );
}
