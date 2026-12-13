import {
  agentContainerSchema,
  agentEventSchema,
  type AgentContainer,
  type AgentDeployJob,
} from "@zdeploy/shared";
import { z } from "zod";

export type DeployResult = {
  ok: boolean;
  error?: string;
  containerId?: string;
  containerName?: string;
};

function agentBase(agentUrl: string): string {
  return agentUrl.replace(/\/+$/, "");
}

export async function agentHealth(
  agentUrl: string,
  token: string,
): Promise<{ ok: boolean; version?: string; docker?: string }> {
  const response = await fetch(`${agentBase(agentUrl)}/v1/health`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(4_000),
  });

  if (!response.ok) return { ok: false };
  const body = (await response.json()) as { version?: string; docker?: string };
  return { ok: true, version: body.version, docker: body.docker };
}

/**
 * Calls the agent and streams NDJSON events. Build output is forwarded to
 * `onLog` line by line; the final `result` event is returned.
 */
export async function streamDeploy(
  agentUrl: string,
  token: string,
  job: AgentDeployJob,
  onLog: (line: string) => void,
  signal?: AbortSignal,
): Promise<DeployResult> {
  const response = await fetch(`${agentBase(agentUrl)}/v1/deploy`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(job),
    signal: signal ?? AbortSignal.timeout(30 * 60_000),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Agent rejected the deploy (${response.status}): ${text.slice(0, 500)}`);
  }

  if (!response.body) {
    throw new Error("Agent returned an empty response body");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: DeployResult | null = null;

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let payload: unknown;
    try {
      payload = JSON.parse(trimmed);
    } catch {
      onLog(trimmed);
      return;
    }

    const event = agentEventSchema.safeParse(payload);
    if (!event.success) {
      onLog(trimmed);
      return;
    }

    if (event.data.type === "log") {
      onLog(event.data.message);
    } else {
      result = {
        ok: event.data.ok,
        error: event.data.error,
        containerId: event.data.containerId,
        containerName: event.data.containerName,
      };
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      handleLine(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
    }
  }

  if (buffer.trim()) handleLine(buffer);
  if (!result) throw new Error("Agent stream ended without a result event");
  return result;
}

export async function teardownAgent(
  agentUrl: string,
  token: string,
  serviceId: string,
  keepDeploymentId: string,
): Promise<void> {
  const response = await fetch(`${agentBase(agentUrl)}/v1/teardown`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ serviceId, keepDeploymentId }),
    signal: AbortSignal.timeout(30_000),
  });

  if (!response.ok) {
    throw new Error(`Agent teardown failed (${response.status})`);
  }
}

export async function listAgentContainers(
  agentUrl: string,
  token: string,
  serviceId?: string,
): Promise<AgentContainer[]> {
  const url = new URL(`${agentBase(agentUrl)}/v1/containers`);
  if (serviceId) url.searchParams.set("serviceId", serviceId);

  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) throw new Error(`Agent container list failed (${response.status})`);

  const body = await response.json();
  const parsed = z.array(agentContainerSchema).safeParse(body);
  if (!parsed.success) throw new Error("Agent returned an unexpected container list");
  return parsed.data;
}
