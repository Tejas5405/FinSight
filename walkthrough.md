# Security Summary

**Reviewed Files**: 34 (backend routes, core security/config, AWS client/collector, AI sanitizer, pricing/scan services, Nginx config, and frontend `src/` grep check)  
**Issues Resolved**: 7

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| AWS Account Verification | `backend/app/aws/client.py` | 150 | Assumed STS session credentials did not confirm that the returned 12-digit account ID matched the configured role ARN. | Medium | Fixed | Extracted the account ID from `AssumedRoleUser.Arn` and raised `AWS_ACCOUNT_MISMATCH` if it differs from `AWS_ROLE_ARN`. |
| Unvalidated Region Input | `backend/app/aws/collector.py` | 48 | Explicit AWS region names were accepted without checking valid AWS region format. | Low | Fixed | Added `AWS_REGION_RE` validation and rejected malformed region strings with `AWS_INVALID_REGION`. |
| AI Monetary & Action Guardrails | `backend/app/ai/sanitizer.py` | 6, 31 | Output checks only caught `$`-prefixed amounts and active-voice execution claims, leaving `USD`/`dollars` phrasing and passive-voice claims unchecked. | Medium | Fixed | Extended monetary detection to `USD <amt>`, `<amt> USD`, and `<amt> dollar(s)`, and added passive-voice claims (`"has been deleted"`, `"was terminated"`, `"has been modified"`). |
| Untrusted Request Correlation ID | `backend/main.py` | 106 | Client-supplied `X-Request-ID` values were echoed directly into response headers and logs without validation. | Low | Fixed | Restricted `X-Request-ID` to `^[A-Za-z0-9._-]{1,64}$` and generated a fresh hex ID when invalid. |
| Missing Referer Check for Cookie Requests | `backend/main.py` | 77 | State-changing cookie-authenticated requests validated `Origin` when present, but did not fall back to checking `Referer` when `Origin` was omitted. | Medium | Fixed | Added `Referer` scheme+host fallback validation against `CORS_ORIGINS` when `Origin` is absent on cookie-authenticated mutations. |
| Transport & Proxy Headers | `backend/main.py`, `nginx.conf` | 115, 12 | Production responses lacked `Strict-Transport-Security`, and Nginx lacked `Permissions-Policy` and `X-Request-ID` forwarding. | Low | Fixed | Enabled `Strict-Transport-Security` when `APP_ENV=production` and added `Permissions-Policy` plus `X-Request-ID` forwarding in `nginx.conf`. |
| Login Rate Limiting | `backend/app/core/rate_limit.py`, `backend/app/api/routes/auth.py` | 6, 15 | `/api/auth/login` shared only the general `120/minute` API rate limit. | Medium | Fixed | Added a shared rate limiter and applied a tighter `20/minute` per-IP limit specifically to `POST /api/auth/login`. |

### Safeguards Verified
| Area | File | How It's Protected |
| --- | --- | --- |
| Secrets & API Keys | `src/`, `backend/app/core/config.py` | No API keys or secrets exist in frontend source code; production startup refuses placeholder `JWT_SECRET`, default DB credentials, wildcard CORS, or disabled `COOKIE_SECURE`. |
| Session Cookies & Tokens | `backend/app/api/routes/auth.py`, `src/api/http.ts` | JWTs are stored in `HttpOnly`, `Secure`, `SameSite=lax` cookies and never written to `localStorage`. |
| Database Queries | `backend/app/repositories/*.py`, `backend/app/services/*.py` | All queries use SQLAlchemy parameterized expressions scoped by `user_id == current_user.id`. |
| Browser DOM Safety | `src/` | Verified zero raw HTML injection sinks (`dangerouslySetInnerHTML`, `innerHTML`, `eval`) across the frontend codebase. |
| Readiness Probe | `backend/main.py` | `GET /health/ready` returns only boolean configuration flags and status strings, never ARNs, external IDs, DB URIs, or API keys. |
| Dependencies | `package.json`, `package-lock.json` | `npm audit --audit-level=high` reported 0 vulnerabilities. |

## PoC Verification

### Cross-Origin Cookie Mutation Using Referer Without Origin

#### Summary
| Field | Value |
| --- | --- |
| Issue Type | Cross-origin state-changing request without `Origin` header |
| Impact | Medium |
| Affected File | `backend/main.py:77` |
| Test Scenario | Authenticated cookie client sends `PATCH /api/rules/snapshot_old` with no `Origin` header and `Referer: https://evil.example.com/attack.html`. |

