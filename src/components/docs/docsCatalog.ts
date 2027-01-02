import architectureMd from '../../../docs/ARCHITECTURE.md?raw';
import databaseDesignMd from '../../../docs/DATABASE.md?raw';
import apiDocsMd from '../../../docs/API.md?raw';
import engineeringDecisionsMd from '../../../docs/ENGINEERING_DECISIONS.md?raw';

export type DocSlug = 'architecture' | 'database' | 'api' | 'decisions';

export interface DocEntry {
  slug: DocSlug;
  filename: string;
  title: string;
  summary: string;
  content: string;
}

export const TECHNICAL_DOCS: DocEntry[] = [
  {
    slug: 'architecture',
    filename: 'ARCHITECTURE.md',
    title: 'System Architecture',
    summary:
      'System topology, STS AssumeRole auth flow, scan lifecycle, and AI guardrails with Mermaid diagrams.',
    content: architectureMd,
  },
  {
    slug: 'database',
    filename: 'DATABASE.md',
    title: 'Database Design',
    summary:
      'PostgreSQL schema, SQLAlchemy models, foreign keys, indexes, and Alembic migration notes.',
    content: databaseDesignMd,
  },
  {
    slug: 'api',
    filename: 'API.md',
    title: 'API Documentation',
    summary:
      'Full FastAPI endpoint catalog, cookie auth, rate limits, request/response schemas, and error codes.',
    content: apiDocsMd,
  },
  {
    slug: 'decisions',
    filename: 'ENGINEERING_DECISIONS.md',
    title: 'Engineering Decisions',
    summary:
      'Architectural decision records covering deterministic math, read-only IAM, null telemetry, and deferred MFA.',
    content: engineeringDecisionsMd,
  },
];

export function isValidDocSlug(value: string | null): value is DocSlug {
  return (
    value === 'architecture' ||
    value === 'database' ||
    value === 'api' ||
    value === 'decisions'
  );
}
