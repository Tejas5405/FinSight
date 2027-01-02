from pydantic import Field

from app.schemas.common import ContractModel

DEFAULT_UI_SETTINGS: dict[str, str | bool] = {
    "defaultRegionFilter": "all",
    "requireApprovalBeforeComplete": True,
    "compactTables": False,
    "criticalFindingsAlert": True,
    "weeklySavingsDigest": True,
    "scanCompletionAlert": True,
}


class UserSettings(ContractModel):
    timezone: str
    defaultRegionFilter: str
    requireApprovalBeforeComplete: bool
    compactTables: bool
    criticalFindingsAlert: bool
    weeklySavingsDigest: bool
    scanCompletionAlert: bool
    mfaEnabled: bool = False


class UserSettingsPatch(ContractModel):
    timezone: str | None = Field(default=None, min_length=1, max_length=64)
    defaultRegionFilter: str | None = Field(default=None, min_length=1, max_length=32)
    requireApprovalBeforeComplete: bool | None = None
    compactTables: bool | None = None
    criticalFindingsAlert: bool | None = None
    weeklySavingsDigest: bool | None = None
    scanCompletionAlert: bool | None = None
