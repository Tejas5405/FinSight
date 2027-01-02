from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.ai.assistant_service import AiService
from app.core.config import get_settings
from app.core.database import get_db
from app.core.rate_limit import limiter
from app.core.security import get_current_user
from app.core.usage_caps import consume_user_quota
from app.models.tables import User
from app.schemas.finsight import (
    AskAssistantRequest,
    AssistantAnswer,
    ExplainFindingRequest,
    FindingExplanation,
)

router = APIRouter(prefix="/api/ai", tags=["ai"])

_ai_service = AiService()


def get_ai_service() -> AiService:
    return _ai_service


@router.post("/explain", response_model=FindingExplanation)
@limiter.limit("15/minute")
def explain_finding(
    request: Request,
    response: Response,
    payload: ExplainFindingRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AiService = Depends(get_ai_service),
) -> FindingExplanation:
    _ = (request, response)
    settings = get_settings()
    consume_user_quota(
        user_id=str(current_user.id),
        bucket="ai",
        per_minute=settings.ai_per_minute_cap,
        daily=settings.ai_daily_cap,
        minute_message="AI rate limit exceeded. Retry in a minute.",
        daily_message="Daily AI usage cap reached. Try again tomorrow.",
    )
    return ai_service.explain_finding(
        db=db,
        user=current_user,
        finding_id=payload.findingId,
    )


@router.post("/assistant", response_model=AssistantAnswer)
@limiter.limit("15/minute")
def ask_assistant(
    request: Request,
    response: Response,
    payload: AskAssistantRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AiService = Depends(get_ai_service),
) -> AssistantAnswer:
    _ = (request, response)
    settings = get_settings()
    consume_user_quota(
        user_id=str(current_user.id),
        bucket="ai",
        per_minute=settings.ai_per_minute_cap,
        daily=settings.ai_daily_cap,
        minute_message="AI rate limit exceeded. Retry in a minute.",
        daily_message="Daily AI usage cap reached. Try again tomorrow.",
    )
    return ai_service.ask_assistant(
        db=db,
        user=current_user,
        question=payload.question,
        context=payload.context,
    )

