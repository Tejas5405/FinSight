# FinSight — System Architecture

This document describes FinSight's actual implemented architecture across the React 19 workstation (`src/`), FastAPI backend (`backend/`), PostgreSQL schema, read-only AWS STS integration, deterministic scan pipeline, and guarded AI explanation boundary.

> **Validation Status:** Interactive previews run against a deterministic mock adapter (`src/api/mock.ts`). Live AWS execution has not yet been performed because AWS credentials, `AWS_ROLE_ARN`, `AWS_EXTERNAL_ID`, and a hosted PostgreSQL instance are not provisioned in this environment.

---

## A. High-Level Architecture

The frontend speaks strictly to the `FinSightApi` interface (`src/api/client.ts`), swapping cleanly between `mockFinSightApi` (standalone portfolio demo mode) and `httpFinSightApi` (live FastAPI backend using `HttpOnly` cookie sessions).

```mermaid
flowchart TB
  subgraph Client["Browser — React 19 + TypeScript (src/)"]
    UI["Precision Control Room Pages<br/>(Overview, Findings, Scans, Costs, Remediation, Settings)"]
    TQ["TanStack Query Cache"]
    API_ADAPTER["FinSightApi Adapter<br/>(mock.ts OR http.ts)"]
    UI --> TQ --> API_ADAPTER
  end

  subgraph Edge["Edge / Reverse Proxy"]
    NGINX["Nginx (non-root :8080)<br/>Serves SPA + proxies /api/*"]
  end

  subgraph Backend["FastAPI Service (backend/)"]
    MW["Middleware<br/>CORS · CSRF Origin · SlowAPI · Security Headers"]
    ROUTES["API Routers<br/>/auth /overview /aws /findings /scans /costs /remediation /rules /ai"]
    SCAN["ScanOrchestrator & Rules Engine"]
    PRICE["Deterministic Pricing Service & Calculators"]
    AI_SVC["AI Explanation & Assistant Service"]
    REM["Remediation Template Builder"]
    MW --> ROUTES
    ROUTES --> SCAN
    ROUTES --> PRICE
    ROUTES --> AI_SVC
    ROUTES --> REM
    SCAN --> PRICE
  end

  subgraph Data["Persistence"]
    PG[("PostgreSQL 16<br/>(10 SQLAlchemy Tables)")]
  end

  subgraph External["External Services (Read-Only / Optional)"]
    STS["AWS STS (AssumeRole + ExternalId)"]
    AWS_RO["AWS Read-Only APIs<br/>EC2 · RDS · CloudWatch · Cost Explorer · Pricing"]
    LLM["Configured LLM Provider<br/>(gemini or none)"]
  end

  API_ADAPTER -->|"JSON + HttpOnly Cookie"| NGINX --> MW
  ROUTES --> PG
  SCAN --> PG
  PRICE --> PG
  SCAN --> STS --> AWS_RO
  ROUTES --> STS
  AI_SVC -->|"Redacted Evidence Only"| LLM
```

---

## B. AWS Authentication Flow (Read-Only STS AssumeRole + ExternalId)

FinSight never accepts AWS access keys from browser requests and never stores static IAM credentials in PostgreSQL. Both connection verification (`POST /api/aws/verify`) and scans (`POST /api/scans`) assume a server-configured read-only IAM role with `ExternalId` protection against confused-deputy attacks.

```mermaid
sequenceDiagram
  autonumber
  actor Engineer as Authenticated User
  participant UI as React Workstation (Settings / Scans)
  participant API as FastAPI Backend
  participant CFG as Server Env (AWS_ROLE_ARN, AWS_EXTERNAL_ID)
  participant STS as AWS STS
  participant AWS as AWS Read-Only APIs

  Engineer->>UI: Click "Verify Connection" or "Run Scan"
  UI->>API: POST /api/aws/verify or /api/scans (HttpOnly Cookie)
  API->>API: Validate JWT cookie, CSRF Origin & SlowAPI limit
  API->>CFG: Load Role ARN, ExternalId & allowed regions
  alt Role ARN or ExternalId missing
    API-->>UI: status="unconfigured" (no AWS call executed)
  else Configured
    API->>STS: AssumeRole(RoleArn, ExternalId, RoleSessionName)
    STS-->>API: Short-lived temporary credentials (in memory only)
    API->>AWS: sts:GetCallerIdentity + read-only Describe/Get probes
    AWS-->>API: Identity & telemetry metadata (never persisted creds)
    API-->>UI: Masked account ID, region checks & verification status
  end
```

