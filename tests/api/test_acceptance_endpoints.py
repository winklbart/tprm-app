# tests/api/test_acceptance_endpoints.py
import pytest
from datetime import datetime
from unittest.mock import Mock, patch, MagicMock
from fastapi.testclient import TestClient
from app.main import app
from app.core.database import get_db


@pytest.fixture
def client():
    """Create a test client with mocked database."""
    return TestClient(app)


def test_evaluate_acceptance_pass(client):
    """Test acceptance evaluation with passing OSINT score."""
    mock_assessment = Mock()
    mock_assessment.id = 1

    now = datetime.utcnow()
    mock_acceptance = Mock()
    mock_acceptance.id = 1
    mock_acceptance.result = "pass"
    mock_acceptance.matched_rules = None
    mock_acceptance.evaluated_at = now

    def override_get_db():
        db = Mock()
        db.query.return_value.filter.return_value.first.return_value = mock_assessment
        db.add.return_value = None
        db.commit.return_value = None
        db.refresh.return_value = None
        yield db

    app.dependency_overrides[get_db] = override_get_db

    with patch("app.api.v1.acceptance.evaluate_acceptance") as mock_eval:
        mock_eval.return_value = "pass"
        with patch("app.api.v1.acceptance.AssessmentAcceptance") as mock_acceptance_model:
            mock_acceptance_model.return_value = mock_acceptance

            response = client.post(
                "/api/v1/assessments/1/evaluate-acceptance",
                json={
                    "assessment_id": 1,
                    "osint_score": 75,
                    "kev_match": False,
                    "sanction_match": False,
                    "tier": 2,
                }
            )

    app.dependency_overrides.clear()
    assert response.status_code == 200
    data = response.json()
    assert data["result"] == "pass"


def test_evaluate_acceptance_reject_kev(client):
    """Test acceptance evaluation with KEV match."""
    mock_assessment = Mock()
    mock_assessment.id = 2

    now = datetime.utcnow()
    mock_acceptance = Mock()
    mock_acceptance.id = 2
    mock_acceptance.result = "reject"
    mock_acceptance.matched_rules = None
    mock_acceptance.evaluated_at = now

    def override_get_db():
        db = Mock()
        db.query.return_value.filter.return_value.first.return_value = mock_assessment
        db.add.return_value = None
        db.commit.return_value = None
        db.refresh.return_value = None
        yield db

    app.dependency_overrides[get_db] = override_get_db

    with patch("app.api.v1.acceptance.evaluate_acceptance") as mock_eval:
        mock_eval.return_value = "reject"
        with patch("app.api.v1.acceptance.AssessmentAcceptance") as mock_acceptance_model:
            mock_acceptance_model.return_value = mock_acceptance

            response = client.post(
                "/api/v1/assessments/2/evaluate-acceptance",
                json={
                    "assessment_id": 2,
                    "osint_score": 80,
                    "kev_match": True,
                    "sanction_match": False,
                    "tier": 2,
                }
            )

    app.dependency_overrides.clear()
    assert response.status_code == 200
    data = response.json()
    assert data["result"] == "reject"


def test_evaluate_acceptance_assessment_not_found(client):
    """Test 404 when assessment not found."""
    def override_get_db():
        db = Mock()
        db.query.return_value.filter.return_value.first.return_value = None
        yield db

    app.dependency_overrides[get_db] = override_get_db

    response = client.post(
        "/api/v1/assessments/999/evaluate-acceptance",
        json={
            "assessment_id": 999,
            "osint_score": 50,
            "kev_match": False,
            "sanction_match": False,
        }
    )

    app.dependency_overrides.clear()
    assert response.status_code == 404
