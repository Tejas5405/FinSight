from __future__ import annotations

from unittest.mock import patch

from fastapi.testclient import TestClient

from app.api.routes.costs import get_cost_service
from app.aws.client import AwsAssumptionError, ReadOnlyAwsSessionFactory
from app.services.cost_service import CostIntelligenceService


def _ensure_user(client: TestClient) -> None:
    email = "costs-no-creds@example.com"
    password = "CostsNoCreds!23456"
    reg = client.post(
        "/api/auth/register",
        json={"email": email, "password": password, "fullName": "Costs Tester"},
    )
    if reg.status_code == 200 and not reg.json().get("user"):
        reg = client.post("/api/auth/login", json={"email": email, "password": password})
    assert reg.status_code == 200, reg.text


def test_costs_without_base_credentials_return_empty_payload(client: TestClient) -> None:
    """Costs pages must render before Tejas wires base AWS keys on Render."""

    _ensure_user(client)
    service = CostIntelligenceService()

    def raise_no_creds(*_args, **_kwargs):  # type: ignore[no-untyped-def]
        raise AwsAssumptionError(
            "Base AWS credentials are unavailable in the backend credential provider chain.",
            code="AWS_NO_SOURCE_CREDENTIALS",
            status_code=502,
        )

    client.app.dependency_overrides[get_cost_service] = lambda: service
    try:
        with patch.object(ReadOnlyAwsSessionFactory, "assume_readonly_session", side_effect=raise_no_creds):
            res = client.get("/api/costs?range=30d")
            assert res.status_code == 200, res.text
            body = res.json()
            assert body["totalUsd"] == 0.0
            assert body["daily"] == []
            assert body["isMockData"] is False

            changes = client.get("/api/costs/changes?range=30d")
            assert changes.status_code == 200, changes.text
            assert changes.json() == []
    finally:
        client.app.dependency_overrides.pop(get_cost_service, None)
