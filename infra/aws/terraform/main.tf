# Read-only cross-account IAM role for FinSight scans.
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
      identifiers = ["arn:aws:iam::${var.finsight_aws_account_id}:root"]
    }

    condition {
      test     = "StringEquals"
      variable = "sts:ExternalId"
      values   = [var.external_id]
    }
  }
}

resource "aws_iam_role" "finsight_readonly" {
  name               = var.role_name
  assume_role_policy = data.aws_iam_policy_document.assume_role.json
  description        = "Read-only role assumed by FinSight for discovery, Cost Explorer, and CloudWatch metrics."
}

resource "aws_iam_role_policy_attachment" "readonly_access" {
  role       = aws_iam_role.finsight_readonly.name
  policy_arn = "arn:aws:iam::aws:policy/ReadOnlyAccess"
}

# Optional tighter deny for write APIs if you later replace ReadOnlyAccess with a custom policy.
# Keep ReadOnlyAccess for MVP; FinSight never calls mutating APIs.

output "aws_role_arn" {
  value = aws_iam_role.finsight_readonly.arn
}

output "aws_external_id" {
  value     = var.external_id
  sensitive = true
}
