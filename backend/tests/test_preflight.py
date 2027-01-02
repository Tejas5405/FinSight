from scripts.preflight import CheckResult, run_preflight


def _base_env(**overrides: str) -> dict[str, str]:
    env = {
        "APP_ENV": "production",
        "DATABASE_URL": "postgresql+psycopg://finsight_app:strongpass@pg.internal:5432/finsight",
        "JWT_SECRET": "prod-super-strong-random-signing-secret-64-chars-long-value",
        "CORS_ORIGINS": "https://finsight-frontend-ashy.vercel.app",
        "TRUSTED_HOSTS": "finsight-backend-f2rq.onrender.com",
        "COOKIE_SECURE": "true",
        "AWS_ROLE_ARN": "arn:aws:iam::123456789012:role/FinSightReadOnly",
        "AWS_EXTERNAL_ID": "finsight-ext-prod-01",
        "AWS_ACCESS_KEY_ID": "AKIAAAAAAAAAAAAAAAAA",
        "AWS_SECRET_ACCESS_KEY": "secretsecretsecretsecretsecretsecretsecr",
        "RESEND_API_KEY": "re_test_key",
        "EMAIL_FROM": "FinSight <noreply@example.com>",
        "AI_PROVIDER": "none",
    }
    env.update(overrides)
    return env


def test_preflight_presence_passes_with_complete_production_env() -> None:
    results = run_preflight(env=_base_env(), live=False)
    failed = [item for item in results if item.status == "FAIL"]
    assert failed == [], failed
    names = {item.name for item in results}
    assert "DATABASE_URL" in names
    assert "JWT_SECRET" in names
    assert "GOOGLE_CLIENT_ID" in names
    assert "TOTP_ENCRYPTION_KEY" in names


def test_preflight_fails_weak_jwt_and_missing_cors() -> None:
    results = run_preflight(
        env=_base_env(JWT_SECRET="changeme", CORS_ORIGINS=""),
        live=False,
    )
    by_name = {item.name: item for item in results}
    assert by_name["JWT_SECRET"].status == "FAIL"
    assert "32" in by_name["JWT_SECRET"].fix
    assert by_name["CORS_ORIGINS"].status == "FAIL"


def test_preflight_google_client_id_is_optional() -> None:
    results = run_preflight(env=_base_env(), live=False)
    google = next(item for item in results if item.name == "GOOGLE_CLIENT_ID")
    assert google.status in {"PASS", "WARN"}


def test_preflight_live_uses_injected_checks(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    calls: list[str] = []

    def fake_db(url: str) -> CheckResult:
        calls.append(f"db:{url[:12]}")
        return CheckResult("DATABASE_LIVE", "PASS", "SELECT 1 ok; alembic at head", "")

    def fake_sts(**_kwargs: str) -> CheckResult:
        calls.append("sts")
        return CheckResult("AWS_STS", "PASS", "AssumeRole + GetCallerIdentity ok", "")

    def fake_resend(api_key: str) -> CheckResult:
        calls.append(f"resend:{api_key[:3]}")
        return CheckResult("RESEND_LIVE", "PASS", "API key accepted", "")

    monkeypatch.setattr("scripts.preflight.check_database_live", fake_db)
    monkeypatch.setattr("scripts.preflight.check_aws_sts_live", fake_sts)
    monkeypatch.setattr("scripts.preflight.check_resend_live", fake_resend)

    results = run_preflight(env=_base_env(), live=True)
    assert "sts" in calls
    assert any(item.name == "DATABASE_LIVE" and item.status == "PASS" for item in results)
    assert any(item.name == "AWS_STS" and item.status == "PASS" for item in results)
    assert any(item.name == "RESEND_LIVE" and item.status == "PASS" for item in results)
