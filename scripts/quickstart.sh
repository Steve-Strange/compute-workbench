#!/usr/bin/env bash
# Run from a trusted local terminal. Startup output includes the login secret.
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
if [[ $(uname -s) != Linux || $EUID == 0 ]]; then
  echo "Run as a regular Linux user. The browser can open a shell as this user." >&2
  exit 1
fi
for tool in go openssl tmux; do
  command -v "$tool" >/dev/null || { echo "Please install $tool first." >&2; exit 1; }
done
port=${PORT:-8787}
[[ $port =~ ^[1-9][0-9]{0,4}$ ]] && (( port <= 65535 )) || { echo "Invalid PORT" >&2; exit 1; }

umask 077
unset TMUX TMUX_PANE
tmp=$(mktemp -d "$PWD/.quickstart.XXXXXXXX")
gateway=
agent=
cleanup() {
  for pid in "$agent" "$gateway"; do
    if [[ -n $pid ]]; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
    fi
  done
  rm -rf -- "$tmp"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

echo "Building Compute Workbench..."
go build -o "$tmp/workbench" ./cmd/workbench
secret=$(openssl rand -hex 32)
WORKBENCH_TOKEN="$secret" WORKBENCH_TAB_FILE="$tmp/tabs.json" \
  "$tmp/workbench" gateway -listen "127.0.0.1:$port" -web-dir web -devices '' >"$tmp/gateway.log" 2>&1 &
gateway=$!
# Wait for our own listener before sending a token to a local port.
for ((attempt=0; attempt<100; attempt++)); do
  grep -Fq "gateway listening on 127.0.0.1:$port" "$tmp/gateway.log" && break
  kill -0 "$gateway" 2>/dev/null || break
  sleep 0.05
done
if ! kill -0 "$gateway" 2>/dev/null || (( attempt == 100 )); then
  cat "$tmp/gateway.log" >&2
  echo "Could not start the gateway. Try another port with PORT=8788 ./scripts/quickstart.sh" >&2
  exit 1
fi
WORKBENCH_TOKEN="$secret" "$tmp/workbench" agent -id node-01 -label 'Local Linux' \
  -gateway "ws://127.0.0.1:$port/api/agent/ws" &
agent=$!
printf '\nOpen http://127.0.0.1:%s/\nToken: %s\n\n' "$port" "$secret"
echo 'Keep the token private. Press Ctrl+C to stop the gateway and agent. tmux sessions stay running.'
wait -n "$gateway" "$agent"
