import * as React from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

function SafeLink({
  href,
  children,
}: Readonly<{
  href?: string;
  children?: React.ReactNode;
}>) {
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
}

export function SafeMarkdown({
  content,
  components,
}: Readonly<{
  content: string;
  components?: Components;
}>) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: SafeLink,
        ...components,
      }}
    >
      {content}
    </ReactMarkdown>
  );
}
