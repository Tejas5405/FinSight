# Multi-stage production build for FinSight frontend (located at repository root)
FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS builder

WORKDIR /app

COPY package.json package-lock.json ./
# --legacy-peer-deps works around openapi-typescript@7.13.0 declaring peer typescript@^5.x while the repo uses TypeScript 7.x; package-lock.json includes recharts' react-is peer.
RUN npm ci --legacy-peer-deps --no-audit --no-fund

COPY index.html tsconfig.json vite.config.ts ./
COPY ARCHITECTURE.md DATABASE_DESIGN.md API_DOCUMENTATION.md ENGINEERING_DECISIONS.md ./
COPY src ./src
COPY public ./public

ARG VITE_USE_MOCK_API=false
ARG VITE_API_BASE_URL=
ENV VITE_USE_MOCK_API=${VITE_USE_MOCK_API} \
    VITE_API_BASE_URL=${VITE_API_BASE_URL}

RUN npm run build

FROM nginxinc/nginx-unprivileged:1.29-alpine@sha256:0c79d56aee561a1d81c63f00eee5fb5fe29279560cdc55e91425133104c7fbe6 AS runner

# Apply Alpine security updates (busybox/zlib/pcre2/tiff/nginx) so Trivy HIGH/CRITICAL stays clean.
USER root
RUN apk update && apk upgrade --no-cache \
 && apk add --no-cache gettext

ENV BACKEND_UPSTREAM=backend:8000

COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod 755 /docker-entrypoint.sh \
 && chown -R 101:101 /etc/nginx/templates /etc/nginx/conf.d

COPY --from=builder --chown=101:101 /app/dist /usr/share/nginx/html

USER 101

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1

ENTRYPOINT ["/docker-entrypoint.sh"]
