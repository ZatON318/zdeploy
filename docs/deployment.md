# Deploying ZDeploy

> **Status: M1.** The core and the node agent are deployable today. The edge
> proxy is designed but **not implemented yet** (M2). The proxy section below
> describes the target architecture and what is already in place; it is not a
> working installer.

## Contents

1. [Architecture](#1-architecture)
2. [Host roles and requirements](#2-host-roles-and-requirements)
3. [Deploy the core](#3-deploy-the-core)
4. [Deploy a node (agent)](#4-deploy-a-node-agent)
5. [Edge proxy (planned, M2)](#5-edge-proxy-planned-m2)
6. [WarpScape integration](#6-warpscape-integration)
7. [Ports and firewall](#7-ports-and-firewall)
8. [Configuration reference](#8-configuration-reference)
9. [Troubleshooting](#9-troubleshooting)
10. [Current limitations](#10-current-limitations)

---

## 1. Architecture

```
                    Browser
                       │  LAN / VPN (today)
                       │  80/443      (M2, via edge)
                       ▼
        ┌──────────────────────────────┐
        │  Core host (no public IP)    │
        │                              │
        │  panel  :3000                │
        │  worker (outbound only)      │
        │  Postgres 127.0.0.1:55432    │
        └──────────────┬───────────────┘
                       │ HTTP (agent API, M1)
                       │ WireGuard mesh (M2)
                       ▼
        ┌──────────────────────────────┐
        │  Node (Linux + Docker)       │
        │  zdeploy-agent  :7717        │
        │  app slots      10.8.0.x:2xxxx│
        └──────────────────────────────┘
```

Three components:

| Component | What it is | Status |
| --- | --- | --- |
| **Core** | Next.js panel + deploy worker + Postgres | Ready (M1) |
| **Node agent** | Go binary that builds and runs containers on a node | Ready (M1) |
| **Edge proxy** | nginx on a public VPS; routes domains to apps over WireGuard | Planned (M2) |

The core never needs a public IP. Today you reach it over the LAN or a VPN.
In M2 the edge will publish selected routes (including the panel itself) on the
VPS.

---

## 2. Host roles and requirements

### Core host

- Linux recommended (Ubuntu/Debian, 2 vCPU / 2 GB RAM minimum; builds happen on
  nodes, not here).
- Node.js **24+**, pnpm **12+**, git.
- Docker Engine + Compose plugin (only used for Postgres in M1).
- Inbound: only the panel port from your LAN/VPN (or nothing, if you access it
  via an SSH tunnel).
- Outbound: HTTP(S) to nodes, git hosts and (later) the VPS.

### Node

- Linux with Docker Engine and `git`.
- The agent needs access to the Docker socket (root or `docker` group).
- Inbound from the core only: agent port `7717` (preferably on the WireGuard
  address).
- No other inbound ports. Published app ports bind to the WireGuard address.

### VPS (M2)

- Public IPv4, WireGuard hub (WarpScape), ports 80/443 free or an existing
  proxy you intend to keep.
- 1 vCPU / 1 GB RAM is enough for nginx + certificates.

---

## 3. Deploy the core

These steps assume `/opt/zdeploy` and a dedicated `zdeploy` user. Adjust paths
to taste; nothing depends on them.

### 3.1 Prepare the host

```bash
sudo useradd --system --create-home --shell /bin/bash zdeploy
sudo mkdir -p /opt/zdeploy
sudo chown zdeploy:zdeploy /opt/zdeploy

# Docker access for the compose command
sudo usermod -aG docker zdeploy
```

Installing Node 24 and pnpm is distro-specific; one option on Debian/Ubuntu:

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs
sudo npm install -g pnpm@12
```

Verify: `node -v` (≥24), `pnpm -v` (≥12), `docker compose version`.

### 3.2 Get the code

```bash
sudo -iu zdeploy
cd /opt/zdeploy
git clone <your-repository-url> .
# or copy the working tree if the repository is still local
```

### 3.3 Configure environment

```bash
cp .env.example .env
chmod 600 .env
```

Edit `.env`:

```ini
# Change the password and keep it in sync with docker-compose.yml.
DATABASE_URL=postgres://zdeploy:CHANGE_ME@127.0.0.1:55432/zdeploy

# The public (or LAN) URL people use to open the panel.
# https:// enables secure session cookies.
APP_URL=http://zdeploy.lan:3000

# openssl rand -hex 32
APP_SECRET=CHANGE_ME
```

`APP_SECRET` encrypts agent tokens at rest. Losing it means every node has to be
registered again — back it up with the database.

If you expose the panel over HTTPS (temporary reverse proxy or the M2 edge), set
`APP_URL` to the `https://` URL so the session cookie is marked `Secure`.

### 3.4 Start Postgres

The dev compose file binds Postgres to `127.0.0.1:55432` so it cannot collide
with an existing Postgres on `5432`.

```bash
cd /opt/zdeploy
docker compose up -d postgres
docker compose ps
```

For production, change the Postgres password in both `docker-compose.yml` and
`DATABASE_URL`. The container uses the named volume
`zdeploy-postgres-data`; it is safe to recreate the container.

### 3.5 Install, migrate, build

```bash
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm build
```

`pnpm db:migrate` applies the generated SQL in `packages/db/drizzle/`. Run it on
every upgrade.

### 3.6 Run the core

The core is two processes sharing the same database:

- **panel** — `next start` on port 3000.
- **worker** — claims queued deployments and talks to agents.

For a quick check:

```bash
pnpm --filter @zdeploy/panel start     # terminal 1
pnpm --filter @zdeploy/worker start    # terminal 2
```

For a real deployment, use systemd. `/etc/systemd/system/zdeploy-panel.service`:

```ini
[Unit]
Description=ZDeploy panel
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=simple
User=zdeploy
WorkingDirectory=/opt/zdeploy
EnvironmentFile=/opt/zdeploy/.env
ExecStart=/usr/local/bin/pnpm --filter @zdeploy/panel start
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/zdeploy-worker.service`:

```ini
[Unit]
Description=ZDeploy worker
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=simple
User=zdeploy
WorkingDirectory=/opt/zdeploy
EnvironmentFile=/opt/zdeploy/.env
Environment=ZDEPLOY_DATA_DIR=/var/lib/zdeploy
StateDirectory=zdeploy
ExecStart=/usr/local/bin/pnpm --filter @zdeploy/worker start
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

`StateDirectory=zdeploy` creates `/var/lib/zdeploy` for deployment logs. Adjust
the `pnpm` path (`command -v pnpm`); systemd does not inherit your shell PATH.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now zdeploy-panel zdeploy-worker
sudo systemctl status zdeploy-panel --no-pager
```

### 3.7 First login

Open `APP_URL` (default `http://<core-host>:3000`). With an empty database the
panel redirects to `/setup`, where you create the owner account. There is no
default password.

If the panel is not reachable from your workstation, use a tunnel:

```bash
ssh -L 3000:127.0.0.1:3000 zdeploy@core-host
# then open http://localhost:3000
```

### 3.8 Data and backups

| Data | Location |
| --- | --- |
| Everything relational (projects, servers, deployments, settings) | Postgres volume `zdeploy-postgres-data` |
| Deployment logs | `/var/lib/zdeploy/deployments/*.log` (or `ZDEPLOY_DATA_DIR`) |
| Agent tokens | encrypted in Postgres; requires `APP_SECRET` to decrypt |

Back up both the database and `APP_SECRET`:

```bash
docker exec zdeploy-postgres pg_dump -U zdeploy zdeploy > zdeploy-$(date +%F).sql
sudo tar czf zdeploy-data-$(date +%F).tar.gz /var/lib/zdeploy
```

### 3.9 Upgrades

```bash
cd /opt/zdeploy
git pull
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm build
sudo systemctl restart zdeploy-panel zdeploy-worker
```

The worker is safe to restart between deployments; a build interrupted by a
restart is marked `failed` and can be retried from the service page.

---

## 4. Deploy a node (agent)

The node runs the Go agent. It needs Docker and git; it does not need Node,
pnpm or Postgres.

### 4.1 Install prerequisites

```bash
# Debian/Ubuntu example
sudo apt-get update
sudo apt-get install -y docker.io git ca-certificates
sudo systemctl enable --now docker
```

The Docker socket is root-equivalent; treat the agent process as privileged.
The service user is created in step 4.3.

### 4.2 Build the agent binary

Build on your workstation (Windows dev):

```powershell
powershell -ExecutionPolicy Bypass -File apps/agent/build.ps1
# outputs apps/agent/bin/zdeploy-agent-linux-amd64
```

Or build on the node itself if Go is installed:

```bash
cd apps/agent
GOOS=linux GOARCH=amd64 go build -trimpath -ldflags "-s -w" \
  -o /tmp/zdeploy-agent-linux-amd64 .
```

Copy it to the node:

```bash
scp apps/agent/bin/zdeploy-agent-linux-amd64 node:/tmp/zdeploy-agent
```

### 4.3 Install and run

```bash
sudo install -m 0755 /tmp/zdeploy-agent /usr/local/bin/zdeploy-agent
sudo useradd --system --create-home --shell /usr/sbin/nologin --groups docker zdeploy 2>/dev/null || true

sudo mkdir -p /etc/zdeploy
sudo tee /etc/zdeploy/agent.env >/dev/null <<'EOF'
ZDEPLOY_TOKEN=PASTE_TOKEN_HERE
EOF
sudo chmod 600 /etc/zdeploy/agent.env
sudo chown root:root /etc/zdeploy/agent.env
```

Use the token shown when the server was added in the panel. Tokens are displayed
once and stored encrypted.

Bind the agent to the WireGuard address so it is not reachable from the LAN or
the internet:

```ini
# /etc/systemd/system/zdeploy-agent.service
[Unit]
Description=ZDeploy node agent
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=simple
User=zdeploy
EnvironmentFile=/etc/zdeploy/agent.env
ExecStart=/usr/local/bin/zdeploy-agent --addr 10.8.0.5:7717
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Replace `10.8.0.5` with the node's WireGuard IP. Without WireGuard (local test),
use `--addr 0.0.0.0:7717` and firewall the port to the core host only.

If the WireGuard interface is brought up by `wg-quick` or WarpScape, add the
corresponding unit to `After=` (for example `After=wg-quick@wg0.service`) so the
agent does not start before its bind address exists.

On a Windows development machine, the same agent can run locally:

```powershell
powershell -ExecutionPolicy Bypass -File apps/agent/run.ps1 -Token "<token>"
```

It needs Docker Desktop running; use `http://127.0.0.1:7717` as the agent URL.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now zdeploy-agent
sudo journalctl -u zdeploy-agent -f
```

### 4.4 Register the server in the panel

Servers → Register a server:

- **Name** — display name, e.g. `build-node-01`.
- **Agent URL** — reachable from the core, e.g. `http://10.8.0.5:7717`.
  For a node on the same machine as the core, `http://127.0.0.1:7717`.
- **WireGuard IP** — e.g. `10.8.0.5`. App ports bind to this address. Leave
  empty only for local testing; the fallback is `127.0.0.1`.

After saving, copy the generated token and put it in
`/etc/zdeploy/agent.env`, then start/restart the agent. The server row flips to
`online` after the worker's next heartbeat (≤30 s).

### 4.5 Verify

From the core host:

```bash
curl -s -H "Authorization: Bearer <token>" http://10.8.0.5:7717/v1/health
```

Expected:

```json
{"status":"ok","version":"0.1.0","protocol":1,"os":"linux","arch":"amd64","docker":"29.x"}
```

Then deploy a service and check the node:

```bash
docker ps --filter label=io.zdeploy.managed=true
```

### 4.6 Ports, labels and coexistence

- Host ports are allocated from `20000-29999` per node, two per service
  (blue/green), and bound to the server's WireGuard IP.
- Before starting a container the agent verifies the port is actually free.
  Ports already used by Portainer, existing containers or host services are
  never reused.
- Every container carries `io.zdeploy.managed=true` plus install, service,
  deployment and slot labels. All agent cleanup is label-scoped — it will not
  touch unmanaged containers, volumes or networks.
- Images are named `zdeploy/<service>:<deployment-id>` and removed only via
  agent teardown of its own slots.

### 4.7 Updating the agent

```bash
sudo install -m 0755 /tmp/zdeploy-agent /usr/local/bin/zdeploy-agent
sudo systemctl restart zdeploy-agent
```

Running containers are unaffected; only the API process restarts.

---

## 5. Edge proxy (planned, M2)

> **Not implemented.** There is no `zdeploy-edge` binary, container or installer
> yet. Do not deploy this section as-is.

### 5.1 What it will do

The edge is the public face of the stack. It runs on a VPS with a public IP,
terminates TLS, and forwards HTTP(S), TCP and UDP to backends reachable over
WireGuard (`10.8.0.x`). It also exposes the panel and receives git webhooks for
the core — the only two routes the core needs from the internet.

The core remains the source of truth. It pushes a complete desired-state
snapshot:

```
{ revision, httpRoutes: [{ domain, upstream, tls, redirectToHttps }],
  streamRoutes: [{ protocol, publicPort, upstream }] }
```

The edge renders nginx config, runs `nginx -t`, reloads atomically and keeps the
last known-good config if the core is unreachable. Unknown hosts get `444`; the
edge never falls through to another vhost.

### 5.2 Deployment modes

The M2 installer will detect what already owns ports 80/443 and pick a mode:

| Mode | When | Behaviour |
| --- | --- | --- |
| **Dedicated** | 80/443 free | Isolated nginx + ACME; the edge owns TLS |
| **Behind proxy** | Existing nginx/Caddy/Traefik owns 80/443 | Edge listens on `127.0.0.1:8080`; the existing proxy terminates TLS and forwards |
| **Attach** (M3) | You want to keep system nginx | One include file is added to the system nginx; the edge reloads it |

The dedicated mode is the target for a clean VPS. Behind-proxy mode is the
compatibility path: ZDeploy loses ACME control, so the UI will show
`TLS: external` and wildcard preview deployments will require your proxy's DNS
setup.

### 5.3 What exists today

`install/detect.sh` — a read-only preflight that reports port ownership, known
proxies, Docker availability and whether `10.8.0.0/24` already collides on the
host:

```bash
sudo bash install/detect.sh
sudo bash install/detect.sh --json
```

It is safe to run now; it changes nothing. It will be the first step of the edge
installer.

### 5.4 Interim manual setup

Until the edge exists, you can front individual backends with a normal nginx on
the VPS if those backends are already reachable over the WarpScape mesh:

```nginx
# /etc/nginx/sites-enabled/demo.conf
server {
    listen 80;
    server_name demo.example.com;

    location / {
        proxy_pass http://10.8.0.5:20001;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

This is manual on purpose: ZDeploy does not manage this config, does not issue
certificates for it, and will not reconcile it. It is only a stopgap to verify
that the mesh path works before M2.

### 5.5 Planned VPS prerequisites

- Public IPv4 and DNS control for the domains you will route.
- WireGuard hub running (WarpScape) with the core and nodes as peers.
- Ports 80/443 reachable (or an existing proxy, per 5.2).
- Outbound access to the core's agent/edge API over the tunnel.
- ACME: HTTP-01 works for individual hosts; wildcard certificates require
  DNS-01 provider credentials in the panel.

---

## 6. WarpScape integration

### Today (M1)

WarpScape is not called by ZDeploy. The workflow is manual:

1. Create a peer in WarpScape for the core host and for every node.
2. Install the WireGuard config on those machines.
3. In ZDeploy, put each node's WG IP in its server record and start the agent
   bound to that IP (`--addr 10.8.0.5:7717`).
4. Make sure the core can reach `10.8.0.x` (core is itself a peer, or on the
   same LAN).

The core only uses the agent URL. If the tunnel is up, everything works the same
as a LAN deployment. Avoid using WarpScape's DNAT port forwards for app traffic
that the edge will route; the edge dials `10.8.0.x:port` directly.

### Planned (M2)

WarpScape gets an API-key-authenticated namespace:

```
POST   /api/v1/peers               create a peer (tagged zdeploy)
GET    /api/v1/peers/:id/config    fetch the WireGuard config
DELETE /api/v1/peers/:id
GET    /api/v1/status              handshakes, rx/tx
POST   /api/v1/forwards            idempotent raw TCP/UDP forwards
```

Server onboarding will then create the peer, hand back a one-line installer and
let the agent register itself — no manual WG IP or token copying.

---

## 7. Ports and firewall

| Port | Component | Exposure |
| --- | --- | --- |
| `3000/tcp` | Panel | LAN/VPN; later the edge route |
| `55432/tcp` | Postgres | Loopback only |
| `7717/tcp` | Node agent | WireGuard / core only |
| `20000-29999/tcp` | App slots | Node's WireGuard address only |
| `51820/udp` | WireGuard (WarpScape) | Public on the VPS |
| `80`, `443` | Edge (M2) | Public on the VPS |
| `30000-30999` | Edge stream routes (M2) | Public on the VPS |

The worker makes outbound connections only.

Minimal firewall on a node (example with ufw):

```bash
sudo ufw default deny incoming
sudo ufw allow from 10.8.0.0/24 to any port 7717 proto tcp
sudo ufw allow from 10.8.0.0/24 to any port 20000:29999 proto tcp
sudo ufw enable
```

Adjust the source range if the core is not on the mesh.

---

## 8. Configuration reference

Variables live in `/opt/zdeploy/.env` (or the systemd `EnvironmentFile`).

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | yes | — | Postgres connection string |
| `APP_URL` | recommended | `http://localhost:3000` | Public panel URL; `https://` enables secure cookies |
| `APP_SECRET` | yes | — | Encrypts agent tokens (32+ random bytes) |
| `ZDEPLOY_DATA_DIR` | no | `<repo>/.data` | Deployment logs |
| `ZDEPLOY_TOKEN` | agent only | — | Bearer token for the node agent |

Agent flags:

| Flag | Default | Purpose |
| --- | --- | --- |
| `--addr` | `127.0.0.1:7717` | Listen address; use the WG IP on nodes |
| `--token` | `$ZDEPLOY_TOKEN` | Bearer token |
| `--version` | — | Print version and exit |

---

## 9. Troubleshooting

**Server stays `pending` or `offline`**
- `curl -H "Authorization: Bearer <token>" http://<agent-url>/v1/health` from
  the core host.
- Check `systemctl status zdeploy-agent` and `journalctl -u zdeploy-agent`.
- Verify the core can route to the WG IP (`ip route get 10.8.0.5`).
- The heartbeat runs every 30 s; give it one cycle.

**Deploy fails with `host port ... is not available`**
- Something on the node already listens on the reserved port. Find it with
  `ss -lntp | grep <port>` and remove the conflicting allocation or container.
- ZDeploy never steals a port; this is intentional.

**Deploy fails with `docker daemon unavailable`**
- The agent process cannot reach Docker. Check group membership
  (`id zdeploy`), socket permissions, and `docker info` as that user.

**Build fails on `git clone`**
- M1 supports anonymous HTTPS and `file://` repositories. Private repositories
  need a deploy key or token in the URL; managed git credentials arrive later.
- Check that `git` is installed and can reach the host from the node.

**Panel loads but logs stay empty**
- The worker must be running. Check `systemctl status zdeploy-worker`; logs are
  written to `ZDEPLOY_DATA_DIR/deployments/<id>.log`.
- The deployment page polls every 1.5 s and stops when the status is terminal.

**Session login fails after enabling HTTPS**
- Set `APP_URL=https://...` so the cookie is secure. If you access over plain
  HTTP while `APP_URL` is https, the browser will not send the cookie.

**Edge (M2) port conflicts**
- Run `install/detect.sh` before installing. ZDeploy never stops an unknown
  process holding 80/443.

---

## 10. Current limitations

- No edge proxy yet; public routing, ACME and webhooks are M2.
- No automatic WarpScape peer onboarding yet.
- Agent tokens are shown once; there is no rotate button yet.
- Servers and services cannot be deleted from the UI yet (database-level only).
- Git sources are anonymous HTTPS or local file URLs; no deploy keys.
- One worker process; no queue sharding. Deployments run one at a time.
- Logs are local files; no log shipping or retention policy.
- No backups UI, compose services, databases or preview environments (M3).
- No rollback button yet; the previous image stays cached and a manual
  redeploy of an older commit is the workaround.
