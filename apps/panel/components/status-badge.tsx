import { Badge } from "@/components/ui/badge";

const variants: Record<string, "default" | "success" | "warning" | "danger" | "muted"> = {
  queued: "muted",
  building: "warning",
  deploying: "warning",
  running: "success",
  stopped: "muted",
  idle: "muted",
  failed: "danger",
  cancelled: "muted",
  drifted: "danger",
  pending: "warning",
  online: "success",
  offline: "muted",
  unreachable: "danger",
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge variant={variants[status] ?? "muted"} className={className}>
      {status}
    </Badge>
  );
}
