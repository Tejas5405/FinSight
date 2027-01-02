# FinSight: finish deployment (prompt for a VS Code AI agent)

You are helping me (Tejas) finish deploying my repo **Tejas5405/FinSight**. Work through the steps below **in order**. After each step, **stop, report what you did and what you saw, and wait for me to say "next"**. Never start the next step on your own.

## Hard rules (apply to every step)
- Never force-push, rebase pushed branches, amend pushed commits, or rewrite git history in any way.
- Never paste secrets, API keys, AWS access keys, database URLs, or JWT secrets into chat, code, commits, or logs. Secrets go only into the hosting dashboards' environment-variable settings, or into my local shell env vars.
- Never add a credit card anywhere. If any service asks for a card, stop and tell me.
- Never run `terraform apply` until I have seen the full `terraform plan` output and replied "approve".
- If anything fails or looks different from what's described here, stop and show me the exact error. Don't improvise fixes.
- Follow `DEPLOY.md` in the repo for exact settings. If it conflicts with this prompt, tell me which line.

## Step 1: Merge the PRs, in this exact order
1. Merge PR #1, then PR #2, then PR #4 on GitHub (`gh pr merge <n> --merge`, no squash-rewrite of someone else's history, no `--admin`).
2. Before each merge, confirm the PR's CI checks are green (`gh pr checks <n>`). If a later PR shows conflicts after the earlier merge, stop and tell me. Don't resolve them by force.
3. Pull `main` locally and run: `npm ci --legacy-peer-deps && npm run lint && npm test && npm run build`, then in `backend/`: `pip install -r requirements.txt && ruff check . && pytest`.
4. **Stop and report:** merge results and each check's pass/fail.

## Step 2: Deploy and wire the URLs together
1. Walk me through the no-card signups in `DEPLOY.md` order: Neon (Postgres), Upstash (Redis, optional), Render (backend), Vercel (frontend). I'll do the clicking and paste values into the dashboards myself. You tell me exactly which env var goes where.
2. Once the backend is live, replace `YOUR_API_HOST` in `vercel.json` with my Render backend host (e.g. `finsight-api.onrender.com`), on a new branch, and open a PR. Don't push to `main` directly.
3. Once the frontend is live, tell me to set the backend's `CORS_ORIGINS` to my Vercel URL (e.g. `https://finsight.vercel.app`) in the Render dashboard.
4. Run the smoke checklist from `DEPLOY.md` (health check, sign up, log in, open every page).
5. **Stop and report:** the frontend URL, backend URL, which DB provider is in use, and smoke-test results.

## Step 3: Create the read-only AWS IAM role with Terraform
1. `cd infra/aws/terraform`, then `terraform init` and `terraform plan -var="finsight_aws_account_id=12_DIGIT_FINSIGHT_ACCOUNT" -var="external_id=$(openssl rand -hex 16)" -out=tfplan`.
2. **Show me the full plan output and stop.** Point out anything that isn't read-only or that costs money. Wait for me to reply "approve".
3. Only after I approve: `terraform apply tfplan`.
4. **Stop and report:** the role ARN output, and remind me to put `AWS_ROLE_ARN` and `AWS_EXTERNAL_ID` into the Render env vars myself (don't print the ExternalId in chat if it's sensitive).

## Step 4: $1 budget alert and legal pages
1. Create a $1 monthly AWS Budgets alert to my email, using the template in `infra/aws/budgets/` (show me the exact command before running it).
2. Add clearly marked **placeholder** Privacy Policy and Terms of Service text to the legal pages (`src/pages/PlaceholderPages.tsx` or wherever `/legal/privacy` and `/legal/terms` render), labeled "Placeholder, to be replaced before public launch". Open a PR. Don't push to `main`.
3. Run `npm run lint && npm test && npm run build`.
4. **Stop and report:** the budget confirmation, PR link, and check results.
