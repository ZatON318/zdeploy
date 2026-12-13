"use client";

import { useActionState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { FormState } from "@/lib/form";

import { createServiceAction } from "../actions";

export function ServiceForm({
  environments,
  servers,
}: {
  environments: { id: string; name: string }[];
  servers: { id: string; name: string }[];
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(createServiceAction, {});

  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="name">Name</Label>
          <Input id="name" name="name" placeholder="api" required />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="environmentId">Environment</Label>
          <Select id="environmentId" name="environmentId" required defaultValue={environments[0]?.id}>
            {environments.map((environment) => (
              <option key={environment.id} value={environment.id}>
                {environment.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="serverId">Server</Label>
        <Select id="serverId" name="serverId" required defaultValue={servers[0]?.id}>
          {servers.map((server) => (
            <option key={server.id} value={server.id}>
              {server.name}
            </option>
          ))}
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="repoUrl">Repository URL</Label>
        <Input
          id="repoUrl"
          name="repoUrl"
          placeholder="https://github.com/org/repo.git"
          required
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="branch">Branch</Label>
          <Input id="branch" name="branch" defaultValue="main" required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="internalPort">Container port</Label>
          <Input
            id="internalPort"
            name="internalPort"
            type="number"
            min={1}
            max={65535}
            defaultValue={80}
            required
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="dockerfile">Dockerfile</Label>
          <Input id="dockerfile" name="dockerfile" defaultValue="Dockerfile" required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="context">Build context</Label>
          <Input id="context" name="context" defaultValue="." required />
        </div>
      </div>

      {state.error ? <Alert variant="error">{state.error}</Alert> : null}

      <Button type="submit" disabled={pending}>
        {pending ? "Creating…" : "Create service"}
      </Button>
    </form>
  );
}
