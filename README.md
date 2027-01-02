# FinSight

FinSight is a read-only AWS FinOps workstation. It finds idle or unused resources, shows the deterministic savings math behind each estimate, and produces human-reviewed CLI/Terraform plans. It never writes to AWS.

## Live URLs

- Frontend: https://finsight-frontend-ashy.vercel.app
- Backend health: https://finsight-backend-f2rq.onrender.com/health

The live site stays on `main` until the stacked launch PRs are merged.

## Stack

- Frontend: React 19, TypeScript, Vite, Tailwind CSS, TanStack Query
- Backend: FastAPI, SQLAlchemy, Alembic, PostgreSQL
- AWS: server-side STS AssumeRole with External ID (read-only)

## Local development

```bash
# Backend
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
alembic upgrade head
uvicorn main:app --reload --port 8000

# Frontend (repo root)
npx -y npm@11 ci --legacy-peer-deps
VITE_USE_MOCK_API=false npm run dev
```

Open http://localhost:3000. Demo mode is `VITE_USE_MOCK_API=true`.

Production env preflight (presence/format; add `--live` for read-only connectivity):

```bash
cd backend && python scripts/preflight.py
# or from repo root:
npm run preflight
```

## Tests

```bash
# Frontend
npm run lint
npm test
npm run build
npm run check:bundle
npm run e2e

# Backend
cd backend
ruff check .
mypy --config-file /dev/null --ignore-missing-imports app main.py
pytest --cov=app tests
```

`npm run e2e` expects the API on `:8000` and the Vite app on `:3000` with `VITE_USE_MOCK_API=false`. See [CONTRIBUTING.md](./CONTRIBUTING.md).

## Docs

- [Architecture](./docs/ARCHITECTURE.md)
- [API](./docs/API.md)
- [Database](./docs/DATABASE.md)
- [Deploy](./docs/DEPLOY.md)
- [AWS onboarding](./docs/AWS_ONBOARDING.md)
- [Operations](./docs/OPERATIONS.md)
- [Security checklist](./docs/security-checklist.md)
- [Launch notes](./LAUNCH.md)
- [Security reporting](./SECURITY.md)
