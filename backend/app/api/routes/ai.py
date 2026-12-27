from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.ai.assistant_service import AiService
from app.core.database import get_db
from app.core.security import get_current_user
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
def explain_finding(
    payload: ExplainFindingRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AiService = Depends(get_ai_service),
) -> FindingExplanation:
    return ai_service.explain_finding(
        db=db,
        user=current_user,
        finding_id=payload.findingId,
    )


@router.post("/assistant", response_model=AssistantAnswer)
def ask_assistant(
    payload: AskAssistantRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AiService = Depends(get_ai_service),
) -> AssistantAnswer:
    return ai_service.ask_assistant(
        db=db,
        user=current_user,
        question=payload.question,
        context=payload.context,
    )
