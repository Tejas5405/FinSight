# Multi-stage production build for FinSight frontend (located at repository root)
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
# --legacy-peer-deps works around openapi-typescript@7.13.0 declaring peer typescript@^5.x while the repo uses TypeScript 7.x; package-lock.json includes recharts' react-is peer.
RUN npm ci --legacy-peer-deps --no-audit --no-fund

COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY public ./public

ARG VITE_USE_MOCK_API=false
ARG VITE_API_BASE_URL=
ENV VITE_USE_MOCK_API=${VITE_USE_MOCK_API} \
    VITE_API_BASE_URL=${VITE_API_BASE_URL}

RUN npm run build

FROM nginxinc/nginx-unprivileged:1.29-alpine AS runner

# Apply Alpine security updates (busybox/zlib/pcre2/tiff/nginx) so Trivy HIGH/CRITICAL stays clean.
USER root
RUN apk update && apk upgrade --no-cache
USER 101

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder --chown=101:101 /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
