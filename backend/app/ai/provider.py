from dataclasses import dataclass
import json
from typing import Protocol, TypeVar

from google import genai
from google.genai import errors as genai_errors
from google.genai import types as genai_types
from pydantic import BaseModel, ValidationError

from app.core.config import Settings

T = TypeVar("T", bound=BaseModel)


class AiProviderError(RuntimeError):
    """Base error for outbound AI provider calls."""


class AiRateLimitError(AiProviderError):
    """Raised when the upstream AI provider returns a 429 rate-limit error."""


class AiTimeoutError(AiProviderError):
    """Raised when the AI provider call exceeds timeout."""


class AiInvalidResponseError(AiProviderError):
    """Raised when the AI model emits invalid JSON or fails schema validation."""


@dataclass(frozen=True)
class AiGenerationResult:
    data: BaseModel
    model: str


class AiProvider(Protocol):
    @property
    def model_name(self) -> str: ...

    def generate_structured(
        self,
        *,
        system_instruction: str,
        prompt: str,
        schema_cls: type[T],
    ) -> tuple[T, str]: ...


class NullAiProvider:
    """Used when AI_PROVIDER='none' or AI_API_KEY is unconfigured."""

    def __init__(self, model: str = "deterministic-fallback") -> None:
        self._model = model

    @property
    def model_name(self) -> str:
        return self._model

    def generate_structured(
        self,
        *,
        system_instruction: str,
        prompt: str,
        schema_cls: type[T],
    ) -> tuple[T, str]:
        _ = (system_instruction, prompt, schema_cls)
        raise AiProviderError("AI provider is not configured (missing AI_API_KEY or AI_PROVIDER=none).")


class GeminiAiProvider:
    """Server-side Google Gemini provider using google-genai SDK."""

    def __init__(
        self,
        *,
        api_key: str,
        model: str = "gemini-2.5-flash",
        timeout_seconds: float = 20.0,
    ) -> None:
        self._api_key = api_key
        self._model = model
        self._timeout_seconds = timeout_seconds

    @property
    def model_name(self) -> str:
        return self._model

    def generate_structured(
        self,
        *,
        system_instruction: str,
        prompt: str,
        schema_cls: type[T],
    ) -> tuple[T, str]:
        if not self._api_key.strip():
            raise AiProviderError("AI_API_KEY is not configured.")

        client = genai.Client(
            api_key=self._api_key,
            http_options=genai_types.HttpOptions(
                timeout=int(self._timeout_seconds * 1000),
                headers={"User-Agent": "aistudio-build"},
            ),
        )
        config = genai_types.GenerateContentConfig(
            system_instruction=system_instruction,
            response_mime_type="application/json",
            response_schema=schema_cls,
            temperature=0.1,
        )

        try:
            response = client.models.generate_content(
                model=self._model,
                contents=prompt,
                config=config,
            )
        except TimeoutError as exc:
            raise AiTimeoutError("AI explanation request timed out.") from exc
        except genai_errors.APIError as exc:
            code = getattr(exc, "code", None)
            msg = str(exc)
            if code == 429 or "RESOURCE_EXHAUSTED" in msg or "429" in msg:
                raise AiRateLimitError("AI provider rate limit exceeded (429).") from exc
            if "timeout" in msg.lower():
                raise AiTimeoutError("AI provider request timed out.") from exc
            raise AiProviderError(f"AI provider error ({code or 'APIError'}).") from exc
        except Exception as exc:
            if "timeout" in str(exc).lower():
                raise AiTimeoutError("AI provider request timed out.") from exc
            raise AiProviderError("Failed invoking AI provider.") from exc

        raw_text = (getattr(response, "text", None) or "").strip()
        if not raw_text:
            raise AiInvalidResponseError("AI provider returned an empty response.")

        try:
            parsed = json.loads(raw_text)
            validated = schema_cls.model_validate(parsed)
        except (json.JSONDecodeError, ValidationError) as exc:
            raise AiInvalidResponseError("AI model output failed strict schema validation.") from exc

        return validated, self._model


def build_ai_provider(settings: Settings) -> AiProvider:
    if settings.ai_provider == "none" or not settings.ai_api_key.strip():
        return NullAiProvider(model=settings.ai_model or "deterministic-fallback")
    if settings.ai_provider == "gemini":
        return GeminiAiProvider(
            api_key=settings.ai_api_key,
            model=settings.ai_model or "gemini-2.5-flash",
        )
    return NullAiProvider()
