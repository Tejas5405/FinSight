import * as React from 'react';
import { Button } from '../ui/button';

interface State {
  error: Error | null;
}

export class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="min-h-screen bg-fs-canvas text-fs-ink flex items-center justify-center px-6">
        <div role="alert" className="w-full max-w-lg border border-fs-critical/30 bg-fs-surface p-8 space-y-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-fs-critical">Application error</p>
          <h1 className="font-display text-2xl font-semibold tracking-tight">FinSight could not render this view</h1>
          <p className="text-sm text-fs-ink-muted leading-relaxed">
            Reload the page. If the problem continues, sign in again or return to the landing page.
          </p>
          <Button size="sm" onClick={() => window.location.assign('/')}>
            Reload FinSight
          </Button>
        </div>
      </div>
    );
  }
}
