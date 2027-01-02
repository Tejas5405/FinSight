# Local load test

This k6 script hits `/health` and `/api/auth/login` on a **local** FinSight API only. It refuses to run when `BASE_URL` points at Render, Vercel, or Hugging Face Spaces.

## Prerequisites

- A local API on `http://127.0.0.1:8000` (uvicorn or docker compose)
- [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/)

## Run against local uvicorn

```bash
# from backend/, with APP_ENV=development and a reachable DATABASE_URL
uvicorn main:app --host 127.0.0.1 --port 8000

# from the repo root
k6 run loadtest/health-and-login.js
```

Optional overrides:

```bash
BASE_URL=http://127.0.0.1:8000 \
LOADTEST_EMAIL=loadtest@finsight.dev \
LOADTEST_PASSWORD='LoadTestPass!2026' \
k6 run loadtest/health-and-login.js
```

Login is rate-limited (`20/minute`) and the API also applies a default `120/minute` cap. The script uses 2 VUs with a 1s sleep so a short local run stays near those limits. A 429 is treated as an accepted response so the report reflects local latency rather than limiter noise. Do not point this at production.
