#!/usr/bin/env bash
# Digital Executive Diary — one-click launcher.
# Starts the API server (port 8400) and the web app (port 5173) if they are not
# already running, waits until both respond, then opens the app in your browser.
# Usage: ded-launcher.sh [--no-open]
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
API_PORT=8400
WEB_PORT=5173
LOG_DIR="${XDG_RUNTIME_DIR:-/tmp}/ded-launcher"
mkdir -p "$LOG_DIR"
API_LOG="$LOG_DIR/api.log"
WEB_LOG="$LOG_DIR/web.log"
OPEN_BROWSER=1
[ "${1:-}" = "--no-open" ] && OPEN_BROWSER=0

port_open() { (exec 3<>/dev/tcp/127.0.0.1/"$1") >/dev/null 2>&1; }

is_api_up() { curl -fsS -m 2 "http://127.0.0.1:$API_PORT/api/health" >/dev/null 2>&1; }
is_web_up() { curl -fsS -m 2 -o /dev/null "http://127.0.0.1:$WEB_PORT/" 2>/dev/null || curl -fsS -m 2 -o /dev/null "http://localhost:$WEB_PORT/" 2>/dev/null; }

build_if_needed() {
  if [ ! -d "$ROOT/packages/shared/dist" ]; then
    echo "Building @ded/shared…" && (cd "$ROOT" && npm run build -w @ded/shared) >>"$LOG_DIR/build.log" 2>&1 || true
  fi
  if [ ! -f "$ROOT/apps/api/dist/index.js" ]; then
    echo "Building @ded/api…" && (cd "$ROOT" && npm run build -w @ded/api) >>"$LOG_DIR/build.log" 2>&1 || true
  fi
  local web_dist="$ROOT/apps/web/dist/index.html"
  if [ ! -f "$web_dist" ] || [ -n "$(find "$ROOT/apps/web/src" "$ROOT/apps/web/public" "$ROOT/apps/web/index.html" "$ROOT/apps/web/vite.config.ts" -newer "$web_dist" -print -quit 2>/dev/null)" ]; then
    echo "Building web app (PWA)…" && (cd "$ROOT" && npm run build -w @ded/web) >>"$LOG_DIR/build.log" 2>&1 || true
  fi
}

start_api() {
  if is_api_up; then echo "API already running on :$API_PORT"; return 0; fi
  echo "Starting API on :$API_PORT…"
  (cd "$ROOT/apps/api" && setsid nohup node dist/index.js </dev/null >>"$API_LOG" 2>&1 & echo $! > "$LOG_DIR/api.pid")
}

start_web() {
  if is_web_up; then echo "Web app already running on :$WEB_PORT"; return 0; fi
  echo "Starting web app (production preview for full PWA support) on :$WEB_PORT…"
  local vite="$ROOT/node_modules/.bin/vite"
  (cd "$ROOT/apps/web" && setsid nohup "$vite" preview --host 127.0.0.1 --port "$WEB_PORT" --strictPort </dev/null >>"$WEB_LOG" 2>&1 & echo $! > "$LOG_DIR/web.pid")
}

wait_for() {
  local name="$1" check="$2" tries=0
  until $check; do
    tries=$((tries + 1))
    if [ "$tries" -ge 40 ]; then echo "Timed out waiting for $name (see $LOG_DIR)" >&2; return 1; fi
    sleep 0.5
  done
  return 0
}

build_if_needed
start_api
start_web
wait_for "API" is_api_up || true
wait_for "web app" is_web_up || true

URL="http://localhost:$WEB_PORT/"
echo "Digital Executive Diary: $URL"
if [ "$OPEN_BROWSER" = "1" ] && { [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ]; }; then
  xdg-open "$URL" >/dev/null 2>&1 &
fi
