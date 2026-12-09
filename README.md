# ZDeploy

A self-hosted PaaS for servers that do not have a public IP. The panel runs on
your own network; a small edge on a public VPS fronts the traffic over
WireGuard, with [WarpScape](../WarpScape) managing the tunnel peers.

Three parts:

1. **Core** (`apps/panel`, `apps/worker`) — UI, API, Postgres, deploy engine.
2. **Edge** (`apps/edge-agent`) — nginx on the VPS, routes pushed by the core.
3. **WarpScape integration** — peer lifecycle + raw port forwards over the
   existing WireGuard hub.

## Status

Milestone 0 — foundations. What exists today:

- pnpm monorepo with the panel, shared schemas and the Drizzle database layer
- Postgres in Docker on `127.0.0.1:55432`
- First-run setup, session auth, Dokploy-style console shell
- Projects, servers, edge and network pages (servers/edge/network are read-only
  shells until M1/M2)

## Quick start

```bash
pnpm install
cp .env.example .env
pnpm up          # Postgres on 127.0.0.1:55432
pnpm db:migrate  # apply generated migrations
pnpm dev         # http://localhost:3000
```

Open http://localhost:3000, create the owner account, and you land in the
console.

## Scripts

| Script | Description |
| --- | --- |
| `pnpm dev` | Next.js dev server on port 3000 |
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
