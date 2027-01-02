from datetime import datetime, timezone
from typing import Annotated, Generic, TypeVar

from pydantic import AfterValidator, BaseModel, ConfigDict, PlainSerializer

T = TypeVar("T")


def _ensure_utc_datetime(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _serialize_utc_iso(value: datetime) -> str:
    utc_dt = _ensure_utc_datetime(value)
    return utc_dt.isoformat().replace("+00:00", "Z")


UtcDatetime = Annotated[
    datetime,
    AfterValidator(_ensure_utc_datetime),
    PlainSerializer(_serialize_utc_iso, return_type=str, when_used="json"),
]


class ContractModel(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)


class Paged(ContractModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    pageSize: int


class ErrorResponse(ContractModel):
    detail: str
    code: str
    where: str
    retryable: bool = False
    requestId: str | None = None


class HealthResponse(ContractModel):
    status: str
    service: str
    environment: str
    database: str


class ReadinessResponse(ContractModel):
    status: str
    service: str
    environment: str
    database: str
    awsRoleConfigured: bool
    aiProviderMode: str
    aiKeyConfigured: bool

