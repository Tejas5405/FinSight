#!/bin/sh
set -eu

: "${BACKEND_UPSTREAM:=backend:8000}"

envsubst '${BACKEND_UPSTREAM}' < /etc/nginx/templates/default.conf.template \
  > /etc/nginx/conf.d/default.conf

exec nginx -g 'daemon off;'
