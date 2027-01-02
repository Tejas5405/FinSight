import { Link } from 'react-router-dom';
import { FinSightMark } from '../components/shared/FinSightMark';
import { Button } from '../components/ui/button';

export function NotFoundPage() {
  return (
    <div className="min-h-screen bg-fs-canvas text-fs-ink flex items-center justify-center px-6">
      <div className="w-full max-w-lg border border-fs-border bg-fs-surface p-8 space-y-4">
        <div className="flex items-center gap-2.5">
          <FinSightMark className="h-6 w-6" />
          <span className="font-display text-[16px] font-bold tracking-[-0.03em] text-fs-cobalt dark:text-fs-ink">
            FinSight
          </span>
        </div>
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-fs-ink-muted">Error 404</p>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Page not found</h1>
        <p className="text-sm text-fs-ink-muted leading-relaxed">
          That URL is not a FinSight route. Return to the landing page or open the workstation if you are signed in.
        </p>
        <div className="flex flex-wrap gap-2 pt-2">
          <Button asChild size="sm">
            <Link to="/">Back to landing</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/app/overview">Open workstation</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
