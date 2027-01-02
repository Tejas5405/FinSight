# Read-only cross-account IAM role for FinSight scans (least privilege).
# Plan only — never apply from this agent or CI.
#
# Usage (Tejas):
#   cd infra/aws/terraform
#   terraform init
#   terraform plan -var="finsight_aws_account_id=ACCOUNT_THAT_RUNS_FINSIGHT" -var="external_id=$(openssl rand -hex 16)"

terraform {
  required_version = ">= 1.5.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

variable "aws_region" {
  type    = string
  default = "us-east-1"
}

variable "finsight_aws_account_id" {
  description = "12-digit AWS account ID that hosts the FinSight backend (sts:AssumeRole caller)."
  type        = string
}

variable "finsight_app_user_arn" {
  description = "IAM user ARN that calls sts:AssumeRole from the FinSight backend."
  type        = string
  default     = "arn:aws:iam::447267488096:user/finsight-app"
}

variable "external_id" {
  description = "Shared secret ExternalId FinSight passes to sts:AssumeRole."
  type        = string
  sensitive   = true
}

variable "role_name" {
  type    = string
  default = "FinSightReadOnly"
}

data "aws_iam_policy_document" "assume_role" {
  statement {
    sid     = "AllowFinSightAssumeWithExternalId"
    effect  = "Allow"
    actions = ["sts:AssumeRole"]

    principals {
      type        = "AWS"
      identifiers = [var.finsight_app_user_arn]
    }

    condition {
      test     = "StringEquals"
      variable = "sts:ExternalId"
      values   = [var.external_id]
    }
  }
}

# Only the free/read APIs FinSight actually calls. Cost Explorer is included but
# the app caches CE responses for 24h and rate-limits manual refresh.
data "aws_iam_policy_document" "finsight_readonly" {
  statement {
    sid    = "StsIdentity"
    effect = "Allow"
    actions = [
      "sts:GetCallerIdentity",
    ]
    # GetCallerIdentity has no resource ARN; AWS requires "*".
    resources = ["*"]
  }

  statement {
    sid    = "Ec2Discovery"
    effect = "Allow"
    actions = [
      "ec2:DescribeRegions",
      "ec2:DescribeInstances",
      "ec2:DescribeVolumes",
      "ec2:DescribeAddresses",
      "ec2:DescribeImages",
      "ec2:DescribeSnapshots",
      "ec2:DescribeTags",
    ]
    resources = ["*"]
  }

  statement {
    sid    = "RdsDiscovery"
    effect = "Allow"
    actions = [
      "rds:DescribeDBInstances",
      "rds:ListTagsForResource",
    ]
    resources = ["*"]
  }

  statement {
    sid    = "CloudWatchMetrics"
    effect = "Allow"
    actions = [
      "cloudwatch:GetMetricStatistics",
      "cloudwatch:GetMetricData",
      "cloudwatch:ListMetrics",
    ]
    resources = ["*"]
  }

  statement {
    sid    = "PriceList"
    effect = "Allow"
    actions = [
      "pricing:GetProducts",
      "pricing:DescribeServices",
      "pricing:GetAttributeValues",
    ]
    resources = ["*"]
  }

  statement {
    sid    = "CostExplorerCachedReads"
    effect = "Allow"
    actions = [
      "ce:GetCostAndUsage",
    ]
    resources = ["*"]
  }
}

resource "aws_iam_role" "finsight_readonly" {
  name               = var.role_name
  assume_role_policy = data.aws_iam_policy_document.assume_role.json
  description        = "Least-privilege read-only role assumed by FinSight for discovery and cached Cost Explorer."
}

resource "aws_iam_role_policy" "finsight_readonly" {
  name   = "${var.role_name}Inline"
  role   = aws_iam_role.finsight_readonly.id
  policy = data.aws_iam_policy_document.finsight_readonly.json
}

output "aws_role_arn" {
  value = aws_iam_role.finsight_readonly.arn
}

output "aws_external_id" {
  value     = var.external_id
  sensitive = true
}
