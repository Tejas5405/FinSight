---
title: FinSight API
emoji: 🧾
colorFrom: green
colorTo: blue
sdk: docker
app_port: 7860
pinned: false
---

# FinSight API — Hugging Face Spaces pack

**Tejas deploys this; the agent does not.**

Hugging Face Docker Spaces expect a `Dockerfile` + this README at the **Space repository root**. This monorepo keeps the canonical image at `backend/Dockerfile`.

## How to publish (manual, no CI)

```bash
# From the FinSight repo root — creates a flat directory you can push to a Space.
rm -rf /tmp/finsight-space && mkdir -p /tmp/finsight-space
cp -a backend/. /tmp/finsight-space/
cp deploy/huggingface/README.md /tmp/finsight-space/README.md
# Then: create a Docker Space on huggingface.co and git push /tmp/finsight-space to it.
```

Set Space secrets to match `docs/DEPLOY.md` (Neon `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS` = Vercel origin, AWS vars, optional Upstash `REDIS_URL`).

Point `vercel.json` rewrites at `https://<user>-<space>.hf.space`.

> **Card policy check:** Confirm at create-time that your Hugging Face account can create a Docker Space **without** a paid plan/card. If the UI requires PRO, do **not** add a card — stay on Render Free or stop.
