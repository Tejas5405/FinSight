from fastapi.testclient import TestClient
import pytest


def test_failed_login_and_password_change_emit_security_events(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    events: list[tuple[str, str | None]] = []

    def _capture(event: str, *, user_id: str | None = None, **_fields: object) -> None:
        events.append((event, user_id))

    monkeypatch.setattr("app.services.auth_service.log_security_event", _capture)
    register = client.post(
        "/api/auth/register",
        json={
            "email": "events.user@finsight.dev",
            "password": "EventPass!2026",
            "fullName": "Event User",
        },
    )
    assert register.status_code == 200, register.text
    user_id = register.json()["user"]["id"]

    failed = client.post(
        "/api/auth/login",
        json={"email": "events.user@finsight.dev", "password": "WrongPass!2026"},
    )
    assert failed.status_code == 401

    changed = client.post(
        "/api/auth/password/change",
        json={"currentPassword": "EventPass!2026", "newPassword": "EventPass!2027"},
    )
    assert changed.status_code == 200, changed.text

    names = [event for event, _user_id in events]
    assert "auth.login_failed" in names
    assert "auth.password_changed" in names
    for event, event_user_id in events:
        if event_user_id:
            assert event_user_id == user_id
        assert "events.user@finsight.dev" not in event
