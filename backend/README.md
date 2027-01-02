---
title: FinSight API
emoji: 🧾
colorFrom: green
colorTo: blue
sdk: docker
app_port: 7860
pinned: false
---

# FinSight API (Docker)

This directory is the **backend image** used by:

1. **Render Free** (primary) — Blueprint `render.yaml` at repo root, `rootDir: backend`
2. **Hugging Face Spaces Docker SDK** (fallback) — create a Space from this folder’s contents (see `docs/DEPLOY.md`)

The container listens on `$PORT` (Render) or **7860** on Spaces (`app_port`). Scans run **inside this same process** — never a second paid worker.

Set Space **secrets** (not committed): `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS`, AWS keys/role/ExternalId, optional `REDIS_URL` / `AI_API_KEY`.
