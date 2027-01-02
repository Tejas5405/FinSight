# Contributing

## Setup

1. Start PostgreSQL and copy `backend/.env.example` to `backend/.env`.
2. Backend:

```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
alembic upgrade head
uvicorn main:app --reload --port 8000
```

3. Frontend:

```bash
npx -y npm@11 ci --legacy-peer-deps
VITE_USE_MOCK_API=false npm run dev
```

## Checks

```bash
# frontend
npm run lint
npm test
npm run build
npm run check:bundle
npm run check:openapi
npm run e2e

# backend
cd backend
ruff check .
mypy --config-file /dev/null --ignore-missing-imports app main.py
pytest --cov=app tests
python scripts/preflight.py
```

Playwright needs Chromium (`npx playwright install chromium`) and a live local API. The smoke test fails on console errors, unexpected failed requests, or blank pages.

## Pull requests

Keep changes small. Add or update tests for behavior changes. Do not commit secrets, `.env` files, or live-account credentials.
