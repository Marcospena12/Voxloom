import io
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient

from app.main import app
from app.services.pronunciation.alignment import ExpectedWord, align_words
from app.services.pronunciation.memory import PronunciationMemory
from app.services.pronunciation.phonemes import canonicalize_phone, canonicalize_phones
from app.services.pronunciation.service import PronunciationService
from app.services.pronunciation import service as service_module


class FakeRecognizer:
    model_name = "fake.onnx"

    def __init__(self, phones=None, confidence=0.9):
        self.phones = phones or ["t", "ɪ", "ŋ", "k"]
        self.confidence = confidence

    def status(self):
        return {
            "available": True,
            "model": self.model_name,
            "error": None,
            "sampleRate": 16000,
            "vramMb": 0,
        }

    def transcribe(self, audio, sample_rate=16000):
        return {
            "phones": list(self.phones),
            "confidence": self.confidence,
            "duration": len(audio) / sample_rate,
            "samples": len(audio),
        }


def issue_categories(word, phones, heard):
    result = align_words([ExpectedWord(0, word, phones)], heard)
    return result.words[0].score, [issue["category"] for issue in result.issues]


def test_canonicalize_multi_character_phonemes():
    tokens = ["tʃ", "dʒ", "ɑːɹ", "ɔːɹ", "eɪ", "aɪ", "oʊ", "ɚ", "ɝ", "ɾ", "ɡ", "ᵻ"]
    assert canonicalize_phones(tokens) == [
        "t",
        "ʃ",
        "d",
        "ʒ",
        "ɑː",
        "ɹ",
        "ɔː",
        "ɹ",
        "e",
        "ɪ",
        "a",
        "ɪ",
        "o",
        "ʊ",
        "ə",
        "ɹ",
        "ɜː",
        "ɹ",
        "t",
        "g",
        "ɪ",
    ]


def test_canonicalize_length_is_preserved():
    assert canonicalize_phone("iː") == ["iː"]
    assert canonicalize_phone("ɪ") == ["ɪ"]
    assert canonicalize_phone("ɑːɹ") == ["ɑː", "ɹ"]


@pytest.mark.parametrize(
    "word,expected,heard,score,category",
    [
        ("think", ["θ", "ɪ", "ŋ", "k"], ["t", "ɪ", "ŋ", "k"], 75, "th_voiceless"),
        ("this", ["ð", "ɪ", "s"], ["d", "ɪ", "s"], 67, "th_voiced"),
        ("dog", ["d", "ɑː", "g"], ["d", "ɑː", "g", "i"], 67, "epenthetic_vowel"),
        ("worked", ["w", "ɜː", "k", "t"], ["w", "ɜ", "k"], 50, "ed_ending"),
        ("ship", ["ʃ", "ɪ", "p"], ["ʃ", "iː", "p"], 67, "ship_sheep"),
        ("house", ["h", "a", "ʊ", "s"], ["a", "ʊ", "s"], 75, "h_initial"),
        ("car", ["k", "ɑː", "ɹ"], ["k", "ɑː"], 67, "final_r"),
    ],
)
def test_issue_detection(word, expected, heard, score, category):
    actual_score, categories = issue_categories(word, expected, heard)
    assert actual_score == score
    assert categories == [category]


def test_ed_ending_tip_for_voiced_word():
    result = align_words(
        [ExpectedWord(0, "played", ["p", "l", "e", "ɪ", "d"])],
        ["p", "l", "e", "ɪ", "d", "ɪ"],
    )
    assert result.issues[0]["category"] == "ed_ending"
    assert "/d/" in result.issues[0]["tip"]


def test_epenthesis_between_words_is_attributed_to_previous_word():
    expected = [
        ExpectedWord(0, "dog", ["d", "ɑː", "g"]),
        ExpectedWord(1, "is", ["ɪ", "z"]),
    ]
    result = align_words(expected, ["d", "ɑː", "g", "i", "ɪ", "z"])
    assert result.issues[0]["wordIndex"] == 0
    assert result.issues[0]["category"] == "epenthetic_vowel"


