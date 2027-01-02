#!/usr/bin/env bash
# Production-shaped docker compose smoke against the same-origin Nginx proxy.
set -euo pipefail

BASE="${SMOKE_BASE_URL:-http://localhost:3000}"
ORIGIN="${SMOKE_ORIGIN:-http://localhost:3000}"
COOKIE_NAME="${SMOKE_COOKIE_NAME:-finsight_access_token}"
EMAIL="smoke-$(date +%s)@example.com"
PASSWORD='SmokeTestPass!23456'

tmpdir="$(mktemp -d)"
trap 'rm -rf "$tmpdir"' EXIT
hdr="$tmpdir/headers.txt"
body="$tmpdir/body.json"

extract_cookie() {
  # Prefer the FinSight session cookie even when Secure was set over HTTP.
  local line
  line="$(grep -i "^[Ss]et-[Cc]ookie: ${COOKIE_NAME}=" "$hdr" | tail -n1 || true)"
  if [[ -z "$line" ]]; then
    echo "missing Set-Cookie ${COOKIE_NAME}" >&2
    cat "$hdr" >&2 || true
    return 1
  fi
  printf '%s' "$line" | sed -E "s/^[Ss]et-[Cc]ookie:[[:space:]]*//; s/;.*//"
}

json_get() {
  local json_path="$1"
  local key_path="$2"
  python3 - "$json_path" "$key_path" <<'PY'
import json,sys
doc=json.load(open(sys.argv[1]))
path=sys.argv[2].split(".")
cur=doc
for p in path:
    cur=cur[p]
print(cur)
PY
}

echo "== health =="
curl -fsS "$BASE/health" | tee "$body"
echo
curl -fsS "$BASE/health/ready" | tee "$body"
echo

echo "== signup =="
code="$(curl -sS -D "$hdr" -o "$body" -w '%{http_code}' \
  -X POST "$BASE/api/auth/register" \
  -H "Content-Type: application/json" \
  -H "Origin: $ORIGIN" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"fullName\":\"Smoke Tester\"}")"
echo "HTTP $code"
cat "$body"; echo
[[ "$code" = "200" ]]
COOKIE="$(extract_cookie)"
echo "cookie captured: ${COOKIE_NAME}=***"

echo "== me =="
curl -fsS "$BASE/api/me" -H "Origin: $ORIGIN" -H "Cookie: $COOKIE" | tee "$body"
echo

echo "== login =="
: >"$hdr"
code="$(curl -sS -D "$hdr" -o "$body" -w '%{http_code}' \
  -X POST "$BASE/api/auth/login" \
  -H "Content-Type: application/json" \
  -H "Origin: $ORIGIN" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}")"
echo "HTTP $code"
cat "$body"; echo
[[ "$code" = "200" ]]
COOKIE="$(extract_cookie)"

echo "== API surface =="
for path in \
  /api/findings \
  /api/findings/summary \
  /api/overview \
  /api/scans \
  /api/costs \
  /api/costs/changes \
  /api/settings \
  /api/rules \
  /api/remediation
do
  echo "-- GET $path"
  code="$(curl -sS -o "$tmpdir/out.json" -w '%{http_code}' \
    "$BASE$path" -H "Origin: $ORIGIN" -H "Cookie: $COOKIE")"
  echo "HTTP $code"
  [[ "$code" = "200" ]] || { cat "$tmpdir/out.json"; exit 1; }
done

echo "== settings round-trip =="
curl -fsS -X PATCH "$BASE/api/settings" \
  -H "Content-Type: application/json" \
  -H "Origin: $ORIGIN" \
  -H "Cookie: $COOKIE" \
  -d '{"compactTables":true,"weeklySavingsDigest":false}' | tee "$body"
echo
curl -fsS "$BASE/api/settings" -H "Origin: $ORIGIN" -H "Cookie: $COOKIE" | tee "$body"
echo
[[ "$(json_get "$body" compactTables)" = "True" ]]
[[ "$(json_get "$body" weeklySavingsDigest)" = "False" ]]

echo "== SPA routes =="
for path in \
  / \
  /login \
  /signup \
  /forgot-password \
  /reset-password \
  /docs \
  /legal/privacy \
  /legal/terms \
  /app/overview \
  /app/findings \
  /app/scans \
  /app/costs \
  /app/remediation \
  /app/settings
do
  code="$(curl -sS -o /dev/null -w '%{http_code}' "$BASE$path")"
  echo "$path -> $code"
  [[ "$code" = "200" ]]
done

echo "OK: production-shaped smoke passed against $BASE"
