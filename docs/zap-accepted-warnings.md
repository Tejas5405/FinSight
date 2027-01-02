# ZAP baseline accepted warnings

The DAST workflow fails only on High alerts. The first CI baseline against the local Vite preview (`http://127.0.0.1:4173`) reported **0 High** findings and these Medium/Low/Informational warnings. They are expected for `vite preview`, which does not apply the production Vercel headers from `vercel.json`.

| Risk | Alert | Why accepted |
| --- | --- | --- |
| Medium | Missing Anti-clickjacking Header | Preview server; production sets `X-Frame-Options: DENY` and CSP `frame-ancestors 'none'` |
| Medium | Content Security Policy (CSP) Header Not Set | Preview server; production CSP is in `vercel.json` |
| Medium | Permissions Policy Header Not Set | Preview server; production sets `Permissions-Policy` |
| Medium | Cross-Origin-Embedder-Policy Header Missing or Invalid | Preview server; COEP is not required for this SPA |
| Low | X-Content-Type-Options Header Missing | Preview server; production sets `nosniff` |
| Low | Cross-Origin-Embedder-Policy Header Missing or Invalid | Same preview-server gap as above |
| Informational | Information Disclosure - Suspicious Comments | Bundled router chunk; no secrets |
| Informational | Storable but Non-Cacheable Content | Preview cache headers |
| Informational | Modern Web Application | SPA crawl note |
| Informational | Sub Resource Integrity Attribute Missing | First-party Vite assets |

The workflow gives the ZAP image user (uid 1000) ownership of `zap-out` so `zap-report.json` can be written without world-writable permissions.
