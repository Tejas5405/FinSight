from collections.abc import Callable
from datetime import date, datetime, timedelta, timezone
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from app.aws.client import (
    ACCOUNT_FROM_ARN_RE,
    BOTO_RETRY_CONFIG,
    AssumedSessionContext,
    AwsAssumptionError,
    ReadOnlyAwsSessionFactory,
    classify_client_error,
)
from app.aws.collector import AWS_REGION_RE
from app.core.config import IAM_ROLE_ARN_RE, Settings, get_settings
from app.core.logging import get_structured_logger
from app.schemas.finsight import (
    AwsConnectionCheckItem,
    AwsConnectionVerificationResponse,
    ConnectionOverallStatus,
)

logger = get_structured_logger("finsight.aws.verifier")


def _mask_account_id(account_id: str | None) -> str | None:
    if not account_id:
        return None
    cleaned = account_id.strip()
    if len(cleaned) >= 4:
        return f"****{cleaned[-4:]}"
    return "****"


class AwsConnectionVerifier:
    """Validates read-only AWS STS AssumeRole connectivity without exposing credentials."""

    def __init__(
        self,
        *,
        settings: Settings | None = None,
        session_factory_provider: Callable[[Settings], ReadOnlyAwsSessionFactory] | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._session_factory_provider = session_factory_provider or (
            lambda cfg: ReadOnlyAwsSessionFactory(cfg)
        )

    def verify(
        self,
        *,
        regions: list[str] | None = None,
        probe_services: bool = False,
        include_cost_explorer: bool = False,
        now: datetime | None = None,
    ) -> AwsConnectionVerificationResponse:
        checked_at = now or datetime.now(timezone.utc)
        if checked_at.tzinfo is None:
            checked_at = checked_at.replace(tzinfo=timezone.utc)

        checks: list[AwsConnectionCheckItem] = []
        role_arn = self._settings.aws_role_arn.strip()
        external_id = self._settings.aws_external_id.strip()
        primary_region = self._settings.aws_region.strip() or "us-east-1"
        external_id_configured = bool(external_id)

        # 1. Validate IAM Role ARN configuration & format
        if not role_arn:
            checks.append(
                AwsConnectionCheckItem(
                    name="role_arn_format",
                    status="failed",
                    detail="AWS_ROLE_ARN is not configured on the backend server.",
                )
            )
            return AwsConnectionVerificationResponse(
                status="unconfigured",
                roleArnConfigured=False,
                roleArnValid=False,
                externalIdConfigured=external_id_configured,
                accountIdentityMatched=False,
                temporaryCredentialsAvailable=False,
                primaryRegion=primary_region,
                checks=checks,
                checkedAt=checked_at,
                errorCode="AWS_ROLE_NOT_CONFIGURED",
                summary="Read-only AWS IAM Role ARN is not configured server-side.",
            )

        if not IAM_ROLE_ARN_RE.match(role_arn):
            checks.append(
                AwsConnectionCheckItem(
                    name="role_arn_format",
                    status="failed",
                    detail="AWS_ROLE_ARN does not match arn:aws:iam::<12-digit-account>:role/<role-name>.",
                )
            )
            return AwsConnectionVerificationResponse(
                status="failed",
                roleArnConfigured=True,
                roleArnValid=False,
                externalIdConfigured=external_id_configured,
                accountIdentityMatched=False,
                temporaryCredentialsAvailable=False,
                primaryRegion=primary_region,
                checks=checks,
                checkedAt=checked_at,
                errorCode="AWS_ROLE_ARN_INVALID",
                summary="Configured AWS_ROLE_ARN has an invalid IAM Role ARN format.",
            )

        arn_match = ACCOUNT_FROM_ARN_RE.match(role_arn)
        expected_account_id = arn_match.group(1) if arn_match else ""
        masked_expected = _mask_account_id(expected_account_id)
        checks.append(
            AwsConnectionCheckItem(
                name="role_arn_format",
                status="passed",
                detail=f"IAM Role ARN format is valid for account {masked_expected}.",
            )
        )

        # 2. Check ExternalId presence (never log or return the value)
        if external_id_configured:
            if self._settings.app_env == "production" and len(external_id) < 8:
                checks.append(
                    AwsConnectionCheckItem(
                        name="external_id",
                        status="failed",
                        detail="Production AWS_EXTERNAL_ID must be at least 8 characters.",
                    )
                )
                return AwsConnectionVerificationResponse(
                    status="failed",
                    roleArnConfigured=True,
                    roleArnValid=True,
                    externalIdConfigured=True,
                    accountIdMasked=masked_expected,
                    accountIdentityMatched=False,
                    temporaryCredentialsAvailable=False,
                    primaryRegion=primary_region,
                    checks=checks,
                    checkedAt=checked_at,
                    errorCode="AWS_EXTERNAL_ID_TOO_SHORT",
                    summary="Production AWS_EXTERNAL_ID does not meet minimum length requirements.",
                )
            checks.append(
                AwsConnectionCheckItem(
                    name="external_id",
                    status="passed",
                    detail="AWS_EXTERNAL_ID is configured server-side.",
                )
            )
        elif self._settings.app_env == "production":
            checks.append(
                AwsConnectionCheckItem(
                    name="external_id",
                    status="failed",
                    detail="AWS_EXTERNAL_ID is required in production.",
                )
            )
            return AwsConnectionVerificationResponse(
                status="failed",
                roleArnConfigured=True,
                roleArnValid=True,
                externalIdConfigured=False,
                accountIdMasked=masked_expected,
                accountIdentityMatched=False,
                temporaryCredentialsAvailable=False,
                primaryRegion=primary_region,
                checks=checks,
                checkedAt=checked_at,
                errorCode="AWS_EXTERNAL_ID_MISSING",
                summary="Production AWS_EXTERNAL_ID is missing; refusing to assume role.",
            )
        else:
            checks.append(
                AwsConnectionCheckItem(
                    name="external_id",
                    status="warning",
                    detail="AWS_EXTERNAL_ID is omitted (required in production).",
                )
            )

        # 3. Validate primary/requested region syntax before STS call
        requested_regions = [
            r.strip()
            for r in (regions if regions is not None else self._settings.aws_scan_region_list)
            if r.strip()
        ]
        if not requested_regions:
            requested_regions = [primary_region]
        requested_regions = list(dict.fromkeys(requested_regions))

        invalid_regions = [r for r in [primary_region, *requested_regions] if not AWS_REGION_RE.match(r)]
        if invalid_regions:
            bad_list = ", ".join(dict.fromkeys(invalid_regions))
            checks.append(
                AwsConnectionCheckItem(
                    name="region_format",
                    status="failed",
                    detail=f"Invalid AWS region identifier(s): {bad_list}.",
                )
            )
            return AwsConnectionVerificationResponse(
                status="failed",
                roleArnConfigured=True,
                roleArnValid=True,
                externalIdConfigured=external_id_configured,
                accountIdMasked=masked_expected,
                accountIdentityMatched=False,
                temporaryCredentialsAvailable=False,
                primaryRegion=primary_region,
                checks=checks,
                checkedAt=checked_at,
                errorCode="AWS_INVALID_REGION",
                summary=f"Invalid AWS region configuration: {bad_list}.",
            )

        # 4. Perform STS AssumeRole
        try:
            ctx: AssumedSessionContext = self._session_factory_provider(
                self._settings
            ).assume_readonly_session(region_name=primary_region)
        except AwsAssumptionError as exc:
            checks.append(
                AwsConnectionCheckItem(
                    name="sts_assume_role",
                    status="failed",
                    detail=str(exc),
                )
            )
            return AwsConnectionVerificationResponse(
                status="failed",
                roleArnConfigured=True,
                roleArnValid=True,
                externalIdConfigured=external_id_configured,
                accountIdMasked=masked_expected,
                accountIdentityMatched=False,
                temporaryCredentialsAvailable=False,
                primaryRegion=primary_region,
                checks=checks,
                checkedAt=checked_at,
                errorCode=exc.code,
                summary=str(exc),
            )
        checks.append(
            AwsConnectionCheckItem(
                name="sts_assume_role",
                status="passed",
                detail="STS AssumeRole succeeded and returned a temporary session.",
            )
        )

        # 5. Validate temporary credential availability & expiration
        creds = ctx.session.get_credentials()
        frozen = creds.get_frozen_credentials() if creds is not None and hasattr(creds, "get_frozen_credentials") else creds
        has_temp_creds = bool(frozen and frozen.access_key and frozen.secret_key and frozen.token)
        expired = ctx.is_expired(now=checked_at)
        if not has_temp_creds:
            checks.append(
                AwsConnectionCheckItem(
                    name="temporary_credentials",
                    status="failed",
                    detail="Assumed session did not expose temporary STS credentials.",
                )
            )
            return AwsConnectionVerificationResponse(
                status="failed",
                roleArnConfigured=True,
                roleArnValid=True,
                externalIdConfigured=external_id_configured,
                accountIdMasked=masked_expected,
                accountIdentityMatched=False,
                temporaryCredentialsAvailable=False,
                credentialsExpireAt=ctx.expires_at,
                primaryRegion=primary_region,
                checks=checks,
                checkedAt=checked_at,
                errorCode="AWS_INVALID_STS_RESPONSE",
                summary="Temporary STS credentials are unavailable.",
            )

        if expired:
            checks.append(
                AwsConnectionCheckItem(
                    name="temporary_credentials",
                    status="failed",
                    detail="Assumed STS credentials are expired or within the expiry safety window.",
                )
            )
            return AwsConnectionVerificationResponse(
                status="failed",
                roleArnConfigured=True,
                roleArnValid=True,
                externalIdConfigured=external_id_configured,
                accountIdMasked=masked_expected,
                accountIdentityMatched=False,
                temporaryCredentialsAvailable=True,
                credentialsExpireAt=ctx.expires_at,
                primaryRegion=primary_region,
                checks=checks,
                checkedAt=checked_at,
                errorCode="AWS_CREDENTIALS_EXPIRED",
                summary="Temporary STS credentials have expired or are expiring immediately.",
            )

        checks.append(
            AwsConnectionCheckItem(
                name="temporary_credentials",
                status="passed",
                detail="Short-lived temporary STS credentials are present and unexpired.",
            )
        )

        # 6. Verify assumed identity via sts:GetCallerIdentity
        identity_matched = False
        actual_account_id = ctx.account_id
        try:
            sts_client = ctx.session.client("sts", region_name=primary_region, config=BOTO_RETRY_CONFIG)
            identity = sts_client.get_caller_identity()
            caller_account = str(identity.get("Account", "")).strip()
            caller_arn = str(identity.get("Arn", "")).strip()
            if not caller_account:
                checks.append(
                    AwsConnectionCheckItem(
                        name="caller_identity",
                        status="failed",
                        detail="STS GetCallerIdentity response omitted the AWS account ID.",
                    )
                )
                return AwsConnectionVerificationResponse(
                    status="failed",
                    roleArnConfigured=True,
                    roleArnValid=True,
                    externalIdConfigured=external_id_configured,
                    accountIdMasked=masked_expected,
                    accountIdentityMatched=False,
                    temporaryCredentialsAvailable=True,
                    credentialsExpireAt=ctx.expires_at,
                    primaryRegion=primary_region,
                    checks=checks,
                    checkedAt=checked_at,
                    errorCode="AWS_INVALID_STS_RESPONSE",
                    summary="Unable to verify caller AWS account ID from STS GetCallerIdentity.",
                )
            actual_account_id = caller_account
            if expected_account_id and caller_account != expected_account_id:
                checks.append(
                    AwsConnectionCheckItem(
                        name="caller_identity",
                        status="failed",
                        detail="Caller identity account ID does not match the configured IAM Role ARN.",
                    )
                )
                return AwsConnectionVerificationResponse(
                    status="failed",
                    roleArnConfigured=True,
                    roleArnValid=True,
                    externalIdConfigured=external_id_configured,
                    accountIdMasked=_mask_account_id(actual_account_id),
                    accountIdentityMatched=False,
                    temporaryCredentialsAvailable=True,
                    credentialsExpireAt=ctx.expires_at,
                    primaryRegion=primary_region,
                    checks=checks,
                    checkedAt=checked_at,
                    errorCode="AWS_ACCOUNT_MISMATCH",
                    summary="Assumed AWS account ID did not match the configured IAM Role ARN.",
                )
            identity_matched = caller_account == expected_account_id
            arn_kind = "assumed-role" if ":assumed-role/" in caller_arn else "verified-principal"
            checks.append(
                AwsConnectionCheckItem(
                    name="caller_identity",
                    status="passed" if identity_matched else "warning",
                    detail=f"Caller identity verified ({arn_kind}, account {_mask_account_id(actual_account_id)}).",
                )
            )
        except ClientError as exc:
            classified = classify_client_error(exc, "sts:GetCallerIdentity")
            checks.append(
                AwsConnectionCheckItem(
                    name="caller_identity",
                    status="failed",
                    detail=str(classified),
                )
            )
            return AwsConnectionVerificationResponse(
                status="failed",
                roleArnConfigured=True,
                roleArnValid=True,
                externalIdConfigured=external_id_configured,
                accountIdMasked=masked_expected,
                accountIdentityMatched=False,
                temporaryCredentialsAvailable=True,
                credentialsExpireAt=ctx.expires_at,
                primaryRegion=primary_region,
                checks=checks,
                checkedAt=checked_at,
                errorCode=classified.code,
                summary=str(classified),
            )
        except BotoCoreError:
            checks.append(
                AwsConnectionCheckItem(
                    name="caller_identity",
                    status="failed",
                    detail="Unable to reach AWS STS GetCallerIdentity.",
                )
            )
            return AwsConnectionVerificationResponse(
                status="failed",
                roleArnConfigured=True,
                roleArnValid=True,
                externalIdConfigured=external_id_configured,
                accountIdMasked=masked_expected,
                accountIdentityMatched=False,
                temporaryCredentialsAvailable=True,
                credentialsExpireAt=ctx.expires_at,
                primaryRegion=primary_region,
                checks=checks,
                checkedAt=checked_at,
                errorCode="AWS_STS_UNREACHABLE",
                summary="Unable to verify caller identity via AWS STS.",
            )

        # 7. Verify region availability via ec2:DescribeRegions
        available_regions: list[str] = []
        unavailable_regions: list[str] = []
        has_warnings = any(c.status == "warning" for c in checks)
        first_error_code: str | None = None

        try:
            ec2_primary = ctx.session.client("ec2", region_name=primary_region, config=BOTO_RETRY_CONFIG)
            reg_resp = ec2_primary.describe_regions(AllRegions=False)
            enabled = sorted(
                {str(r["RegionName"]) for r in reg_resp.get("Regions", []) if r.get("RegionName")}
            )
            enabled_set = set(enabled)
            if not enabled_set:
                has_warnings = True
                unavailable_regions = list(requested_regions)
                checks.append(
                    AwsConnectionCheckItem(
                        name="region_availability",
                        status="warning",
                        detail="EC2 DescribeRegions returned an empty region list; region availability could not be confirmed.",
                    )
                )
            else:
                for req in requested_regions:
                    if req in enabled_set:
                        available_regions.append(req)
                    else:
                        unavailable_regions.append(req)
                if unavailable_regions:
                    has_warnings = True
                    checks.append(
                        AwsConnectionCheckItem(
                            name="region_availability",
                            status="warning",
                            detail=f"Requested region(s) unavailable or not opted in: {', '.join(unavailable_regions)}.",
                        )
                    )
                else:
                    checks.append(
                        AwsConnectionCheckItem(
                            name="region_availability",
                            status="passed",
                            detail=f"All {len(available_regions)} requested region(s) enabled ({len(enabled)} enabled account-wide).",
                        )
                    )
        except ClientError as exc:
            classified = classify_client_error(exc, "ec2:DescribeRegions")
            has_warnings = True
            first_error_code = first_error_code or classified.code
            unavailable_regions = list(requested_regions)
            checks.append(
                AwsConnectionCheckItem(
                    name="region_availability",
                    status="failed",
                    detail=str(classified),
                )
            )
        except BotoCoreError:
            has_warnings = True
            first_error_code = first_error_code or "AWS_EC2_UNREACHABLE"
            unavailable_regions = list(requested_regions)
            checks.append(
                AwsConnectionCheckItem(
                    name="region_availability",
                    status="failed",
                    detail="Unable to reach EC2 DescribeRegions.",
                )
            )

        # 8. Optional lightweight read-only service permission probes
        if probe_services:
            probe_region = available_regions[0] if available_regions else primary_region
            service_probes = self._run_readonly_service_probes(
                ctx=ctx,
                region=probe_region,
                include_cost_explorer=include_cost_explorer,
                today_utc=checked_at.date(),
            )
            for item in service_probes:
                checks.append(item)
                if item.status == "failed":
                    has_warnings = True
                    first_error_code = first_error_code or "AWS_PERMISSION_DENIED"
        else:
            checks.append(
                AwsConnectionCheckItem(
                    name="service_permission_probes",
                    status="skipped",
                    detail="Optional read-only service probes skipped (set probeServices=true to run).",
                )
            )

        overall: ConnectionOverallStatus = "degraded" if has_warnings else "verified"
        if not available_regions and any(c.name == "region_availability" and c.status == "failed" for c in checks):
            overall = "failed"

        summary = (
            "Read-only AWS connection verified with STS AssumeRole and caller identity check."
            if overall == "verified"
            else "AWS STS connection succeeded, but one or more region or permission checks need attention."
            if overall == "degraded"
            else "AWS STS assumed session succeeded, but region discovery failed."
        )

        logger.info(
            "AWS connection verification completed",
            extra={
                "audit_data": {
                    "status": overall,
                    "account_suffix": actual_account_id[-4:] if actual_account_id else None,
                    "available_regions": len(available_regions),
                    "unavailable_regions": len(unavailable_regions),
                    "probe_services": probe_services,
                }
            },
        )
        return AwsConnectionVerificationResponse(
            status=overall,
            roleArnConfigured=True,
            roleArnValid=True,
            externalIdConfigured=external_id_configured,
            accountIdMasked=_mask_account_id(actual_account_id),
            accountIdentityMatched=identity_matched,
            temporaryCredentialsAvailable=True,
            credentialsExpireAt=ctx.expires_at,
            primaryRegion=primary_region,
            availableRegions=available_regions,
            unavailableRegions=unavailable_regions,
            checks=checks,
            checkedAt=checked_at,
            errorCode=first_error_code,
            summary=summary,
        )

    def _run_readonly_service_probes(
        self,
        *,
        ctx: AssumedSessionContext,
        region: str,
        include_cost_explorer: bool,
        today_utc: date,
    ) -> list[AwsConnectionCheckItem]:
        results: list[AwsConnectionCheckItem] = []

        def _probe(name: str, operation: str, fn: Callable[[], Any]) -> None:
            try:
                fn()
                results.append(
                    AwsConnectionCheckItem(
                        name=name,
                        status="passed",
                        detail=f"Read-only {operation} succeeded.",
                    )
                )
            except ClientError as exc:
                classified = classify_client_error(exc, operation)
                results.append(
                    AwsConnectionCheckItem(
                        name=name,
                        status="failed",
                        detail=str(classified),
                    )
                )
            except BotoCoreError:
                results.append(
                    AwsConnectionCheckItem(
                        name=name,
                        status="failed",
                        detail=f"Unable to reach {operation}.",
                    )
                )

        ec2 = ctx.session.client("ec2", region_name=region, config=BOTO_RETRY_CONFIG)
        rds = ctx.session.client("rds", region_name=region, config=BOTO_RETRY_CONFIG)
        pricing = ctx.session.client("pricing", region_name="us-east-1", config=BOTO_RETRY_CONFIG)

        _probe("ec2_describe_instances", f"ec2:DescribeInstances ({region})", lambda: ec2.describe_instances(MaxResults=5))
        _probe("ec2_describe_volumes", f"ec2:DescribeVolumes ({region})", lambda: ec2.describe_volumes(MaxResults=5))
        _probe("rds_describe_instances", f"rds:DescribeDBInstances ({region})", lambda: rds.describe_db_instances(MaxRecords=20))
        _probe(
            "pricing_get_products",
            "pricing:GetProducts (us-east-1)",
            lambda: pricing.get_products(ServiceCode="AmazonEC2", MaxResults=1),
        )

        if include_cost_explorer:
            ce = ctx.session.client("ce", region_name="us-east-1", config=BOTO_RETRY_CONFIG)
            start = (today_utc - timedelta(days=1)).isoformat()
            end = today_utc.isoformat()
            _probe(
                "ce_get_cost_and_usage",
                "ce:GetCostAndUsage (us-east-1)",
                lambda: ce.get_cost_and_usage(
                    TimePeriod={"Start": start, "End": end},
                    Granularity="DAILY",
                    Metrics=["UnblendedCost"],
                ),
            )
        else:
            results.append(
                AwsConnectionCheckItem(
                    name="ce_get_cost_and_usage",
                    status="skipped",
                    detail="Skipped by default to avoid $0.01/request Cost Explorer charge; set includeCostExplorer=true to probe.",
                )
            )

        return results
