import * as React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, Download, FileCode2, X } from 'lucide-react';
import architectureMd from '../../../ARCHITECTURE.md?raw';
import databaseDesignMd from '../../../DATABASE_DESIGN.md?raw';
import apiDocsMd from '../../../API_DOCUMENTATION.md?raw';
import engineeringDecisionsMd from '../../../ENGINEERING_DECISIONS.md?raw';
import { cn } from '../../lib/utils';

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
    filename: 'DATABASE_DESIGN.md',
    title: 'Database Design',
    summary:
      'PostgreSQL schema, SQLAlchemy models, foreign keys, indexes, and Alembic migration notes.',
    content: databaseDesignMd,
  },
  {
    slug: 'api',
    filename: 'API_DOCUMENTATION.md',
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

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted iframe contexts.
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1.5 border border-[#F4F2E8]/30 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-[#F4F2E8]/85 hover:bg-[#F4F2E8]/15 transition-colors cursor-pointer"
    >
      {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      <span>{copied ? 'Copied' : label}</span>
    </button>
  );
}

export function MarkdownDocViewer({
  doc,
  onClose,
}: {
  doc: DocEntry;
  onClose: () => void;
}) {
  const panelRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [doc.slug]);

  const handleDownload = () => {
    const blob = new Blob([doc.content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = doc.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      ref={panelRef}
      role="region"
      aria-label={`${doc.filename} documentation reader`}
      className="fs-page-appear mt-4 border border-fs-border bg-fs-surface"
    >
      {/* Reader Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-fs-border bg-[#0755B5] dark:bg-[#061D3B] px-4 py-3 text-[#F4F2E8]">
        <div className="flex items-center gap-2.5 min-w-0">
          <FileCode2 className="h-4 w-4 shrink-0 text-[#F4F2E8]/85" />
          <span className="font-mono text-[12px] font-semibold truncate">{doc.filename}</span>
          <span className="hidden sm:inline font-mono text-[10px] uppercase tracking-[0.12em] text-[#F4F2E8]/70">
            · {doc.title}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <CopyButton text={doc.content} label="Copy MD" />
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 border border-[#F4F2E8]/30 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-[#F4F2E8]/85 hover:bg-[#F4F2E8]/15 transition-colors cursor-pointer"
          >
            <Download className="h-3 w-3" />
            <span className="hidden sm:inline">Download</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${doc.filename}`}
            className="inline-flex items-center gap-1 border border-[#F4F2E8]/30 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-[#F4F2E8] hover:bg-[#F4F2E8] hover:text-[#0755B5] transition-colors cursor-pointer"
          >
            <X className="h-3 w-3" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {/* Rendered Safe Markdown Content */}
      <div className="max-h-[680px] overflow-y-auto px-5 py-6 sm:px-8 sm:py-7 text-fs-ink">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            h1: ({ children }) => (
              <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-fs-cobalt dark:text-fs-ink pb-3 border-b border-dashed border-fs-border mb-4">
                {children}
              </h1>
            ),
            h2: ({ children }) => (
              <h2 className="font-display text-lg font-semibold tracking-[-0.015em] text-fs-cobalt dark:text-fs-ink mt-7 mb-2.5 pb-1.5 border-b border-dashed border-fs-border/80">
                {children}
              </h2>
            ),
            h3: ({ children }) => (
              <h3 className="font-display text-sm font-semibold text-fs-ink mt-5 mb-2">
                {children}
              </h3>
            ),
            p: ({ children }) => (
              <p className="text-[13.5px] leading-relaxed text-fs-ink-secondary mb-3">
                {children}
              </p>
            ),
            ul: ({ children }) => (
              <ul className="list-disc pl-5 space-y-1.5 text-[13px] leading-relaxed text-fs-ink-secondary mb-3">
                {children}
              </ul>
            ),
            ol: ({ children }) => (
              <ol className="list-decimal pl-5 space-y-1.5 text-[13px] leading-relaxed text-fs-ink-secondary mb-3">
                {children}
              </ol>
            ),
            li: ({ children }) => <li>{children}</li>,
            strong: ({ children }) => (
              <strong className="font-semibold text-fs-ink">{children}</strong>
            ),
            blockquote: ({ children }) => (
              <blockquote className="my-4 border-l-2 border-fs-cobalt bg-fs-cobalt-soft/60 dark:bg-fs-surface-subtle/70 px-4 py-2.5 text-[12.5px] text-fs-ink-secondary">
                {children}
              </blockquote>
            ),
            hr: () => <hr className="my-6 border-t border-dashed border-fs-border" />,
            table: ({ children }) => (
              <div className="my-4 overflow-x-auto border border-fs-border">
                <table className="w-full border-collapse text-left text-[12px]">
                  {children}
                </table>
              </div>
            ),
            thead: ({ children }) => (
              <thead className="bg-fs-surface-subtle border-b border-fs-border font-mono text-[10.5px] uppercase tracking-[0.06em] text-fs-cobalt dark:text-fs-ink">
                {children}
              </thead>
            ),
            tbody: ({ children }) => (
              <tbody className="divide-y divide-fs-border-subtle">{children}</tbody>
            ),
            tr: ({ children }) => (
              <tr className="hover:bg-fs-cobalt-soft/35 transition-colors">{children}</tr>
            ),
            th: ({ children }) => <th className="px-3 py-2 font-semibold whitespace-nowrap">{children}</th>,
            td: ({ children }) => (
              <td className="px-3 py-2 text-fs-ink-secondary align-top">{children}</td>
            ),
            a: ({ href, children }) => {
              const safeHref =
                href && (href.startsWith('http://') || href.startsWith('https://') || href.startsWith('#'))
                  ? href
                  : undefined;
              return (
                <a
                  href={safeHref}
                  target={safeHref?.startsWith('http') ? '_blank' : undefined}
                  rel={safeHref?.startsWith('http') ? 'noopener noreferrer' : undefined}
                  className="text-fs-cobalt dark:text-fs-teal underline underline-offset-2 hover:opacity-80"
                >
                  {children}
                </a>
              );
            },
            code: ({ className, children }) => {
              const match = /language-(\w+)/.exec(className || '');
              const lang = match?.[1];
              const raw = String(children).replace(/\n$/, '');
              const isBlock = Boolean(match) || raw.includes('\n');

              if (!isBlock) {
                return (
                  <code className="border border-fs-border-subtle bg-fs-surface-subtle px-1 py-0.5 font-mono text-[11.5px] text-fs-ink">
                    {children}
                  </code>
                );
              }

              const isMermaid = lang === 'mermaid';
              return (
                <div className="my-4 border border-[#0755B5]/35 dark:border-[#8FBAED]/30 bg-[#061529] text-[#F4F2E8]">
                  <div className="flex items-center justify-between border-b border-[#F4F2E8]/20 px-3 py-1.5">
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#F4F2E8]/70">
                      {isMermaid ? 'Mermaid Diagram Source' : lang ? `${lang} snippet` : 'Code'}
                    </span>
                    <CopyButton text={raw} />
                  </div>
                  <pre className={cn('overflow-x-auto p-3.5 font-mono text-[11.5px] leading-relaxed')}>
                    <code>{raw}</code>
                  </pre>
                </div>
              );
            },
          }}
        >
          {doc.content}
        </ReactMarkdown>
      </div>
    </div>
  );
}
