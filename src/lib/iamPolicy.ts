/**
 * Canonical least-privilege, read-only IAM policy for FinSight AWS discovery.
 * Single source of truth mirrored from AWS_ONBOARDING_GUIDE.md.
 */
export const READ_ONLY_IAM_POLICY = `{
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
}`;
