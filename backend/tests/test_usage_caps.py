from fastapi.testclient import TestClient
import pytest


def _register(client: TestClient) -> None:
    resp = client.post(
        "/api/auth/register",
        json={
            "email": "caps.usage@finsight.dev",
            "password": "UsageCapPass!2026",
            "fullName": "Usage Cap",
        },
    )
    assert resp.status_code == 200, resp.text


def test_ai_daily_cap_returns_429(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_DAILY_CAP", "1")
    monkeypatch.setenv("AI_PER_MINUTE_CAP", "10")
    from app.core.config import get_settings
    from app.core.usage_caps import reset_usage_caps

    get_settings.cache_clear()
    reset_usage_caps()
    _register(client)

    first = client.post("/api/ai/assistant", json={"question": "What are my savings?", "context": {}})
    assert first.status_code == 200, first.text
    second = client.post("/api/ai/assistant", json={"question": "What are my savings?", "context": {}})
    assert second.status_code == 429, second.text
    assert "daily" in second.json()["detail"].lower()


def test_cost_refresh_daily_cap_returns_429(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("COST_REFRESH_DAILY_CAP", "1")
    monkeypatch.setenv("COST_REFRESH_PER_MINUTE_CAP", "10")
    from app.core.config import get_settings
    from app.core.usage_caps import reset_usage_caps

    get_settings.cache_clear()
    reset_usage_caps()
    _register(client)

    first = client.get("/api/costs", params={"refresh": "true"})
    assert first.status_code == 200, first.text
    second = client.get("/api/costs", params={"refresh": "true"})
    assert second.status_code == 429, second.text
    assert "daily" in second.json()["detail"].lower()


def test_cost_refresh_per_user_minute_cap_returns_429(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("COST_REFRESH_DAILY_CAP", "20")
    monkeypatch.setenv("COST_REFRESH_PER_MINUTE_CAP", "1")
    from app.core.config import get_settings
    from app.core.usage_caps import reset_usage_caps

    get_settings.cache_clear()
    reset_usage_caps()
    _register(client)

    first = client.get("/api/costs/changes", params={"refresh": "true"})
    assert first.status_code == 200, first.text
    second = client.get("/api/costs/changes", params={"refresh": "true"})
    assert second.status_code == 429, second.text
    assert "rate" in second.json()["detail"].lower() or "minute" in second.json()["detail"].lower()
