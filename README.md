# ZDeploy

A self-hosted PaaS for servers that do not have a public IP. The panel runs on
your own network; a small edge on a public VPS fronts the traffic over
WireGuard, with [WarpScape](../WarpScape) managing the tunnel peers.

Three parts:

1. **Core** (`apps/panel`, `apps/worker`) — UI, API, Postgres, deploy engine.
2. **Edge** (`apps/edge`) — nginx on the VPS, routes pushed by the core, certbot.
3. **WarpScape integration** — peer lifecycle + raw port forwards over the
   existing WireGuard hub.

Deployment guide: [docs/deployment.md](docs/deployment.md).

## Status

Milestones 0–2. What exists today:

- pnpm monorepo: panel, worker, Go node agent, Go edge, shared schemas and the Drizzle layer
- One-command single-host stack: `docker-compose.deploy.yml` runs panel, worker,
  Postgres and an agent together
- First-run setup, session auth, Dokploy-style console shell
- Projects, services with reserved blue/green host ports, servers with agent tokens
- Deploy pipeline: git clone → Docker build → container start, streamed logs and
  blue/green handoff (new slot goes live, old container is removed)
- Edge proxy on a VPS: nginx config reconciliation, domain routing, certbot
  (dedicated mode) or behind-proxy mode
- Server heartbeat, agent version tracking and drift detection

WarpScape peer auto-onboarding and compose/database services are next.


## Quick start

### Single-host stack (recommended)

```bash
cp .env.example .env
# set APP_SECRET and LOCAL_AGENT_TOKEN (openssl rand -hex 32)
docker compose -f docker-compose.deploy.yml up -d --build
```

Open http://localhost:3000. The panel, worker, Postgres and a local agent start
together; the panel auto-registers the "Local" server. Set `LOCAL_AGENT_WG_IP`
when app ports should bind to the WireGuard address.

### Development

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

The compose stack already includes one. For extra nodes, build both binaries
(Windows + Linux):

```powershell
powershell -ExecutionPolicy Bypass -File apps/agent/build.ps1
```

Start it on a node with the token shown when the server was added:

```bash
./zdeploy-agent-linux-amd64 --addr 0.0.0.0:7717 --token "<token>"
```

The agent needs `docker` (and `git` for git sources) on `PATH`. Ports are bound
to the server's WireGuard IP, or to `127.0.0.1` when no WG IP is configured.

## Published images

Pushing to `main` or a `v*` tag publishes four images to GitHub Container
Registry via `.github/workflows/docker-publish.yml`:

- `ghcr.io/zaton318/zdeploy-panel`
- `ghcr.io/zaton318/zdeploy-worker`
- `ghcr.io/zaton318/zdeploy-agent`
- `ghcr.io/zaton318/zdeploy-edge`

Use the release compose instead of building locally:

```bash
cp .env.example .env
# set APP_SECRET, LOCAL_AGENT_TOKEN, POSTGRES_PASSWORD
docker compose -f docker-compose.release.yml pull
docker compose -f docker-compose.release.yml up -d
```

Pin a specific build with `ZDEPLOY_TAG=sha-<commit>` or a release tag. Images are
built for `linux/amd64`; build locally on other architectures. If you switch the
packages to private, authenticate once with
`docker login ghcr.io -u <github-user>` (personal access token with
`read:packages`).

## Deploy the edge

Register the edge in the panel (Edge page) and copy the generated token, then
on the VPS:

```bash
cp .env.edge.example .env.edge
# EDGE_TOKEN=..., EDGE_EMAIL=...
docker compose --env-file .env.edge -f docker-compose.edge.yml up -d --build
```

Dedicated mode owns 80/443 and requests certificates with certbot. Set
`EDGE_MODE=behind-proxy` to listen on 127.0.0.1:8080 behind an existing proxy.
Add domains from a service page; the core pushes the full route set and the
worker re-syncs after every deploy.

## Deploy flow

1. `POST` a deployment from the service page; the worker claims the queued row.
2. The worker resolves the inactive slot (`blue`/`green`), its host port and the
   service's source config.
3. The agent clones the branch, builds the Dockerfile, runs the container with
   `io.zdeploy.*` labels and streams NDJSON logs back.
4. On success the service points at the new deployment and the previous slot is
   torn down; on failure the running slot is left untouched.

Logs are written under `.data/deployments/` (override with `ZDEPLOY_DATA_DIR`).
In the compose stack they live in the `zdeploy-data` volume.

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
  worker/       deploy worker (queue, agent calls, logs, edge sync)
  agent/        Go node agent (Docker builds and containers)
  edge/         Go edge proxy (nginx, certbot, route reconciliation)
packages/
  db/           Drizzle schema, client and migrations
  edge/         desired-state builder and edge client
  shared/       Zod schemas, protocol types, constants
```

## Coexistence rules

ZDeploy only mutates Docker resources labelled with
`io.zdeploy.managed=true` and its install id. Unmanaged containers (Portainer,
existing stacks, ...) are read-only in the UI. Host ports are allocated from
`20000-29999`; a port that is already taken makes the deployment fail instead of
being reused. Ports bind to the WireGuard address rather than `0.0.0.0` when a
node has one. See `packages/shared/src/constants.ts`.
