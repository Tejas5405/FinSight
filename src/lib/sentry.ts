/** Optional frontend error reporting. No-ops unless VITE_SENTRY_DSN is set and a reporter is injected. */
export function initFrontendSentry(dsn: string | undefined): void {
  if (!dsn || !dsn.trim()) return;
  const reporter = (globalThis as { __FINSIGHT_SENTRY__?: { init: (opts: { dsn: string; sendDefaultPii: boolean }) => void } })
    .__FINSIGHT_SENTRY__;
  reporter?.init({ dsn: dsn.trim(), sendDefaultPii: false });
}
