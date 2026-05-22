# backend/app/api/v1/tiering.py
from datetime import datetime
from fastapi import APIRouter, HTTPException, Depends
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.models.vendor import Vendor
from app.models.asset import Asset
from app.models.vendor_tier_assignment import VendorTierAssignment
from app.services.tiering import determine_tier
from app.schemas.tiering import TieringRequest, TieringResponse


router = APIRouter(prefix="/vendors", tags=["tiering"])


@router.post("/{vendor_id}/re-evaluate-tier", response_model=TieringResponse)
def re_evaluate_tier(
    vendor_id: int,
    request: TieringRequest,
    db: Session = Depends(get_db),
):
    """Re-evaluate vendor risk tier based on current criticality and asset classification."""
    vendor = db.query(Vendor).filter(Vendor.id == vendor_id).first()
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")

    asset = None
    if request.asset_id:
        asset = db.query(Asset).filter(Asset.id == request.asset_id).first()
        if not asset:
            raise HTTPException(status_code=404, detail="Asset not found")

    tier = determine_tier(vendor, asset)

    # Record the assignment
    assignment = VendorTierAssignment(
        vendor_id=vendor_id,
        asset_id=request.asset_id,
        tier=tier,
        determined_by=request.determined_by,
        notes=request.notes,
        evaluated_at=datetime.utcnow(),
    )
    db.add(assignment)
    db.commit()
    db.refresh(assignment)

    return TieringResponse(
        vendor_id=vendor_id,
        tier=tier,
        determined_by=request.determined_by,
        evaluated_at=assignment.evaluated_at,
    )