#### How It Was Fixed
When `Origin` is omitted on a cookie-authenticated `POST`/`PUT`/`PATCH`/`DELETE` request, the middleware extracts the scheme and host from `Referer` and rejects any origin not present in `CORS_ORIGINS`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
| --- | --- | --- |
| 1 | `PATCH /api/rules/snapshot_old` arrives with session cookie and untrusted `Referer` header. | Enters `csrf_origin_check` middleware |
| 2 | `urlsplit(referer)` extracts `https://evil.example.com`, which is absent from `allowed`. | Rejected with HTTP `403 FORBIDDEN` |
| 3 | Response returns structured JSON error before route handler runs. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Verified by `test_request_id_sanitization_referer_csrf_hsts_and_readiness` in `backend/tests/test_phase4_production_readiness.py`.

### Unsafe Request ID Header Injection

#### Summary
| Field | Value |
| --- | --- |
| Issue Type | Unsanitized correlation header echoed in HTTP response and logs |
| Impact | Low |
| Affected File | `backend/main.py:106` |
| Test Scenario | Client sends `GET /health` with `X-Request-ID: bad id with spaces!<script>`. |

#### How It Was Fixed
Incoming `X-Request-ID` headers are checked against `^[A-Za-z0-9._-]{1,64}$`; any non-matching value is discarded and replaced with a generated 12-character hex identifier.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
| --- | --- | --- |
| 1 | Request enters `structured_request_logging` with malformed `X-Request-ID`. | Fails `REQUEST_ID_RE.match(...)` |
| 2 | Fallback assigns `uuid.uuid4().hex[:12]`. | Safe ID attached to logs and response header |
| 3 | Final response contains no whitespace, angle brackets, or injected text. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Verified by `test_request_id_sanitization_referer_csrf_hsts_and_readiness` in `backend/tests/test_phase4_production_readiness.py`.

### AI Fabricated Monetary Phrasing & Passive Execution Claim

#### Summary
| Field | Value |
| --- | --- |
| Issue Type | Unverified AI output containing altered monetary amounts or false action claims |
| Impact | Medium |
| Affected File | `backend/app/ai/sanitizer.py:6` |
| Test Scenario | Simulated AI output contains `"You could save USD 999.00 per month."`, `"Estimated impact is 750 dollars monthly."`, or `"The unattached volume has been deleted from your account."`. |

#### How It Was Fixed
Expanded monetary extraction to cover `USD` prefix/suffix and `dollar(s)` phrasing, and added passive-voice prohibited execution claims to the rejection list.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
| --- | --- | --- |
| 1 | AI output strings enter `verify_ai_output_safety`. | Scanned for prohibited claims and monetary values |
| 2 | Matches `"has been deleted"` or amounts `999.00` / `750.00` outside `allowed_dollar_numbers`. | Returns `(False, reason)` |
| 3 | Caller rejects the ungrounded explanation instead of returning it to the user. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Verified by `test_ai_sanitizer_rejects_usd_variants_and_passive_execution_claims` in `backend/tests/test_phase4_production_readiness.py`.

### STS Assumed Role Account ID Mismatch

#### Summary
| Field | Value |
| --- | --- |
| Issue Type | Unexpected AWS account returned during STS role assumption |
| Impact | Medium |
| Affected File | `backend/app/aws/client.py:150` |
| Test Scenario | Configured `AWS_ROLE_ARN` specifies account `123456789012`, while STS `AssumedRoleUser.Arn` returns account `999999999999`. |

#### How It Was Fixed
The assumed role ARN's 12-digit account ID is compared against the configured role ARN's account ID; any discrepancy fails closed with `AWS_ACCOUNT_MISMATCH`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
| --- | --- | --- |
| 1 | `assume_readonly_session()` parses `AssumedRoleUser.Arn`. | Extracts `999999999999` |
| 2 | Compares against expected account `123456789012` from `AWS_ROLE_ARN`. | Mismatch detected; raises `AwsAssumptionError` |
| 3 | Scan aborts without persisting or querying data from the wrong account. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Verified by `test_assumed_session_expiry_and_account_mismatch_rejected` in `backend/tests/test_phase4_production_readiness.py`.
