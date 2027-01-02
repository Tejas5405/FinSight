from unittest.mock import patch

from fastapi.testclient import TestClient

from app.api.routes.costs import get_cost_service
from app.aws.client import AwsAssumptionError, ReadOnlyAwsSessionFactory
from app.services.cost_service import CostIntelligenceService


def test_costs_without_role_arn_return_empty_payload(client: TestClient) -> None:
    email = "costs-no-role@example.com"
    password = "CostsNoRole!23456"
    reg = client.post(
        "/api/auth/register",
        json={"email": email, "password": password, "fullName": "Costs Role Tester"},
    )
    assert reg.status_code == 200, reg.text

    service = CostIntelligenceService()

    def raise_no_role(*_args, **_kwargs):  # type: ignore[no-untyped-def]
        raise AwsAssumptionError(
            "AWS_ROLE_ARN is missing or invalid; configure a valid read-only IAM Role ARN.",
            code="AWS_ROLE_NOT_CONFIGURED",
            status_code=502,
        )

    client.app.dependency_overrides[get_cost_service] = lambda: service
    try:
        with patch.object(ReadOnlyAwsSessionFactory, "assume_readonly_session", side_effect=raise_no_role):
            res = client.get("/api/costs?range=30d")
            assert res.status_code == 200, res.text
            body = res.json()
            assert body["totalUsd"] == 0.0
            assert body["daily"] == []

            changes = client.get("/api/costs/changes?range=30d")
            assert changes.status_code == 200, changes.text
            assert changes.json() == []
    finally:
        client.app.dependency_overrides.pop(get_cost_service, None)
