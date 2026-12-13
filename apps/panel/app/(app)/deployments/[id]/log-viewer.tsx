"use client";

import { useEffect, useRef, useState } from "react";

import { StatusBadge } from "@/components/status-badge";

type Payload = {
  status: string;
  logs: string;
  error: string | null;
};

const TERMINAL = new Set(["running", "failed", "cancelled"]);

export function LogViewer({
  deploymentId,
  initialStatus,
  initialLogs,
  initialError,
}: {
  deploymentId: string;
  initialStatus: string;
  initialLogs: string;
  initialError: string | null;
}) {
  const [payload, setPayload] = useState<Payload>({
    status: initialStatus,
    logs: initialLogs,
    error: initialError,
  });
  const [autoScroll, setAutoScroll] = useState(true);
  const preRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    if (TERMINAL.has(payload.status)) return;

    let cancelled = false;

    const tick = async () => {
      try {
        const response = await fetch(`/api/deployments/${deploymentId}`, { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as Payload;
        if (!cancelled) setPayload(data);
      } catch {
        // Keep the last known logs; the next tick retries.
      }
    };

    const timer = setInterval(() => void tick(), 1_500);
    void tick();

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [deploymentId, payload.status]);

  useEffect(() => {
    const element = preRef.current;
    if (element && autoScroll) {
      element.scrollTop = element.scrollHeight;
    }
  }, [payload.logs, autoScroll]);

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          Build logs
          <StatusBadge status={payload.status} />
          {!TERMINAL.has(payload.status) ? (
            <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" aria-hidden />
          ) : null}
        </div>
        <label className="flex select-none items-center gap-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={autoScroll}
            onChange={(event) => setAutoScroll(event.target.checked)}
            className="size-3.5 accent-indigo-500"
          />
          Auto-scroll
        </label>
      </div>

      <pre
        ref={preRef}
        onScroll={(event) => {
          const element = event.currentTarget;
          const nearBottom =
            element.scrollHeight - element.scrollTop - element.clientHeight < 40;
          if (nearBottom !== autoScroll) setAutoScroll(nearBottom);
        }}
        className="h-[520px] overflow-auto whitespace-pre-wrap break-words bg-black/40 p-4 font-mono text-xs leading-relaxed text-zinc-300"
      >
        {payload.logs || "Waiting for the worker…"}
      </pre>
    </div>
  );
}
