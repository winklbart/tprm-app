# backend/app/services/acceptance_criteria.py
import yaml
from pathlib import Path
from typing import Literal


def load_acceptance_rules():
    """Load acceptance criteria rules from config/acceptance-criteria.yaml."""
    config_path = Path(__file__).parent.parent.parent.parent / "config" / "acceptance-criteria.yaml"
    with open(config_path, "r") as f:
        config = yaml.safe_load(f)
    return config["rules"]


def _evaluate_condition(condition: str, osint_score: float, kev_match: bool, sanction_match: bool, tier: int | None) -> bool:
    """
    Evaluate a condition string against given inputs.

    Supported operators: ==, !=, <, >, <=, >=, and, or, true
    """
    # Build a safe evaluation context
    context = {
        "osint_score": osint_score,
        "kev_match": kev_match,
        "sanction_match": sanction_match,
        "tier": tier,
        "true": True,
        "false": False,
    }

    try:
        return eval(condition, {"__builtins__": {}}, context)
    except Exception as e:
        # Log and default to False if condition fails
        print(f"Error evaluating condition '{condition}': {e}")
        return False


def evaluate_acceptance(
    osint_score: float,
    kev_match: bool,
    sanction_match: bool,
    tier: int | None = None,
) -> Literal["pass", "review", "reject"]:
    """
    Evaluate assessment acceptance based on OSINT findings and risk signals.

    Args:
        osint_score: OSINT overall score (0-100)
        kev_match: Whether vendor matches Known Exploited Vulnerabilities
        sanction_match: Whether vendor matches sanctions list
        tier: Optional vendor risk tier (1-4)

    Returns:
        "pass" | "review" | "reject"
    """
    rules = load_acceptance_rules()

    for rule in rules:
        rule_id = rule["id"]
        condition = rule["condition"]

        if _evaluate_condition(condition, osint_score, kev_match, sanction_match, tier):
            return rule["result"]

    # Fallback (should not reach if default_review rule exists)
    return "review"
