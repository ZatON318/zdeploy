"use client";

import { RefreshCw } from "lucide-react";
import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { FormState } from "@/lib/form";

import { syncEdgeAction } from "./actions";

export function SyncButton() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(syncEdgeAction, {});

  return (
    <div className="flex max-w-md flex-col items-end gap-2">
      <form action={formAction}>
        <Button type="submit" variant="secondary" disabled={pending}>
          <RefreshCw />
          {pending ? "Syncing…" : "Sync routes"}
        </Button>
      </form>
      {state.error ? <Alert variant="error">{state.error}</Alert> : null}
      {state.success ? <Alert variant="success">{state.success}</Alert> : null}
    </div>
  );
}
