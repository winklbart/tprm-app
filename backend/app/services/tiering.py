import yaml
from pathlib import Path
from app.models.vendor import Vendor
from app.models.asset import Asset


def load_tiering_matrix():
    """Load tiering matrix from config/tiering-matrix.yaml."""
    config_path = Path(__file__).parent.parent.parent.parent / "config" / "tiering-matrix.yaml"
    with open(config_path, "r") as f:
        config = yaml.safe_load(f)
    return config["tiers"]


def determine_tier(vendor: Vendor, asset: Asset | None) -> int:
    """
    Determine vendor risk tier (1-4) based on vendor criticality and asset data classification.

    Args:
        vendor: Vendor instance
        asset: Asset instance (optional; if None, use conservative Restricted classification)

    Returns:
        Tier (1-4)
    """
    matrix = load_tiering_matrix()

    criticality = vendor.criticality
    # If no asset provided, use Restricted as conservative default
    classification = asset.data_classification if asset else "Restricted"

    tier = matrix.get(criticality, {}).get(classification)
    if tier is None:
        raise ValueError(f"Unknown criticality '{criticality}' or classification '{classification}'")

    return tier
