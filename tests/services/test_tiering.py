import pytest
from app.models.vendor import Vendor, VendorCriticality
from app.models.asset import Asset, DataClassification
from app.services.tiering import determine_tier, load_tiering_matrix


def test_load_tiering_matrix():
    """Test that tiering matrix loads from config."""
    matrix = load_tiering_matrix()
    assert "Low" in matrix
    assert "Critical" in matrix
    assert matrix["Low"]["Public"] == 1
    assert matrix["Critical"]["Restricted"] == 4


def test_determine_tier_low_vendor_public_data(db_session):
    """Test Low criticality + Public data = Tier 1."""
    vendor = Vendor(name="Test", criticality="Low", status="Active", category="Software Vendor")
    asset = Asset(vendor_id=1, name="Asset", type="Software", data_classification="Public")
    db_session.add(vendor)
    db_session.flush()
    asset.vendor_id = vendor.id
    db_session.add(asset)
    db_session.commit()

    tier = determine_tier(vendor, asset)
    assert tier == 1


def test_determine_tier_medium_vendor_confidential_data(db_session):
    """Test Medium criticality + Confidential data = Tier 3."""
    vendor = Vendor(name="Test", criticality="Medium", status="Active", category="Software Vendor")
    asset = Asset(vendor_id=1, name="Asset", type="Software", data_classification="Confidential")
    db_session.add(vendor)
    db_session.flush()
    asset.vendor_id = vendor.id
    db_session.add(asset)
    db_session.commit()

    tier = determine_tier(vendor, asset)
    assert tier == 3


def test_determine_tier_critical_vendor_restricted_data(db_session):
    """Test Critical criticality + Restricted data = Tier 4."""
    vendor = Vendor(name="Test", criticality="Critical", status="Active", category="Software Vendor")
    asset = Asset(vendor_id=1, name="Asset", type="Software", data_classification="Restricted")
    db_session.add(vendor)
    db_session.flush()
    asset.vendor_id = vendor.id
    db_session.add(asset)
    db_session.commit()

    tier = determine_tier(vendor, asset)
    assert tier == 4


def test_determine_tier_all_combinations(db_session):
    """Test all 16 criticality × classification combinations."""
    criticalities = ["Low", "Medium", "High", "Critical"]
    classifications = ["Public", "Internal", "Confidential", "Restricted"]

    for idx, criticality in enumerate(criticalities):
        for idx2, classification in enumerate(classifications):
            vendor = Vendor(
                name=f"Test-{criticality}-{classification}",
                criticality=criticality,
                status="Active",
                category="Software Vendor"
            )
            asset = Asset(
                vendor_id=1 + idx * 4 + idx2,
                name="Asset",
                type="Software",
                data_classification=classification
            )
            db_session.add(vendor)
            db_session.flush()
            asset.vendor_id = vendor.id
            db_session.add(asset)
            db_session.commit()

            tier = determine_tier(vendor, asset)
            assert 1 <= tier <= 4, f"Invalid tier {tier} for {criticality}/{classification}"


def test_determine_tier_no_asset(db_session):
    """Test tier determination with vendor only (no asset)."""
    vendor = Vendor(name="Test", criticality="High", status="Active", category="Software Vendor")
    db_session.add(vendor)
    db_session.commit()

    # Without asset, should use conservative default (Restricted)
    tier = determine_tier(vendor, None)
    assert tier == 4  # High criticality + default Restricted = Tier 4
