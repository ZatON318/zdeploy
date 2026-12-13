"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { FormState } from "@/lib/form";

import { createEdgeServerAction } from "./actions";

export function EdgeForm() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    createEdgeServerAction,
    {},
  );

  return (
    <form action={formAction} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" placeholder="edge-01" required />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="agentUrl">Edge API URL</Label>
        <Input
          id="agentUrl"
          name="agentUrl"
          placeholder="http://203.0.113.10:8443"
          inputMode="url"
          required
        />
        <p className="text-xs text-muted-foreground">
          Reachable from the core. Restrict port 8443 to the core&apos;s address in the VPS
          firewall.
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="acmeEmail">ACME email (optional)</Label>
        <Input
          id="acmeEmail"
          name="acmeEmail"
          type="email"
          placeholder="ops@example.com"
        />
        <p className="text-xs text-muted-foreground">
          Required for Let&apos;s Encrypt in dedicated mode.
        </p>
      </div>

      {state.error ? <Alert variant="error">{state.error}</Alert> : null}
      {state.success ? (
        <Alert variant="success">
          <span className="whitespace-pre-wrap break-words font-mono text-xs">{state.success}</span>
        </Alert>
      ) : null}

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Registering…" : "Register edge"}
      </Button>
    </form>
  );
}
