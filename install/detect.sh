#!/usr/bin/env bash
# ZDeploy edge preflight.
#
# Reports what already owns the public ports on this host and which edge mode
# is safe to install. Read-only: nothing is changed.
#
# Usage: ./detect.sh [--json]

set -uo pipefail

JSON=0
[[ "${1:-}" == "--json" ]] && JSON=1

have() { command -v "$1" >/dev/null 2>&1; }

port_owner() {
  local port="$1"
  if have ss; then
    ss -lntup "sport = :${port}" 2>/dev/null | awk 'NR>1 {print $6" "$7; exit}'
  elif have lsof; then
    lsof -nP -iTCP:"${port}" -sTCP:LISTEN 2>/dev/null | awk 'NR==2 {print $1" pid="$2; exit}'
  fi
}

port_owner_pid() {
  local port="$1"
  if have ss; then
    ss -lntup "sport = :${port}" 2>/dev/null | awk 'NR>1' | grep -o 'pid=[0-9]*' | head -n1 | cut -d= -f2
  elif have lsof; then
    lsof -nP -iTCP:"${port}" -sTCP:LISTEN 2>/dev/null | awk 'NR==2 {print $2; exit}'
  fi
}

process_name() {
  local pid="$1"
  [[ -z "$pid" ]] && return
  [[ -r "/proc/${pid}/comm" ]] && cat "/proc/${pid}/comm" && return
  ps -p "$pid" -o comm= 2>/dev/null
}

owner80="$(port_owner 80)"
owner443="$(port_owner 443)"
owner80pid="$(port_owner_pid 80)"
owner443pid="$(port_owner_pid 443)"
proc80="$(process_name "$owner80pid")"
proc443="$(process_name "$owner443pid")"

docker_available=0
have docker && docker info >/dev/null 2>&1 && docker_available=1

known_proxy=""
for candidate in nginx caddy traefik; do
  if [[ "$proc80" == *"$candidate"* || "$proc443" == *"$candidate"* || "$owner80" == *"$candidate"* || "$owner443" == *"$candidate"* ]]; then
    known_proxy="$candidate"
    break
  fi
  if have pgrep && pgrep -x "$candidate" >/dev/null 2>&1; then
    known_proxy="$candidate"
    break
  fi
done

wg_interface=""
if have wg; then
  wg_interface="$(wg show interfaces 2>/dev/null | awk '{print $1}')"
fi

subnet_conflict=0
if ip -4 addr show 2>/dev/null | grep -q '10\.8\.0\.'; then
  subnet_conflict=1
fi

mode="dedicated"
reason="Ports 80 and 443 are free."
if [[ -n "$owner80" && -n "$owner443" ]]; then
  if [[ -n "$known_proxy" ]]; then
    mode="behind-proxy"
    reason="Detected ${known_proxy} on the public ports."
  else
    mode="abort"
    reason="Ports 80/443 are owned by an unknown process."
  fi
elif [[ -n "$owner80" || -n "$owner443" ]]; then
  mode="abort"
  reason="Only one of 80/443 is in use; a half-configured edge is not safe."
fi

if [[ "$JSON" -eq 1 ]]; then
  cat <<EOF
{
  "mode": "${mode}",
  "reason": "${reason}",
  "knownProxy": "${known_proxy}",
  "port80": {"owner": "${owner80}", "process": "${proc80}"},
  "port443": {"owner": "${owner443}", "process": "${proc443}"},
  "docker": ${docker_available},
  "wireguardInterfaces": "${wg_interface}",
  "subnetConflict": ${subnet_conflict}
}
EOF
  exit 0
fi

echo "ZDeploy edge preflight"
echo "----------------------"
printf 'Port 80:      %s %s\n' "${proc80:-free}" "${owner80:+($owner80)}"
printf 'Port 443:     %s %s\n' "${proc443:-free}" "${owner443:+($owner443)}"
printf 'Known proxy:  %s\n' "${known_proxy:-none}"
printf 'Docker:       %s\n' "$([[ $docker_available -eq 1 ]] && echo available || echo unavailable)"
printf 'WireGuard:    %s\n' "${wg_interface:-no interfaces}"
if [[ "$subnet_conflict" -eq 1 ]]; then
  printf '10.8.0.0/24:  *** already routed on this host; WireGuard mesh will collide ***\n'
else
  printf '10.8.0.0/24:  free\n'
fi
echo
echo "Recommended mode: ${mode}"
echo "Reason: ${reason}"

if [[ "$mode" == "abort" ]]; then
  exit 2
fi
