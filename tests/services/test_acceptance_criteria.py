# tests/services/test_acceptance_criteria.py
import pytest
from app.services.acceptance_criteria import evaluate_acceptance, load_acceptance_rules


def test_load_acceptance_rules():
    """Test that acceptance rules load from config."""
    rules = load_acceptance_rules()
    assert len(rules) > 0
    assert any(r["id"] == "kev_automatic_reject" for r in rules)
    assert any(r["id"] == "default_review" for r in rules)


def test_evaluate_acceptance_kev_match():
    """Test KEV match → automatic reject."""
    result = evaluate_acceptance(osint_score=80, kev_match=True, sanction_match=False, tier=2)
    assert result == "reject"


def test_evaluate_acceptance_sanction_match():
    """Test Sanction match → automatic reject."""
    result = evaluate_acceptance(osint_score=80, kev_match=False, sanction_match=True, tier=2)
    assert result == "reject"


def test_evaluate_acceptance_tier4_low_score():
    """Test Tier 4 with low OSINT score → review."""
    result = evaluate_acceptance(osint_score=40, kev_match=False, sanction_match=False, tier=4)
    assert result == "review"


def test_evaluate_acceptance_low_osint_score():
    """Test OSINT score < 40 → review."""
    result = evaluate_acceptance(osint_score=30, kev_match=False, sanction_match=False, tier=2)
    assert result == "review"


def test_evaluate_acceptance_good_osint_score():
    """Test OSINT score >= 70 → pass."""
    result = evaluate_acceptance(osint_score=75, kev_match=False, sanction_match=False, tier=2)
    assert result == "pass"


def test_evaluate_acceptance_default_review():
    """Test default case (50 < score < 70) → review."""
    result = evaluate_acceptance(osint_score=60, kev_match=False, sanction_match=False, tier=2)
    assert result == "review"


def test_evaluate_acceptance_rule_ordering():
    """Test that KEV/Sanction rules are evaluated before score rules."""
    # KEV + high score should still reject (KEV rule comes first)
    result = evaluate_acceptance(osint_score=90, kev_match=True, sanction_match=False, tier=1)
    assert result == "reject"
