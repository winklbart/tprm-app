# tests/api/test_tiering_endpoints.py
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.models.vendor import Vendor
from app.models.asset import Asset


client = TestClient(app)


def test_re_evaluate_tier_success(db_session):
    """Test successful tier re-evaluation."""
    vendor = Vendor(name="Test", criticality="High", status="Active", category="Software_Vendor")
    asset = Asset(vendor_id=1, name="Asset", type="Software", data_classification="Confidential")
    db_session.add(vendor)
    db_session.flush()
    asset.vendor_id = vendor.id
    db_session.add(asset)
    db_session.commit()

    response = client.post(
        f"/api/v1/vendors/{vendor.id}/re-evaluate-tier",
        json={"vendor_id": vendor.id, "asset_id": asset.id, "determined_by": "api"}
    )
    assert response.status_code == 200
    data = response.json()
    assert data["tier"] == 4  # High + Confidential = Tier 4
    assert data["determined_by"] == "api"


def test_re_evaluate_tier_vendor_not_found():
    """Test 404 when vendor not found."""
    response = client.post(
        "/api/v1/vendors/999/re-evaluate-tier",
        json={"vendor_id": 999, "determined_by": "api"}
    )
    assert response.status_code == 404
