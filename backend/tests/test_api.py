from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_check():
    response = client.get("/api/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["service"] == "speakly-backend"


def test_chat_completions_invalid_json():
    response = client.post(
        "/api/llm/chat/completions",
        content="not-json",
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 400


def test_models_endpoint_connection_error_handled():
    # Calling an unreachable endpoint should return 502 Bad Gateway with helpful message
    response = client.get(
        "/api/llm/models",
        headers={"x-base-url": "http://127.0.0.1:59999/v1"},
    )
    assert response.status_code == 502
    assert "Falha ao listar modelos" in response.json()["detail"]
