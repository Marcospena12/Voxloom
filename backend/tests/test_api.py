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


def test_stt_status_endpoint():
    response = client.get("/api/stt/status")
    assert response.status_code == 200
    data = response.json()
    assert "cuda_available" in data
    assert "active_device" in data
    assert "active_model" in data


def test_stt_transcribe_empty_file():
    response = client.post(
        "/api/stt/transcribe",
        files={"file": ("empty.wav", b"", "audio/wav")},
    )
    assert response.status_code == 400


def test_static_vad_files_served():
    response = client.get("/static/vad/silero_vad_v5.onnx")
    assert response.status_code == 200
    assert len(response.content) > 0


