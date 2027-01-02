# FinSight — Read-Only AWS Onboarding Guide

FinSight connects to AWS using **short-lived STS role assumption (`sts:AssumeRole`) with an External ID**. It never requests IAM user access keys, never accepts AWS credentials from browser requests, and never requires write permissions.

---

## 1. Prerequisites

- An AWS account owned by your organization where FinSight will run read-only scans.
- IAM permissions in that account to create a read-only IAM policy and IAM role.
- The AWS account ID (or IAM role ARN) of the FinSight backend runtime host (ECS task role, EC2 instance profile, EKS IRSA role, or dedicated caller identity).
- A unique, cryptographically random `AWS_EXTERNAL_ID` (minimum 8 characters in production; 32+ random characters recommended).

Generate a strong External ID:

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(32))"
```

---

## 2. Step 1 — Create the Read-Only IAM Policy

Create a customer-managed IAM policy named `FinSightReadOnlyTelemetry`:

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

> **Note:** No write, delete, stop, terminate, release, modify, or tag-edit permissions are included. `pricing:GetProducts` is served globally from `us-east-1` (FinSight handles this automatically inside `AwsPricingCatalogClient`).

---

## 3. Step 2 — Create the Cross-Account / Runtime IAM Role

Create an IAM role named `FinSightReadOnlyRole` with the following trust policy (replace `<FINSIGHT_RUNTIME_PRINCIPAL_ARN>` and `<YOUR_GENERATED_EXTERNAL_ID>`):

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

Attach the `FinSightReadOnlyTelemetry` policy created in Step 1. Set the maximum session duration to at least `900` seconds (15 minutes; FinSight requests `DurationSeconds=900`).

---

## 4. Step 3 — Configure FinSight Backend Environment Variables

Provide these variables server-side only (never in `VITE_*` frontend variables or container images):

```env
AWS_REGION=us-east-1
AWS_SCAN_REGIONS=us-east-1,eu-west-1
AWS_ROLE_ARN=arn:aws:iam::123456789012:role/FinSightReadOnlyRole
AWS_EXTERNAL_ID=<YOUR_GENERATED_EXTERNAL_ID>
```

### Startup & Runtime Safeguards

- `APP_ENV=production` **refuses to start** if `AWS_ROLE_ARN` does not match `arn:aws:iam::<12-digit-account>:role/<role-name>` or if `AWS_EXTERNAL_ID` is shorter than 8 characters.
- `explicit_regions` in `AWS_SCAN_REGIONS` or scan requests are strictly validated against AWS region identifier syntax (`AWS_INVALID_REGION`).
- When STS returns `AssumedRoleUser.Arn`, FinSight verifies that the assumed 12-digit account ID matches the account ID in `AWS_ROLE_ARN` (`AWS_ACCOUNT_MISMATCH` fails closed).

---

## 5. Step 4 — Verify Onboarding Safely

1. Start the backend and check non-secret readiness:
   ```bash
   curl -fsS https://your-finsight-host/health/ready
   ```
   Confirm `"database": "connected"` and `"awsRoleConfigured": true`.
2. Confirm zero write permissions by verifying only the `FinSightReadOnlyTelemetry` policy is attached in IAM.
3. Sign in to FinSight, trigger a manual scan targeting a single non-production region first (e.g., `us-east-1`), and review scan status and any partial warnings (such as denied regions or throttled CloudWatch metrics).
4. Review findings and confirm pricing attribution and Cost Explorer dates render cleanly.

---

## 6. Troubleshooting Common AWS Errors

| Error Code / Symptom | Likely Cause | Resolution |
| --- | --- | --- |
| `AWS_ACCOUNT_MISMATCH` | STS assumed role belongs to a different account ID than `AWS_ROLE_ARN`. | Verify trust policy and `AWS_ROLE_ARN` match the intended 12-digit account. |
| `AWS_PERMISSION_DENIED` | Trust policy missing principal/`ExternalId`, or policy missing a `Describe`/`Get*` action. | Check IAM trust relationship, exact `AWS_EXTERNAL_ID`, and attached policy actions. |
| `AWS_INVALID_REGION` | Typo or malformed entry in `AWS_SCAN_REGIONS` or scan request payload. | Use valid identifiers such as `us-east-1`, `eu-central-1`, or `ap-southeast-1`. |
| Partial scan warning in `scan.error` | One region or CloudWatch metric call returned `AccessDenied` or throttled. | Open findings in the failed region are intentionally preserved (not falsely resolved). Fix regional SCP/opt-in permissions and re-scan. |
| `pricing:GetProducts` unavailable | Service Control Policy blocks `us-east-1` Pricing API calls. | Allow `pricing:GetProducts` in `us-east-1`. Findings will cleanly report `unavailable` ($0.00) rather than fabricating prices. |

---

## 7. Security Note on Current Scope

Multi-tenant in-app AWS account registration (`POST /api/aws/accounts`) is not yet implemented. Each FinSight backend deployment currently assumes a single server-configured `AWS_ROLE_ARN`.
