# backend/app/api/v1/acceptance.py
from datetime import datetime
from fastapi import APIRouter, HTTPException, Depends
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.models.assessment import Assessment
from app.models.assessment_acceptance import AssessmentAcceptance
from app.services.acceptance_criteria import evaluate_acceptance
from app.schemas.acceptance import AcceptanceRequest, AcceptanceResponse


router = APIRouter(prefix="/assessments", tags=["acceptance"])


@router.post("/{assessment_id}/evaluate-acceptance", response_model=AcceptanceResponse)
def evaluate_assessment_acceptance(
    assessment_id: int,
    request: AcceptanceRequest,
    db: Session = Depends(get_db),
):
    """Evaluate whether a completed assessment meets acceptance criteria."""
    assessment = db.query(Assessment).filter(Assessment.id == assessment_id).first()
    if not assessment:
        raise HTTPException(status_code=404, detail="Assessment not found")

    result = evaluate_acceptance(
        osint_score=request.osint_score,
        kev_match=request.kev_match,
        sanction_match=request.sanction_match,
        tier=request.tier,
    )

    # Record the evaluation
    acceptance = AssessmentAcceptance(
        assessment_id=assessment_id,
        result=result,
        matched_rules=None,
        evaluated_at=datetime.utcnow(),
    )
    db.add(acceptance)
    db.commit()
    db.refresh(acceptance)

    return AcceptanceResponse(
        assessment_id=assessment_id,
        result=result,
        matched_rules=acceptance.matched_rules,
        evaluated_at=acceptance.evaluated_at,
    )
