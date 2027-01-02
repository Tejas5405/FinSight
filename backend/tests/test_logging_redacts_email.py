from app.core.logging import redact_value


def test_redact_value_masks_email_and_password() -> None:
    assert redact_value("email", "person@example.com") == "[REDACTED]"
    assert redact_value("password", "secret") == "[REDACTED]"
    nested = redact_value("context", {"email": "person@example.com", "user_id": "abc"})
    assert nested["email"] == "[REDACTED]"
    assert nested["user_id"] == "abc"
