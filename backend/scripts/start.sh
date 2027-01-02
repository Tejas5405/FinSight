#!/bin/sh
# Single-container entrypoint for Render Free and Hugging Face Spaces Docker.
# Retries Neon, runs migrations, starts uvicorn. Scan jobs run in this same process
# (FastAPI BackgroundTasks without Redis, or an in-process Redis consumer thread).
set -eu

attempts=12
delay=3
i=1
while [ "$i" -le "$attempts" ]; do
  if python -c "from app.core.database import engine, wait_for_database; wait_for_database(engine, attempts=1, delay_seconds=0)"; then
    break
  fi
  echo "waiting for database (attempt $i/$attempts)..."
  i=$((i + 1))
  sleep "$delay"
done

if [ "$i" -gt "$attempts" ]; then
  echo "database unreachable after ${attempts} attempts" >&2
  exit 1
fi

alembic upgrade head

# Render injects PORT. Hugging Face Spaces Docker proxies app_port 7860.
if [ -n "${HF_SPACE_ID:-}${SPACE_ID:-}" ]; then
  listen_port=7860
else
  listen_port="${PORT:-8000}"
fi
export PORT="$listen_port"

exec uvicorn main:app --host 0.0.0.0 --port "$listen_port" --proxy-headers --forwarded-allow-ips='*'
