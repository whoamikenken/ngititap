#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export PATH="$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

BACKEND_LOG="/tmp/ngititap-backend.log"
FRONTEND_LOG="/tmp/ngititap-frontend.log"
TUNNEL_LOG="/tmp/ngititap-tunnel.log"

BACKEND_PID_FILE="/tmp/ngititap-backend.pid"
FRONTEND_PID_FILE="/tmp/ngititap-frontend.pid"
TUNNEL_PID_FILE="/tmp/ngititap-tunnel.pid"

TUNNEL_TOKEN_FILE="${NGITITAP_TUNNEL_TOKEN_FILE:-$HOME/.cloudflared/ngititap-dev.token}"
BACKEND_PORT="${NGITITAP_BACKEND_PORT:-8000}"
FRONTEND_PORT="${NGITITAP_FRONTEND_PORT:-5173}"

is_pid_running() {
  local pid_file="$1"
  [[ -f "$pid_file" ]] && kill -0 "$(cat "$pid_file")" 2>/dev/null
}

is_port_listening() {
  local port="$1"
  ss -tln 2>/dev/null | grep -qE ":${port}[[:space:]]"
}

stop_pid_file() {
  local name="$1"
  local pid_file="$2"
  if is_pid_running "$pid_file"; then
    local pid
    pid="$(cat "$pid_file")"
    kill "$pid" 2>/dev/null || true
    for _ in {1..15}; do
      if ! kill -0 "$pid" 2>/dev/null; then
        break
      fi
      sleep 0.2
    done
    kill -9 "$pid" 2>/dev/null || true
    echo "Stopped $name (PID $pid)"
  else
    echo "$name is not running"
  fi
  rm -f "$pid_file"
}

start_stack() {
  echo "==> Ensuring Docker services (postgres, redis, minio, mailpit) are running..."
  local compose_redis_port="${REDIS_PORT:-}"
  if [[ -z "$compose_redis_port" && -f "$ROOT_DIR/backend/.env" ]]; then
    compose_redis_port="$(grep -E '^REDIS_PORT=' "$ROOT_DIR/backend/.env" | tail -n1 | cut -d= -f2- | tr -d '[:space:]')"
  fi
  (cd "$ROOT_DIR" && REDIS_PORT="${compose_redis_port:-6379}" docker compose up -d)

  echo "==> Starting Laravel API on http://127.0.0.1:${BACKEND_PORT}..."
  if is_port_listening "$BACKEND_PORT"; then
    echo "    Laravel API already listening on port ${BACKEND_PORT}."
  else
    (
      cd "$ROOT_DIR/backend"
      setsid php artisan serve --host=127.0.0.1 --port="$BACKEND_PORT" \
        </dev/null >>"$BACKEND_LOG" 2>&1 &
      echo $! >"$BACKEND_PID_FILE"
    )
    echo "    Started Laravel API (PID $(cat "$BACKEND_PID_FILE"), log: $BACKEND_LOG)"
  fi

  echo "==> Starting Vite PWA dev server on http://127.0.0.1:${FRONTEND_PORT} (VITE_TUNNEL_HTTPS=true)..."
  if is_port_listening "$FRONTEND_PORT"; then
    echo "    Vite dev server already listening on port ${FRONTEND_PORT}."
  else
    (
      cd "$ROOT_DIR/frontend"
      setsid env VITE_TUNNEL_HTTPS=true npm run dev -- --host 127.0.0.1 --port "$FRONTEND_PORT" \
        </dev/null >>"$FRONTEND_LOG" 2>&1 &
      echo $! >"$FRONTEND_PID_FILE"
    )
    echo "    Started Vite dev server (PID $(cat "$FRONTEND_PID_FILE"), log: $FRONTEND_LOG)"
  fi

  echo "==> Starting Cloudflare Tunnel (ngititap-dev)..."
  if is_pid_running "$TUNNEL_PID_FILE" || pgrep -f "cloudflared.*ngititap-dev" >/dev/null 2>&1; then
    echo "    Cloudflare Tunnel already running."
  elif [[ -f "$TUNNEL_TOKEN_FILE" ]]; then
    setsid cloudflared tunnel --no-autoupdate --protocol http2 run --token-file "$TUNNEL_TOKEN_FILE" \
      </dev/null >>"$TUNNEL_LOG" 2>&1 &
    echo $! >"$TUNNEL_PID_FILE"
    echo "    Started Cloudflare Tunnel (PID $(cat "$TUNNEL_PID_FILE"), log: $TUNNEL_LOG)"
  else
    echo "    WARNING: Token file not found at $TUNNEL_TOKEN_FILE — skipping cloudflared."
    echo "    See docs/CLOUDFLARE_DEV_TUNNEL.md for setup instructions."
  fi

  echo "==> Waiting for services to become ready..."
  for _ in {1..20}; do
    if is_port_listening "$BACKEND_PORT" && is_port_listening "$FRONTEND_PORT"; then
      break
    fi
    sleep 0.5
  done

  show_status
}

stop_stack() {
  stop_pid_file "Cloudflare Tunnel" "$TUNNEL_PID_FILE"
  stop_pid_file "Vite Dev Server" "$FRONTEND_PID_FILE"
  stop_pid_file "Laravel API" "$BACKEND_PID_FILE"
  # Also clean up child vite/php server processes if spawned under npm/artisan
  pkill -f "vite.*--port ${FRONTEND_PORT}" 2>/dev/null || true
  pkill -f "php -S 127.0.0.1:${BACKEND_PORT}" 2>/dev/null || true
}

show_status() {
  echo ""
  echo "=== NgitiTap Dev Environment Status ==="
  if is_port_listening "$BACKEND_PORT"; then
    echo "  Laravel API : UP   (http://127.0.0.1:${BACKEND_PORT})"
  else
    echo "  Laravel API : DOWN (check $BACKEND_LOG)"
  fi

  if is_port_listening "$FRONTEND_PORT"; then
    echo "  Vite PWA    : UP   (http://127.0.0.1:${FRONTEND_PORT})"
  else
    echo "  Vite PWA    : DOWN (check $FRONTEND_LOG)"
  fi

  if is_pid_running "$TUNNEL_PID_FILE" || pgrep -f "cloudflared.*ngititap-dev" >/dev/null 2>&1; then
    echo "  CF Tunnel   : UP   (https://smilecare.ngititap.live)"
  else
    echo "  CF Tunnel   : DOWN (check $TUNNEL_LOG)"
  fi
  echo ""
  echo "Logs:"
  echo "  tail -f $BACKEND_LOG $FRONTEND_LOG $TUNNEL_LOG"
}

CMD="${1:-start}"
case "$CMD" in
  start)
    start_stack
    ;;
  stop)
    stop_stack
    ;;
  restart)
    stop_stack
    sleep 1
    start_stack
    ;;
  status)
    show_status
    ;;
  *)
    echo "Usage: $0 {start|stop|restart|status}" >&2
    exit 1
    ;;
esac
