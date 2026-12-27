# FinSight — AWS Connection Verification Guide (Step-by-Step Sandbox Setup)

This guide walks step by step through connecting FinSight to a **dedicated non-production AWS sandbox account** using **short-lived STS temporary credentials** (`sts:AssumeRole` + `ExternalId`).

> **Non-negotiable rules:** Never create long-lived IAM user access keys for FinSight, never grant write permissions, and never place AWS settings in frontend (`VITE_*`) variables.

---

## 1. What `POST /api/aws/verify` Checks

- **Auth:** Requires a valid signed-in FinSight user (`HttpOnly` cookie or `Authorization: Bearer <jwt>`). Unauthenticated calls return `401`.
- **Rate Limit:** `10/minute` per client IP.
- **Request Validation:** Optional JSON body (`regions` capped at **32** valid AWS region strings, `probeServices`, `includeCostExplorer`).
- **Execution Order:**
  1. Validates `AWS_ROLE_ARN` format and extracts the expected 12-digit account ID.
  2. Validates `AWS_EXTERNAL_ID` (fails closed in `APP_ENV=production` if missing or `< 8` characters; warns in dev/test).
  3. Validates requested region identifier format (`AWS_INVALID_REGION`).
  4. Calls `sts:AssumeRole` (`DurationSeconds=900`) and verifies the assumed role ARN account matches `AWS_ROLE_ARN`.
  5. Verifies **frozen** temporary STS credentials (`access_key`, `secret_key`, `token`) exist and are unexpired.
  6. Calls `sts:GetCallerIdentity` on the assumed session, fails closed if `Account` is empty or mismatches `AWS_ROLE_ARN` (`AWS_ACCOUNT_MISMATCH`).
  7. Calls `ec2:DescribeRegions(AllRegions=False)` and separates `availableRegions` from `unavailableRegions` (warns if empty).
  8. Optionally (`probeServices: true`) runs read-only probes (`ec2:DescribeInstances`, `ec2:DescribeVolumes`, `rds:DescribeDBInstances`, `pricing:GetProducts`, and `ce:GetCostAndUsage` only when `includeCostExplorer: true`).
- **Safe Output Only:** Never returns `AccessKeyId`, `SecretAccessKey`, `SessionToken`, `AWS_EXTERNAL_ID`, or full 12-digit account IDs (masked as `****9012`).

---

## 2. Step-by-Step Sandbox Setup (Beginner-Friendly)

### Step 1 — Generate a Random External ID (on your laptop)

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(32))"
```

Save this value temporarily in your password manager or cloud secret manager. You will paste it into both AWS IAM (Step 3) and your backend secret store (Step 4). **Do not commit it to Git.**

### Step 2 — Create the Read-Only IAM Policy (in the Sandbox AWS Account)

1. Open **AWS Console → IAM → Policies → Create policy → JSON**.
2. Paste this exact least-privilege policy (derived directly from FinSight's actual SDK calls):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "FinSightReadOnlyDiscoveryAndTelemetry",
      "Effect": "Allow",
      "Action": [
        "sts:GetCallerIdentity",
        "ce:GetCostAndUsage",
        "cloudwatch:GetMetricStatistics",
        "ec2:DescribeInstances",
        "ec2:DescribeVolumes",
        "ec2:DescribeSnapshots",
        "ec2:DescribeImages",
        "ec2:DescribeAddresses",
        "ec2:DescribeRegions",
        "rds:DescribeDBInstances",
        "pricing:GetProducts"
      ],
      "Resource": "*"
    }
  ]
}
```

3. Name it `FinSightReadOnlyTelemetry` and click **Create policy**.

### Step 3 — Create the Read-Only IAM Role + Trust Policy

1. Open **AWS Console → IAM → Roles → Create role → Custom trust policy**.
2. Identify the **AWS runtime principal ARN** that runs your FinSight backend (for example, your ECS task role ARN, EC2 instance role ARN, EKS IRSA role ARN, or temporary local SSO role ARN).
3. Paste this exact trust policy (replacing both `<...>` placeholders):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AllowFinSightAssumeReadOnly",
      "Effect": "Allow",
      "Principal": {
        "AWS": "<FINSIGHT_RUNTIME_PRINCIPAL_ARN>"
      },
      "Action": "sts:AssumeRole",
      "Condition": {
        "StringEquals": {
          "sts:ExternalId": "<YOUR_GENERATED_EXTERNAL_ID>"
        }
      }
    }
  ]
}
```

4. Attach **only** `FinSightReadOnlyTelemetry` (from Step 2).
5. Name the role `FinSightReadOnlyRole`, keep **Maximum session duration** at `1 hour` (or at least `900` seconds), and click **Create role**.
6. Copy the resulting Role ARN: `arn:aws:iam::<SANDBOX_ACCOUNT_ID>:role/FinSightReadOnlyRole`.

### Step 4 — Grant `sts:AssumeRole` on the FinSight Backend Runtime Role

On the **backend runtime host's own IAM role** (never inside `FinSightReadOnlyRole`), attach:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AllowAssumeFinSightSandboxRole",
      "Effect": "Allow",
      "Action": "sts:AssumeRole",
      "Resource": "arn:aws:iam::<SANDBOX_ACCOUNT_ID>:role/FinSightReadOnlyRole"
    }
  ]
}
```

