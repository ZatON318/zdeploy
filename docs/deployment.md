# Deploying ZDeploy

> **Status: M2 (partial).** The core, the node agent and the edge proxy are
> deployable. WarpScape peer auto-onboarding is still manual; compose services,
> databases and backups are not implemented yet.

## Contents

1. [Architecture](#1-architecture)
2. [Host roles and requirements](#2-host-roles-and-requirements)
3. [Deploy the core](#3-deploy-the-core)
4. [Deploy a node (agent)](#4-deploy-a-node-agent)
5. [Deploy the edge proxy](#5-deploy-the-edge-proxy)
6. [WarpScape integration](#6-warpscape-integration)
7. [Ports and firewall](#7-ports-and-firewall)
8. [Configuration reference](#8-configuration-reference)
9. [Troubleshooting](#9-troubleshooting)
10. [Current limitations](#10-current-limitations)

---

## 1. Architecture

```
                              Browser
                                 │ 80/443
                                 ▼
               ┌──────────────────────────────────┐
               │ VPS (public IP)                  │
               │   edge: nginx + certbot :80/443  │
               │   edge API :8443 (core only)     │
               └───────────────┬──────────────────┘
                               │ WireGuard 10.8.0.0/24
             ┌─────────────────┴─────────────────┐
             ▼                                   ▼
  ┌──────────────────────────┐       ┌──────────────────────────┐
  │ Core host (no public IP) │       │ Node (Linux + Docker)    │
  │ panel :3000              │       │ agent :7717              │
  │ worker, Postgres         │       │ app slots 10.8.0.x:2xxxx │
  └──────────────────────────┘       └──────────────────────────┘
```

Three components:

| Component | What it is | Status |
| --- | --- | --- |
| **Core** | Next.js panel + deploy worker + Postgres | Ready |
| **Node agent** | Go binary/container that builds and runs containers on a node | Ready |
| **Edge proxy** | nginx + certbot on a public VPS; routes pushed by the core | Ready |

The core never needs a public IP. The edge publishes selected routes (including
the panel itself) on the VPS and forwards to `10.8.0.x` over WireGuard.

---

## 2. Host roles and requirements

### Core host

- Linux recommended (Ubuntu/Debian, 2 vCPU / 2 GB RAM minimum; builds happen on
  nodes, not here).
- Docker Engine + Compose plugin (compose deployment).
- For a manual install instead of compose: Node.js **24+**, pnpm **12+**, git.
- Inbound: only the panel port from your LAN/VPN (or nothing, if you access it
  via an SSH tunnel).
- Outbound: HTTP(S) to nodes, git hosts and the VPS.

### Node

- Linux with Docker Engine and `git`.
- The agent needs access to the Docker socket (root or `docker` group).
- Inbound from the core only: agent port `7717` (preferably on the WireGuard
  address).
- No other inbound ports. Published app ports bind to the WireGuard address.

### VPS

- Public IPv4, WireGuard hub (WarpScape), ports 80/443 free or an existing
  proxy you intend to keep.
- 1 vCPU / 1 GB RAM is enough for nginx + certificates.

---

## 3. Deploy the core

### 3.1 Single-host compose (recommended)

Everything needed for a single machine is in `docker-compose.deploy.yml`:
Postgres, database migrations, panel, worker and a node agent. It works on
Linux and Docker Desktop and does not require host networking.

```bash
git clone <your-repository-url> /opt/zdeploy
cd /opt/zdeploy

cp .env.example .env
chmod 600 .env
```

Set at minimum:

```ini
APP_SECRET=<openssl rand -hex 32>
LOCAL_AGENT_TOKEN=<openssl rand -hex 32>
POSTGRES_PASSWORD=<strong password>
# Optional: bind app ports to the WireGuard address
LOCAL_AGENT_WG_IP=10.8.0.5
```

Start it:

```bash
docker compose -f docker-compose.deploy.yml up -d --build
```

What the stack does:

| Service | Purpose |
| --- | --- |
| `postgres` | Database; published on `127.0.0.1:55432` only |
| `migrate` | One-shot `drizzle-kit migrate`; blocks panel/worker until done |
| `panel` | Next.js console; published on `${PANEL_PORT:-3000}` |
| `worker` | Deploy queue, logs, heartbeat, edge sync |
| `agent` | Node agent on the compose network, Docker socket mounted |

The panel reads `LOCAL_AGENT_*` at boot and registers a **Local** server
automatically, so no token copying is needed. `LOCAL_AGENT_WG_IP` decides where
app containers publish their ports (unset means `127.0.0.1`).

Open `http://<core-host>:3000`, create the owner account and deploy a service.

Useful commands:

```bash
docker compose -f docker-compose.deploy.yml ps
docker compose -f docker-compose.deploy.yml logs -f panel worker
docker compose -f docker-compose.deploy.yml pull   # after changing images
docker compose -f docker-compose.deploy.yml up -d --build
```

Migrations run automatically on every `up`. Data lives in the
`zdeploy-postgres-data` and `zdeploy-data` volumes.

To run published images instead of building them, use the release compose:

```bash
docker compose -f docker-compose.release.yml pull
docker compose -f docker-compose.release.yml up -d
```

Images are published by GitHub Actions to
`ghcr.io/zaton318/zdeploy-{panel,worker,agent,edge}`. Pin a build with
`ZDEPLOY_TAG=sha-<commit>` or a release tag. Images are `linux/amd64` only. If
you make the packages private, run `docker login ghcr.io` once.

> The compose agent runs in a container with the Docker socket mounted, so the
> Docker socket is root-equivalent. The agent's port preflight runs inside its
> container; the actual bind is enforced by Docker, and a conflicting host port
> fails the deployment instead of being reused.

### 3.2 Manual install (advanced)

The following steps are for hosts where compose is not an option. They assume
`/opt/zdeploy` and a dedicated `zdeploy` user. Adjust paths to taste; nothing
depends on them.

#### 3.2.1 Prepare the host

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

#### 3.2.2 Get the code

```bash
sudo -iu zdeploy
cd /opt/zdeploy
git clone <your-repository-url> .
# or copy the working tree if the repository is still local
```

#### 3.2.3 Configure environment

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

#### 3.2.4 Start Postgres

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

#### 3.2.5 Install, migrate, build

```bash
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm build
```

`pnpm db:migrate` applies the generated SQL in `packages/db/drizzle/`. Run it on
every upgrade.

#### 3.2.6 Run the core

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

#### 3.2.7 First login

Open `APP_URL` (default `http://<core-host>:3000`). With an empty database the
panel redirects to `/setup`, where you create the owner account. There is no
default password.

If the panel is not reachable from your workstation, use a tunnel:

```bash
ssh -L 3000:127.0.0.1:3000 zdeploy@core-host
# then open http://localhost:3000
```

#### 3.2.8 Data and backups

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

#### 3.2.9 Upgrades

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
pnpm or Postgres. Skip this section for the single-host compose stack — it
already includes an agent. Use it for additional nodes.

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

## 5. Deploy the edge proxy

The edge is a Go binary (`apps/edge`) running with nginx and certbot in a
container on the VPS. The core pushes a complete route snapshot; the edge renders
nginx, tests it, reloads, and keeps the last good config when the core is
unreachable.

| Mode | Ports | TLS |
| --- | --- | --- |
| **dedicated** | 80 / 443 | Let's Encrypt via certbot; the edge owns certificates |
| **behind-proxy** | 127.0.0.1:8080 | Your existing proxy terminates TLS; the edge serves HTTP |

The edge API listens on `8443` and is bearer-token protected. It only needs to be
reachable from the core, not from the internet.

### 5.1 Prerequisites

- VPS with Docker Engine and the Compose plugin.
- Public IPv4 and DNS control for the domains you will route.
- WireGuard hub (WarpScape) with the core and nodes as peers, and app backends
  reachable at `10.8.0.x:port`.
- Ports 80/443 free (dedicated) or an existing proxy (behind-proxy).
- Run `sudo bash install/detect.sh` to confirm what owns 80/443.

### 5.2 Register the edge

1. In the panel open **Edge → Register edge**.
2. Name it, set the API URL (for example `http://203.0.113.10:8443`) and the ACME
   email used for Let's Encrypt.
3. Copy the generated token — it is shown once.

The token is stored encrypted in the core and used for every config push.

### 5.3 Start the edge on the VPS

```bash
git clone <your-repository-url> /opt/zdeploy-edge
cd /opt/zdeploy-edge

cp .env.edge.example .env.edge
chmod 600 .env.edge
# EDGE_TOKEN=<token from the panel>
# EDGE_EMAIL=ops@example.com

docker compose --env-file .env.edge -f docker-compose.edge.yml up -d --build
docker compose --env-file .env.edge -f docker-compose.edge.yml logs -f edge
```

- **Dedicated mode** (default): `EDGE_MODE=dedicated`. The edge binds 80/443,
  serves ACME challenges from its webroot, requests certificates with certbot and
  reloads nginx. Ports must be free.
- **Behind-proxy mode**: `EDGE_MODE=behind-proxy`. The edge listens on
  `127.0.0.1:8080` over HTTP. If your existing proxy is itself a container, set
  `EDGE_HTTP_BIND=0.0.0.0` so it is reachable on the Docker network. TLS and ACME
  stay with the existing proxy.
- The API address is controlled by `EDGE_API_ADDR` (default `0.0.0.0:8443`).
  Firewall it to the core's WireGuard address.

The edge compose file uses host networking, which lets nginx own 80/443 and see
real client addresses. It is intended for a Linux VPS; on Docker Desktop use
published ports and `behind-proxy` for local testing.

### 5.4 Add domains

1. Open a service and use **Domains → Add domain**: hostname plus TLS mode.
2. The core builds the desired route set and pushes it to the edge.
3. The edge renders nginx, runs `nginx -t`, reloads atomically and reports the
   applied revision plus any warnings.
4. Point the domain's DNS A/AAAA record at the VPS.

TLS modes:

- **Let's Encrypt** — HTTP-01 via certbot; requires port 80 and public DNS. The
  edge renews certificates every 12 hours and reloads nginx.
- **External TLS** — the edge does not manage certificates. Mount a certificate
  at `/etc/letsencrypt/live/<domain>/fullchain.pem` and
  `privkey.pem`, or terminate TLS in the existing proxy (behind-proxy mode).
- **HTTP only** — no redirect, no certificate.

Routes target the service's active blue/green port. After a deploy the worker
re-pushes the config, so traffic switches to the new slot without editing nginx.

### 5.5 Operations

- Logs: `docker compose --env-file .env.edge -f docker-compose.edge.yml logs -f edge`
- Health: `curl -H "Authorization: Bearer <token>" http://<vps>:8443/v1/health`
- Status: the same URL under `/v1/status` lists the revision, certificates and
  warnings.
- State lives in the `zdeploy-edge-data` volume (nginx config, revision, ACME
  webroot) and `zdeploy-letsencrypt` (certificates).
- Unconfigured hostnames get `444`; the edge never falls through to another
  vhost.
- If the core is unreachable, the edge keeps serving the last applied config.

### 5.6 Manual fallback

For a single route without the edge agent, a normal nginx on the VPS can proxy to
a backend that is already reachable over WireGuard:

```nginx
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

This is manual: ZDeploy does not manage the config or issue certificates for it.

## 6. WarpScape integration

### Today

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

### Planned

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
| `3000/tcp` | Panel (`PANEL_PORT`) | LAN/VPN; later via the edge |
| `55432/tcp` | Postgres (host publish) | Loopback only |
| `7717/tcp` | Node agent | Compose network or WireGuard / core only |
| `8443/tcp` | Edge API | Core only (firewall it) |
| `20000-29999/tcp` | App slots | Node's WireGuard address only |
| `51820/udp` | WireGuard (WarpScape) | Public on the VPS |
| `80`, `443` | Edge | Public on the VPS |
| `30000-30999` | Reserved for edge stream routes | Public on the VPS (not exposed in the UI yet) |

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
| `APP_SECRET` | yes | — | Encrypts agent and edge tokens (32+ random bytes) |
| `ZDEPLOY_DATA_DIR` | no | `<repo>/.data` | Deployment logs |
| `ZDEPLOY_TOKEN` | agent only | — | Bearer token for the node agent |
| `LOCAL_AGENT_TOKEN` | compose | — | Shared by the bundled agent and panel |
| `LOCAL_AGENT_URL` | no | `http://127.0.0.1:7717` | Manual panel/worker → agent URL |
| `LOCAL_AGENT_WG_IP` | no | — | Bind app ports to this address |
| `PANEL_PORT` | no | `3000` | Host port published by compose |
| `POSTGRES_PASSWORD` | compose | `zdeploy` | Change it on a real deployment |
| `POSTGRES_PORT` | no | `55432` | Loopback port for Postgres |

Agent flags:

| Flag | Default | Purpose |
| --- | --- | --- |
| `--addr` | `127.0.0.1:7717` | Listen address; use the WG IP on nodes |
| `--token` | `$ZDEPLOY_TOKEN` | Bearer token |
| `--version` | — | Print version and exit |

Edge variables (`.env.edge`):

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `EDGE_TOKEN` | yes | — | Token generated when registering the edge |
| `EDGE_MODE` | no | `dedicated` | `dedicated` or `behind-proxy` |
| `EDGE_EMAIL` | dedicated | — | Let's Encrypt account email |
| `EDGE_API_ADDR` | no | `0.0.0.0:8443` | API listen address |
| `EDGE_HTTP_BIND` | no | `127.0.0.1` (behind-proxy) | HTTP bind address |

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

**Panel unreachable in the compose stack**
- `docker compose -f docker-compose.deploy.yml ps` and check `PANEL_PORT`.
- The panel binds `0.0.0.0:3000` inside the container; compose publishes it.
- Check `docker compose ... logs panel` for database connection errors.

**Edge sync fails**
- From the core host: `curl -H "Authorization: Bearer <token>" http://<edge>:8443/v1/health`.
- Ensure port 8443 is reachable and firewalled to the core only.
- Check `docker compose --env-file .env.edge -f docker-compose.edge.yml logs edge`.
- The Edge page shows the last sync error and the edge `/v1/status` returns
  warnings and applied revision.

**Certificates are not issued**
- Let's Encrypt requires public DNS pointing at the VPS, port 80 reachable, and
  `EDGE_EMAIL` set.
- Check the edge logs and `/v1/status`; the route stays on HTTP while issuance
  fails.
- Rate limits are per domain; repeated failed attempts can lock issuance for a
  while.

**Edge returns 444 in a browser**
- The `Host` header does not match any configured domain, or the domain was not
  pushed. Add it on the service page and press **Sync routes** on the Edge page.

**Edge port conflicts**
- Run `install/detect.sh` before installing. ZDeploy never stops an unknown
  process holding 80/443.
- In behind-proxy mode the edge listens on 127.0.0.1:8080 by default; set
  `EDGE_HTTP_BIND=0.0.0.0` if the existing proxy is a container.

---

## 10. Current limitations

- WarpScape peer auto-onboarding is not implemented; peers and WG IPs are manual.
- The edge has no attach mode (system nginx) yet; dedicated and behind-proxy are
  supported.
- Raw TCP/UDP edge routes exist in the edge protocol but are not exposed in the
  UI; WarpScape DNAT forwards remain the manual option.
- Behind-proxy mode does not manage certificates.
- Agent tokens are shown once; there is no rotate button yet.
- Servers and services cannot be deleted from the UI yet (database-level only).
- Git sources are anonymous HTTPS or local file URLs; no deploy keys.
- The compose agent runs with the Docker socket mounted and its port preflight
  runs inside the container; Docker enforces the actual host bind.
- One worker process; no queue sharding. Deployments run one at a time.
- Logs are local files; no log shipping or retention policy.
- No backups UI, compose services, databases or preview environments (M3).
- No rollback button yet; the previous image stays cached and a manual
  redeploy of an older commit is the workaround.
