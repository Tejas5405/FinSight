# ZAP baseline accepted warnings

The DAST workflow fails only on High alerts. Medium/Low/Informational findings from the local preview scan are recorded here after the first CI run if they are expected for a Vite SPA (for example missing CSP on the Vite preview server, which production Vercel already sets).

Until CI publishes the first report, treat this file as the acceptance log and update it if a warning is intentional.
