# Security checklist

OWASP ASVS 4.0 Level 2 and OWASP API Security Top 10, mapped to this repo. Status is for the current branch, not a certification.

| Requirement | Status | Where enforced / test |
| --- | --- | --- |
| Password hashing (bcrypt) and 72-byte limit | Done | `app/core/security.py`; `tests/test_auth.py` |
| Session cookie HttpOnly + SameSite | Done | `app/api/routes/auth.py`; `tests/test_auth.py` |
| Session invalidation on password change/reset | Done | `users.token_version`; `tests/test_session_and_account.py` |
| MFA TOTP secrets encrypted at rest | Done | `app/core/totp_crypto.py`; `tests/test_auth_register_reset_mfa.py` |
| CSRF Origin/Referer check on cookie mutations | Done | `main.py`; `tests/test_auth.py` |
| CORS allow-list, no wildcard in production | Done | `app/core/config.py`; startup validation |
| Access control by user id on findings/scans/costs | Done | route handlers + repositories; `tests/test_auth.py` isolation |
| Input validation and capped page sizes | Done | Pydantic + query caps; `tests/test_list_caps_and_summary.py` |
| Rate limits on auth and AI routes | Done | SlowAPI on auth/AI/verify |
| Generic auth errors / no account enumeration | Done | register + reset request; `tests/test_auth_register_reset_mfa.py` |
| Security headers and request ids | Done | `main.py` middleware |
| Structured logs without email/secrets | Done | `app/core/logging.py`; `tests/test_logging_redacts_email.py` |
| Production docs/OpenAPI disabled | Done | `tests/test_production_docs.py` |
| Account export and delete | Done | `/api/account/*`; `tests/test_session_and_account.py` |
| Read-only AWS (no write APIs) | Done | IAM policy + collector; moto/stubber tests |
| API1 Broken object level authorization | Done | queries filter `user_id`; `tests/test_idor_isolation.py` returns 404 across tenants |
| API2 Broken authentication | Done | cookie JWT, MFA, token version |
| API3 Broken object property authorization | Done | export omits hashes and TOTP secrets |
| API4 Unrestricted resource consumption | Done | page-size caps, per-user AI/CE caps; `tests/test_usage_caps.py` |
| API5 Broken function level authorization | Done | mutating routes require auth |
| API6 Unrestricted access to sensitive flows | Done | auth rate limits |
| API7 SSRF | Done | no user-controlled outbound URL fetch |
| API8 Security misconfiguration | Done | production startup guards, trusted hosts |
| API9 Improper inventory management | Done | production OpenAPI disabled |
| API10 Unsafe consumption of APIs | Done | AWS/Resend timeouts; AI output sanitizer |