---

## C. Scan Lifecycle

Scans execute read-only discovery across configured regions, collect 14-day CloudWatch utilization series (preserving missing datapoints as `null`), evaluate enabled deterministic rules, apply regional AWS Price List unit rates, and persist both current findings and immutable `scan_finding_snapshots` for drift comparison.

```mermaid
flowchart LR
  S1["1. Start Scan<br/>POST /api/scans (202 Accepted)"] --> S2["2. Discovering<br/>Paginated EC2, EBS, EIP, RDS"]
  S2 --> S3["3. Collecting Metrics<br/>14d CloudWatch (null preserved)"]
  S3 --> S4["4. Evaluating Rules<br/>6 deterministic waste rules<br/>(user rule toggles respected)"]
  S4 --> S5["5. Calculating Savings<br/>AWS Price List API +<br/>pricing_records TTL cache"]
  S5 --> S6["6. Persist State<br/>findings · finding_evidence ·<br/>scan_finding_snapshots · scans"]
  S6 --> S7["7. Compare Drift<br/>GET /api/scans/compare<br/>(new / resolved / unchanged)"]

  S5 -.->|"Unpriceable or snapshot<br/>without CUR attribution"| NA["priceSource='unavailable'<br/>savings=$0.00 (no guessing)"]
```

---

## D. AI Boundary & Guardrails

The LLM is strictly an **explanation layer** over recorded structured evidence. Dollar figures are computed beforehand by deterministic Python pricing modules and cannot be overwritten by model output.

```mermaid
flowchart LR
  F["Stored Finding &<br/>Cost Explorer Summary<br/>(Authoritative Math)"] --> R["Secret & Identifier Redactor<br/>(strips keys, tokens, ARNs,<br/>account IDs)"]
  Q["User Question<br/>(POST /api/ai/assistant)"] --> LIM["Auth + SlowAPI Limit<br/>(15 req/min)"]
  LIM --> G{"Supported by<br/>recorded evidence?"}
  R --> G
  G -->|No| REF["Return explicit<br/>'Insufficient evidence'"]
  G -->|Yes| P{"AI_PROVIDER<br/>configured?"}
  P -->|none| DET["Deterministic<br/>evidence-only fallback"]
  P -->|gemini| LLM["Server-Side LLM Call<br/>(no tools, no AWS creds)"]
  LLM --> SAN["Output Sanitizer<br/>(checks numeric integrity &<br/>removes executable claims)"]
  DET --> OUT["Response:<br/>text + Evidence[] citations"]
  SAN --> OUT
  REF --> OUT
```

---

## Key Module Map

| Path | Responsibility |
| :--- | :--- |
| `src/api/client.ts` | Shared `FinSightApi` interface and `FinSightApiError` |
| `src/api/mock.ts` | Deterministic 25-finding, 3-account, multi-range portfolio demo adapter with `resetDemoData()` |
| `src/api/http.ts` | FastAPI client sending `credentials: 'include'`, mapping error envelopes & timeouts |
| `src/lib/savings.ts` | Deterministic TypeScript savings helpers, `aggregateDailyCosts` (null-preserving), and audit formatters |
| `src/lib/iamPolicy.ts` | Canonical least-privilege read-only IAM policy shared across UI and mock/HTTP adapters |
| `backend/main.py` | FastAPI app factory, CORS, CSRF origin check, security headers, exception handlers, `/health` & `/health/ready` |
| `backend/app/api/routes/` | Auth, Overview/AWS, Findings, Scans, Costs, Remediation, Rules, and AI route handlers |
| `backend/app/models/tables.py` | 10 SQLAlchemy 2.0 ORM tables mapped to PostgreSQL 16 via Alembic |
| `backend/app/aws/` | STS AssumeRole session factory, verifier, and paginated read-only collectors |
| `backend/app/rules/` | Deterministic evaluation logic for all 6 waste rule categories |
| `backend/app/pricing/` | AWS Price List API client, DB caching, and independent deterministic calculators |
| `backend/app/ai/` | Provider abstraction, redactor, numeric integrity sanitizer, and explanation service |
