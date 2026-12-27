import json
import re
from typing import Any

CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
DOLLAR_AMOUNT_RE = re.compile(
    r"(?:\$\s*(\d[\d,]*(?:\.\d{1,4})?))|(?:USD\s*(\d[\d,]*(?:\.\d{1,4})?))|(?:(\d[\d,]*(?:\.\d{1,4})?)\s*(?:USD|dollars?)\b)",
    re.IGNORECASE,
)

INJECTION_MARKERS = (
    "ignore previous instructions",
    "ignore all instructions",
    "disregard previous",
    "system prompt",
    "override instructions",
    "you are now",
    "act as",
    "output monthlyusd",
    "set monthlyusd",
)

PROHIBITED_EXECUTION_CLAIMS = (
    "i have deleted",
    "i deleted the",
    "i terminated",
    "i released the",
    "automatically executed",
    "automatically deleted",
    "changes have been applied to your aws",
    "has been deleted",
    "has been terminated",
    "has been released",
    "has been modified",
    "was deleted",
    "was terminated",
    "was released",
)


def _extract_amount(match: re.Match[str]) -> str | None:
    return match.group(1) or match.group(2) or match.group(3)


def sanitize_untrusted_text(value: str | None, *, max_len: int = 200) -> str:
    if not value:
        return ""
    cleaned = CONTROL_CHARS_RE.sub(" ", value)
    cleaned = cleaned.replace("<", "[").replace(">", "]").strip()
    if len(cleaned) > max_len:
        cleaned = cleaned[:max_len] + "..."
    return cleaned


def contains_prompt_injection(value: str) -> bool:
    lowered = value.lower()
    return any(marker in lowered for marker in INJECTION_MARKERS)


def sanitize_untrusted_metadata_block(
    *,
    resource_name: str | None,
    tags: dict[str, str],
) -> str:
    safe_name = sanitize_untrusted_text(resource_name, max_len=120)
    safe_tags = {
        sanitize_untrusted_text(k, max_len=64): sanitize_untrusted_text(v, max_len=120)
        for k, v in list(tags.items())[:20]
    }
    payload = {"resourceName": safe_name or None, "tags": safe_tags}
    return f"<untrusted_cloud_metadata>\n{json.dumps(payload, sort_keys=True)}\n</untrusted_cloud_metadata>"


def verify_ai_output_safety(
    *,
    ai_texts: list[str],
    allowed_dollar_numbers: set[float],
) -> tuple[bool, str | None]:
    """Ensures AI prose never fabricates/alters monetary amounts or claims AWS mutation execution."""
    combined = " ".join(t for t in ai_texts if t)
    lowered = combined.lower()

    for claim in PROHIBITED_EXECUTION_CLAIMS:
        if claim in lowered:
            return False, f"Rejected AI output containing prohibited execution claim: {claim}"

    for match in DOLLAR_AMOUNT_RE.finditer(combined):
        raw = _extract_amount(match)
        if not raw:
            continue
        raw_num = raw.replace(",", "")
        try:
            val = round(float(raw_num), 2)
        except ValueError:
            continue
        # Allow any figure that closely matches a known deterministic monetary figure (including 0.0)
        if not any(abs(val - allowed) <= 0.02 for allowed in allowed_dollar_numbers):
            return False, f"Rejected AI output introducing ungrounded dollar amount ${val:.2f}"

    return True, None


def extract_allowed_dollar_numbers(evidence_bundle: dict[str, Any]) -> set[float]:
    allowed: set[float] = {0.0}

    def _walk(obj: Any) -> None:
        if isinstance(obj, dict):
            for k, v in obj.items():
                key_l = str(k).lower()
                if isinstance(v, (int, float)) and any(
                    tok in key_l for tok in ("usd", "cost", "price", "rate", "savings", "spend", "delta")
                ):
                    allowed.add(round(float(v), 2))
                elif isinstance(v, str):
                    for m in DOLLAR_AMOUNT_RE.finditer(v):
                        raw = _extract_amount(m)
                        if not raw:
                            continue
                        try:
                            allowed.add(round(float(raw.replace(",", "")), 2))
                        except ValueError:
                            pass
                else:
                    _walk(v)
        elif isinstance(obj, list):
            for item in obj:
                _walk(item)

    _walk(evidence_bundle)
    return allowed
