#!/bin/sh
# Render free-tier entrypoint: wait for Neon, migrate, then serve.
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
exec uvicorn main:app --host 0.0.0.0 --port "${PORT:-8000}" --proxy-headers --forwarded-allow-ips='*'
