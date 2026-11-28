from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_check():
    response = client.get("/api/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["service"] == "voxloom-backend"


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


def test_tts_voices_list():
    response = client.get("/api/tts/voices")
    assert response.status_code == 200
    data = response.json()
    assert "voices" in data
    assert "af_heart" in data["voices"]


def test_tts_speak_endpoint_and_cache():
    # Synthesize a short phrase
    payload = {
        "text": "Hello!",
        "voice": "af_heart",
        "speed": 1.0,
        "lang": "en-us"
    }
    response1 = client.post("/api/tts/speak", json=payload)
    assert response1.status_code == 200
    assert response1.headers["content-type"] == "audio/wav"
    assert len(response1.content) > 0

    # Second call should be served from memory cache (X-TTS-Cached: true)
    response2 = client.post("/api/tts/speak", json=payload)
    assert response2.status_code == 200
    assert response2.headers.get("x-tts-cached") == "true"
    assert response2.content == response1.content



