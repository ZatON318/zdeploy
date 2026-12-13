# ZDeploy

A self-hosted PaaS for servers that do not have a public IP. The panel runs on
your own network; a small edge on a public VPS fronts the traffic over
WireGuard, with [WarpScape](../WarpScape) managing the tunnel peers.

Three parts:

1. **Core** (`apps/panel`, `apps/worker`) — UI, API, Postgres, deploy engine.
2. **Edge** (`apps/edge-agent`, M2) — nginx on the VPS, routes pushed by the core.
3. **WarpScape integration** — peer lifecycle + raw port forwards over the
   existing WireGuard hub.

Deployment guide: [docs/deployment.md](docs/deployment.md).

## Status

Milestones 0–1. What exists today:

- pnpm monorepo: panel, worker, Go node agent, shared schemas and the Drizzle layer
- Postgres in Docker on `127.0.0.1:55432`
- First-run setup, session auth, Dokploy-style console shell
- Projects, services with reserved blue/green host ports, servers with agent tokens
- Deploy pipeline: git clone → Docker build → container start, streamed logs and
  blue/green handoff (new slot goes live, old container is removed)
- Server heartbeat, agent version tracking and drift detection

Production deploys over the edge and WarpScape onboarding land in M2; compose,
databases, backups and previews follow in M3.

## Quick start

```bash
pnpm install
cp .env.example .env
pnpm up          # Postgres on 127.0.0.1:55432
pnpm db:migrate  # apply generated migrations
pnpm dev         # panel on :3000 + worker
```

Open http://localhost:3000, create the owner account, and you land in the
console.

## Run an agent

Build both binaries (Windows + Linux):

```powershell
powershell -ExecutionPolicy Bypass -File apps/agent/build.ps1
```

Start it on a node with the token shown when the server was added:

```bash
./zdeploy-agent-linux-amd64 --addr 0.0.0.0:7717 --token "<token>"
```

The agent needs `docker` (and `git` for git sources) on `PATH`. Ports are bound
to the server's WireGuard IP, or to `127.0.0.1` when no WG IP is configured.

## Deploy flow

1. `POST` a deployment from the service page; the worker claims the queued row.
2. The worker resolves the inactive slot (`blue`/`green`), its host port and the
   service's source config.
3. The agent clones the branch, builds the Dockerfile, runs the container with
   `io.zdeploy.*` labels and streams NDJSON logs back.
4. On success the service points at the new deployment and the previous slot is
   torn down; on failure the running slot is left untouched.

Logs are written under `.data/deployments/` (override with `ZDEPLOY_DATA_DIR`).


## Scripts

| Script | Description |
| --- | --- |
| `pnpm dev` | Panel + worker in parallel |
| `pnpm dev:panel` | Next.js dev server on port 3000 |
| `pnpm dev:worker` | Deploy worker only |
| `pnpm build` | Production build of the panel |
| `pnpm typecheck` | TypeScript across all workspace packages |
| `pnpm db:migrate` | Apply generated migrations |
| `pnpm db:generate` | Generate a migration after schema changes |
| `pnpm db:push` | Push schema directly (interactive, dev only) |
| `pnpm db:studio` | Drizzle Studio |
| `pnpm up` / `pnpm down` | Start/stop the dev Postgres container |

## Layout

```
apps/
  panel/        Next.js console (UI + server actions)
  worker/       deploy worker (queue, agent calls, logs, heartbeats)
  agent/        Go node agent (Docker builds and containers)
packages/
  db/           Drizzle schema, client and migrations
  shared/       Zod schemas, protocol types, constants
```

## Coexistence rules

ZDeploy only mutates Docker resources labelled with
`io.zdeploy.managed=true` and its install id. Unmanaged containers (Portainer,
existing stacks, ...) are read-only in the UI. Host ports are allocated from
`20000-29999` only after checking real bindings, and are bound to the
WireGuard address rather than `0.0.0.0`. See `packages/shared/src/constants.ts`.
