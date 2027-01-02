from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.tables import User
from app.schemas.settings import DEFAULT_UI_SETTINGS, UserSettings, UserSettingsPatch

router = APIRouter(prefix="/api/settings", tags=["settings"])


def _merged_ui_settings(user: User) -> dict[str, str | bool]:
    stored = dict(user.ui_settings or {})
    merged = dict(DEFAULT_UI_SETTINGS)
    for key, default in DEFAULT_UI_SETTINGS.items():
        value = stored.get(key, default)
        if isinstance(default, bool):
            merged[key] = bool(value)
        else:
            merged[key] = str(value)
    return merged


def settings_to_schema(user: User) -> UserSettings:
    prefs = _merged_ui_settings(user)
    return UserSettings(
        timezone=user.timezone,
        defaultRegionFilter=str(prefs["defaultRegionFilter"]),
        requireApprovalBeforeComplete=bool(prefs["requireApprovalBeforeComplete"]),
        compactTables=bool(prefs["compactTables"]),
        criticalFindingsAlert=bool(prefs["criticalFindingsAlert"]),
        weeklySavingsDigest=bool(prefs["weeklySavingsDigest"]),
        scanCompletionAlert=bool(prefs["scanCompletionAlert"]),
        mfaEnabled=bool(user.mfa_enabled),
    )


@router.get("")
def get_user_settings(
    current_user: Annotated[User, Depends(get_current_user)],
) -> UserSettings:
    return settings_to_schema(current_user)


@router.patch("")
def update_user_settings(
    payload: UserSettingsPatch,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> UserSettings:
    if payload.timezone is not None:
        current_user.timezone = payload.timezone.strip() or current_user.timezone

    prefs = _merged_ui_settings(current_user)
    updates = payload.model_dump(exclude_unset=True)
    updates.pop("timezone", None)
    for key, value in updates.items():
        if value is not None:
            prefs[key] = value
    current_user.ui_settings = prefs
    db.add(current_user)
    db.commit()
    db.refresh(current_user)
    return settings_to_schema(current_user)
