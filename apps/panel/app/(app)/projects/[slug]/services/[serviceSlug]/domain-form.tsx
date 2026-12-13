"use client";

import { Plus } from "lucide-react";
import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { FormState } from "@/lib/form";

import { createDomainAction } from "../actions";

export function DomainForm({
  serviceId,
  projectSlug,
  serviceSlug,
}: {
  serviceId: string;
  projectSlug: string;
  serviceSlug: string;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    createDomainAction,
    {},
  );

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="serviceId" value={serviceId} />
      <input type="hidden" name="projectSlug" value={projectSlug} />
      <input type="hidden" name="serviceSlug" value={serviceSlug} />

      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="host">Hostname</Label>
          <Input id="host" name="host" placeholder="app.example.com" required />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="tls">TLS</Label>
          <Select id="tls" name="tls" defaultValue="letsencrypt">
            <option value="letsencrypt">Let&apos;s Encrypt</option>
            <option value="external">External TLS</option>
            <option value="none">HTTP only</option>
          </Select>
        </div>

        <Button type="submit" disabled={pending}>
          <Plus />
          {pending ? "Adding…" : "Add domain"}
        </Button>
      </div>

      {state.error ? <Alert variant="error">{state.error}</Alert> : null}
      {state.success ? <Alert variant="success">{state.success}</Alert> : null}
    </form>
  );
}