### Step 5 — Configure Backend Environment Variables Securely

Store these in **AWS Secrets Manager / SSM Parameter Store / your hosting platform's Secrets panel** (or a local untracked `.env` file with `chmod 600 .env` for local testing only):

```env
APP_ENV=staging
AWS_REGION=us-east-1
AWS_SCAN_REGIONS=us-east-1
AWS_ROLE_ARN=arn:aws:iam::<SANDBOX_ACCOUNT_ID>:role/FinSightReadOnlyRole
AWS_EXTERNAL_ID=<YOUR_GENERATED_EXTERNAL_ID>
DATABASE_URL=postgresql+psycopg://<db_user>:<db_pass>@<db_host>:5432/finsight?sslmode=require
JWT_SECRET=<RANDOM_32_PLUS_CHAR_SECRET>
COOKIE_SECURE=true
CORS_ORIGINS=https://<your-finsight-host>
AI_PROVIDER=none
```

- Start with `AI_PROVIDER=none` for the first AWS connection test so you isolate AWS behavior before enabling Gemini.
- For production (`APP_ENV=production`), `AWS_EXTERNAL_ID` (>= 8 chars, 32+ recommended), strong `JWT_SECRET`, PostgreSQL URL, exact `CORS_ORIGINS`, and `COOKIE_SECURE=true` are strictly enforced at startup.

### Step 6 — Verify the Backend & Live AWS Account Identity

1. Confirm non-secret readiness:
   ```bash
   curl -fsS https://<your-finsight-host>/health/ready
   ```
   Expected: `"database": "connected"` and `"awsRoleConfigured": true`.
2. Sign in (saves the `HttpOnly` cookie into `cookies.txt`, then delete `cookies.txt` afterward):
   ```bash
   curl -fsS -c cookies.txt -X POST https://<your-finsight-host>/api/auth/login \
     -H "Content-Type: application/json" \
     -d '{"email":"<your-email>","password":"<your-password>"}'
   ```
3. Run connection verification **without** Cost Explorer charge first:
   ```bash
   curl -fsS -b cookies.txt -X POST https://<your-finsight-host>/api/aws/verify \
     -H "Content-Type: application/json" \
     -d '{"regions":["us-east-1"],"probeServices":true,"includeCostExplorer":false}'
   ```
   Check that:
   - `status` is `"verified"`
   - `accountIdMasked` matches the **last 4 digits** of your sandbox account ID
   - `accountIdentityMatched` is `true`
   - `temporaryCredentialsAvailable` is `true`
   - Every check except `ce_get_cost_and_usage` reports `"passed"`
4. Run **one** verification with `includeCostExplorer: true` (`$0.01` AWS API charge) to confirm billing access.
5. Delete the temporary cookie jar: `rm -f cookies.txt`.

### Step 7 — Confirm Read-Only Activity in CloudTrail

Open **AWS Console → CloudTrail → Event history**, filter by `Username = finsight-readonly-scan`, and confirm only read-only events appear (`AssumeRole`, `GetCallerIdentity`, `Describe*`, `GetMetricStatistics`, `GetProducts`, `GetCostAndUsage`).

---

## 3. How to Revoke / Remove Access After Testing

1. **Immediate revocation:** Delete or edit the trust policy on `FinSightReadOnlyRole` in IAM (remove your runtime principal or rotate `sts:ExternalId`).
2. **Full cleanup:**
   - Detach `FinSightReadOnlyTelemetry` from `FinSightReadOnlyRole` and delete the role.
   - Delete the `FinSightReadOnlyTelemetry` policy if no longer needed.
   - Remove the `AllowAssumeFinSightSandboxRole` inline/managed policy from your backend runtime host role.
   - Remove `AWS_ROLE_ARN` and `AWS_EXTERNAL_ID` from your host secrets manager / `.env` and restart the backend.
   - Manually delete any temporary non-production sandbox test resources you created for scanning.

*Status note:* Live verification against a real AWS account has **not** been executed from this workspace because no AWS credentials or IAM role are configured here.
