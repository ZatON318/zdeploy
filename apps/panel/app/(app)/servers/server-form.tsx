"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { FormState } from "@/lib/form";

import { createServerAction } from "./actions";

export function ServerForm() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(createServerAction, {});

  return (
    <form action={formAction} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" placeholder="build-node-01" required />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="agentUrl">Agent URL</Label>
        <Input
          id="agentUrl"
          name="agentUrl"
          placeholder="http://10.8.0.5:7717"
          inputMode="url"
          required
        />
        <p className="text-xs text-muted-foreground">
          Reachable from the core over WireGuard. The agent binds this address and only accepts the
          generated bearer token.
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="wgIp">WireGuard IP (optional)</Label>
        <Input id="wgIp" name="wgIp" placeholder="10.8.0.5" inputMode="numeric" />
        <p className="text-xs text-muted-foreground">
          Leave empty in local development; app ports are then bound to 127.0.0.1.
        </p>
      </div>

      {state.error ? <Alert variant="error">{state.error}</Alert> : null}
      {state.success ? (
        <Alert variant="success">
          <span className="whitespace-pre-wrap break-words font-mono text-xs">{state.success}</span>
        </Alert>
      ) : null}

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Adding…" : "Add server"}
      </Button>
    </form>
  );
}