def test_memory_records_and_aggregates(tmp_path):
    path = tmp_path / "memory.json"
    memory = PronunciationMemory(path)
    issue = {
        "word": "think",
        "category": "th_voiceless",
        "score": 50,
        "heardIpa": "t ɪ ŋ k",
    }
    memory.record_issues([issue], source="practice")
    memory.record_issues([{**issue, "score": 100, "heardIpa": "θ ɪ ŋ k"}], source="conversation")

    summary = memory.summary()
    assert summary["total"] == 1
    entry = summary["entries"][0]
    assert entry["count"] == 2
    assert entry["avg_score"] == 75.0
    assert entry["last_source"] == "conversation"
    assert len(entry["examples"]) == 2

    reloaded = PronunciationMemory(path)
    assert reloaded.summary()["entries"][0]["count"] == 2

    memory.clear()
    assert memory.summary()["total"] == 0


def test_service_uses_recognizer_and_reports_issue(tmp_path):
    service = PronunciationService(
        recognizer=FakeRecognizer(),
        memory=PronunciationMemory(tmp_path / "memory.json"),
    )
    audio = np.ones(16000, dtype=np.float32) * 0.1
    result = service.assess(audio, 16000, "think", source="practice")
    assert result["reliable"] is True
    assert result["overallScore"] == 75
    assert result["issues"][0]["category"] == "th_voiceless"
    assert result["words"][0]["score"] == 75


def test_service_rejects_silence(tmp_path):
    service = PronunciationService(
        recognizer=FakeRecognizer(),
        memory=PronunciationMemory(tmp_path / "memory.json"),
    )
    result = service.assess(np.zeros(16000, dtype=np.float32), 16000, "think")
    assert result["reliable"] is False
    assert result["reason"] == "silent_audio"


def test_service_rejects_low_confidence(tmp_path):
    service = PronunciationService(
        recognizer=FakeRecognizer(confidence=0.05),
        memory=PronunciationMemory(tmp_path / "memory.json"),
    )
    result = service.assess(
        np.ones(16000, dtype=np.float32) * 0.1, 16000, "think"
    )
    assert result["reliable"] is False
    assert result["reason"] == "low_confidence"


@pytest.fixture
def api_client(tmp_path, monkeypatch):
    service = PronunciationService(
        recognizer=FakeRecognizer(),
        memory=PronunciationMemory(tmp_path / "memory.json"),
    )
    monkeypatch.setattr(service_module, "_service_instance", service)
    return TestClient(app)


def test_drills_endpoint(api_client):
    response = api_client.get("/api/pronunciation/drills")
    assert response.status_code == 200
    groups = response.json()["groups"]
    assert groups
    assert any(group["focus"] == "th_voiceless" for group in groups)


def test_phonemize_endpoint(api_client):
    response = api_client.post(
        "/api/pronunciation/phonemize", json={"text": "think car"}
    )
    assert response.status_code == 200
    words = response.json()["words"]
    assert len(words) == 2
    assert "θ" in words[0]["ipa"]
    assert "ɹ" in words[1]["ipa"]


def test_assess_endpoint_records_memory(api_client):
    buffer = io.BytesIO()
    sf.write(
        buffer,
        np.ones(16000, dtype=np.float32) * 0.1,
        16000,
        format="WAV",
        subtype="PCM_16",
    )
    response = api_client.post(
        "/api/pronunciation/assess",
        files={"file": ("test.wav", buffer.getvalue(), "audio/wav")},
        data={"target_text": "think", "source": "practice", "record": "true"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["reliable"] is True
    assert data["issues"][0]["category"] == "th_voiceless"

    memory = api_client.get("/api/pronunciation/memory").json()
    assert memory["total"] == 1
    assert memory["entries"][0]["word"] == "think"

    cleared = api_client.delete("/api/pronunciation/memory").json()
    assert cleared["cleared"] is True
    assert cleared["total"] == 0


def test_assess_empty_upload(api_client):
    response = api_client.post(
        "/api/pronunciation/assess",
        files={"file": ("empty.wav", b"", "audio/wav")},
        data={"target_text": "think"},
    )
    assert response.status_code == 400
