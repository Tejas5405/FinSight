from dataclasses import dataclass
import re
from typing import Any

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError, NoCredentialsError

from app.core.config import IAM_ROLE_ARN_RE, Settings
from app.core.logging import get_structured_logger

logger = get_structured_logger("finsight.aws")

PERMISSION_ERROR_CODES = {
    "AccessDenied",
    "AccessDeniedException",
    "UnauthorizedOperation",
}
ACCOUNT_FROM_ARN_RE = re.compile(r"^arn:aws(?:-us-gov|-cn)?:(?:sts|iam)::(\d{12}):")

BOTO_RETRY_CONFIG = Config(
    retries={"max_attempts": 4, "mode": "adaptive"},
    connect_timeout=10,
    read_timeout=25,
)


class AwsClientError(RuntimeError):
    """Base error for AWS authentication, authorization, or API failures."""

    def __init__(self, message: str, *, code: str = "AWS_ERROR", status_code: int = 502) -> None:
        super().__init__(message)
        self.code = code
        self.status_code = status_code


class AwsAssumptionError(AwsClientError):
    """Raised when STS AssumeRole configuration or assumption fails."""


class AwsPermissionError(AwsClientError):
    """Raised when an assumed read-only role lacks required IAM permissions."""


@dataclass(frozen=True)
class AssumedSessionContext:
    session: boto3.Session
    account_id: str
    default_region: str


def is_permission_error(exc: ClientError) -> bool:
    err_code = str(exc.response.get("Error", {}).get("Code", ""))
    return err_code in PERMISSION_ERROR_CODES or "AccessDenied" in err_code


def classify_client_error(exc: ClientError, operation: str) -> AwsClientError:
    err = exc.response.get("Error", {})
    err_code = str(err.get("Code", "ClientError"))
    if is_permission_error(exc):
        return AwsPermissionError(
            f"IAM role lacks read-only permission for {operation} ({err_code}).",
            code="AWS_PERMISSION_DENIED",
            status_code=502,
        )
    return AwsClientError(
        f"AWS API failure during {operation} ({err_code}).",
        code=f"AWS_{err_code.upper()}",
        status_code=502,
    )


class ReadOnlyAwsSessionFactory:
    """Creates short-lived in-memory Boto3 sessions using STS AssumeRole + ExternalId."""

    def __init__(
        self,
        settings: Settings,
        *,
        base_session: boto3.Session | None = None,
    ) -> None:
        self._settings = settings
        self._base_session = base_session

    def assume_readonly_session(self, *, region_name: str | None = None) -> AssumedSessionContext:
        role_arn = self._settings.aws_role_arn.strip()
        external_id = self._settings.aws_external_id.strip()
        target_region = region_name or self._settings.aws_region

        if not role_arn or not IAM_ROLE_ARN_RE.match(role_arn):
            raise AwsAssumptionError(
                "AWS_ROLE_ARN is missing or invalid; configure a valid read-only IAM Role ARN.",
                code="AWS_ROLE_NOT_CONFIGURED",
                status_code=502,
            )

        base = self._base_session or boto3.Session(region_name=target_region)
        sts = base.client("sts", region_name=target_region, config=BOTO_RETRY_CONFIG)

        assume_kwargs: dict[str, Any] = {
            "RoleArn": role_arn,
            "RoleSessionName": "finsight-readonly-scan",
            "DurationSeconds": 900,
        }
        if external_id:
            assume_kwargs["ExternalId"] = external_id

        try:
            response = sts.assume_role(**assume_kwargs)
        except NoCredentialsError as exc:
            raise AwsAssumptionError(
                "Base AWS credentials are unavailable in the backend credential provider chain.",
                code="AWS_NO_SOURCE_CREDENTIALS",
                status_code=502,
            ) from exc
        except ClientError as exc:
            err_code = str(exc.response.get("Error", {}).get("Code", "AssumeRoleFailed"))
            raise AwsAssumptionError(
                f"STS AssumeRole failed ({err_code}). Verify IAM trust policy and ExternalId.",
                code="AWS_ASSUME_ROLE_FAILED",
                status_code=502,
            ) from exc
        except BotoCoreError as exc:
            raise AwsAssumptionError(
                "Unable to contact AWS STS to assume read-only role.",
                code="AWS_STS_UNREACHABLE",
                status_code=502,
            ) from exc

        creds = response.get("Credentials") or {}
        access_key = creds.get("AccessKeyId")
        secret_key = creds.get("SecretAccessKey")
        session_token = creds.get("SessionToken")
        if not (access_key and secret_key and session_token):
            raise AwsAssumptionError(
                "STS AssumeRole response omitted temporary session credentials.",
                code="AWS_INVALID_STS_RESPONSE",
                status_code=502,
            )

        assumed_session = boto3.Session(
            aws_access_key_id=access_key,
            aws_secret_access_key=secret_key,
            aws_session_token=session_token,
            region_name=target_region,
        )

        arn_match = ACCOUNT_FROM_ARN_RE.match(role_arn)
        account_id = arn_match.group(1) if arn_match else ""
        assumed_arn = str((response.get("AssumedRoleUser") or {}).get("Arn", ""))
        assumed_match = ACCOUNT_FROM_ARN_RE.match(assumed_arn)
        if assumed_match:
            account_id = assumed_match.group(1)
        if not account_id:
            try:
                identity = assumed_session.client(
                    "sts", region_name=target_region, config=BOTO_RETRY_CONFIG
                ).get_caller_identity()
                account_id = str(identity.get("Account", "sandbox-default"))
            except (ClientError, BotoCoreError):
                account_id = "sandbox-default"

        logger.info(
            "Assumed short-lived read-only AWS session",
            extra={"audit_data": {"region": target_region, "account_suffix": account_id[-4:]}},
        )
        return AssumedSessionContext(
            session=assumed_session,
            account_id=account_id,
            default_region=target_region,
        )
