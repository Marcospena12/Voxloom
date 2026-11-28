import io
import logging
import re
import threading
from typing import Dict, List, Optional, Tuple

import numpy as np
import soundfile as sf

from app.services.espeak import phonemize_words

from .alignment import ExpectedWord, align_words, select_top_issues
from .memory import PronunciationMemory
from .phonemes import canonicalize_phone
from .recognizer import PhonemeRecognizer

logger = logging.getLogger("voxloom.pronunciation")

WORD_PATTERN = re.compile(r"[A-Za-z]+(?:['’][A-Za-z]+)?")
MAX_AUDIO_SECONDS = 20.0
MIN_AUDIO_SECONDS = 0.12
MIN_RMS = 0.001
MIN_CONFIDENCE = 0.20
MAX_WORDS = 40
VALID_SOURCES = {"conversation", "practice"}


class PronunciationService:
    def __init__(
        self,
        recognizer: Optional[PhonemeRecognizer] = None,
        memory: Optional[PronunciationMemory] = None,
    ):
        self.recognizer = recognizer or PhonemeRecognizer()
        self.memory = memory or PronunciationMemory()

    @staticmethod
    def decode_audio_bytes(audio_bytes: bytes) -> Tuple[np.ndarray, int]:
        audio, sample_rate = sf.read(
            io.BytesIO(audio_bytes), dtype="float32", always_2d=False
        )
        if isinstance(audio, np.ndarray) and audio.ndim > 1:
            audio = audio.mean(axis=1)
        return np.asarray(audio, dtype=np.float32).reshape(-1), int(sample_rate)

    def status(self) -> Dict[str, object]:
        status = self.recognizer.status()
        status.update(
            {
                "layer": "phoneme",
                "memoryCount": self.memory.summary()["total"],
                "maxAudioSeconds": MAX_AUDIO_SECONDS,
            }
        )
        return status

    def phonemize_text(
        self, text: str, lang: str = "en-us"
    ) -> Dict[str, object]:
        words = WORD_PATTERN.findall(text or "")
        if not words:
            return {"words": [], "lang": lang}

        try:
            phonemized = phonemize_words(words, lang=lang)
        except Exception:
            logger.exception("Falha ao fonemizar texto")
            return {"words": [], "lang": lang, "error": "phonemize_failed"}

        items: List[Dict[str, object]] = []
        for index, (word, raw_phones) in enumerate(zip(words, phonemized)):
            phones: List[str] = []
            for token in raw_phones:
                phones.extend(canonicalize_phone(token))
            items.append(
                {
                    "index": index,
                    "word": word,
                    "ipa": " ".join(phones),
                    "rawIpa": " ".join(raw_phones),
                }
            )
        return {"words": items, "lang": lang}

    @staticmethod
    def _unreliable(reason: str, confidence: float = 0.0) -> Dict[str, object]:
        return {
            "layer": 2,
            "reliable": False,
            "reason": reason,
            "overallScore": 0,
            "words": [],
            "issues": [],
            "heardIpa": "",
            "confidence": round(float(confidence), 3),
        }

    def assess(
        self,
        audio: np.ndarray,
        sample_rate: int,
        target_text: str,
        source: str = "conversation",
        record: bool = False,
    ) -> Dict[str, object]:
        source = source if source in VALID_SOURCES else "conversation"
        signal = np.asarray(audio, dtype=np.float32).reshape(-1)
        if signal.size == 0:
            return self._unreliable("empty_audio")

        peak = float(np.max(np.abs(signal))) if signal.size else 0.0
        normalized = signal / 32768.0 if peak > 1.0 else signal
        rms = float(np.sqrt(np.mean(normalized**2))) if normalized.size else 0.0
        if rms < MIN_RMS:
            return self._unreliable("silent_audio")

        max_samples = int(MAX_AUDIO_SECONDS * sample_rate)
        if max_samples > 0 and signal.size > max_samples:
            signal = signal[:max_samples]
        if signal.size < int(MIN_AUDIO_SECONDS * sample_rate):
            return self._unreliable("too_short")

        text = (target_text or "").strip()
        words = WORD_PATTERN.findall(text)[:MAX_WORDS]
        if not words:
            return self._unreliable("empty_target")

        try:
            phonemized = phonemize_words(words)
        except Exception:
            logger.exception("Falha ao fonemizar o texto alvo")
            return self._unreliable("phonemize_failed")

        expected_words: List[ExpectedWord] = []
        for index, (word, raw_phones) in enumerate(zip(words, phonemized)):
            phones: List[str] = []
            for token in raw_phones:
                phones.extend(canonicalize_phone(token))
            expected_words.append(
                ExpectedWord(index=index, word=word, phones=phones)
            )

        if not any(word.phones for word in expected_words):
            return self._unreliable("phonemize_failed")

        try:
            result = self.recognizer.transcribe(signal, sample_rate)
        except Exception:
            logger.exception("Falha ao transcrever fonemas")
            return self._unreliable("model_error")

        heard_phones: List[str] = []
        for token in result.get("phones", []):
            heard_phones.extend(canonicalize_phone(str(token)))

        confidence = float(result.get("confidence", 0.0))
        if not heard_phones:
            return self._unreliable("no_phonemes", confidence)
        if confidence < MIN_CONFIDENCE:
            return self._unreliable("low_confidence", confidence)

        alignment = align_words(expected_words, heard_phones)
        all_issues = alignment.issues
        max_issues = 2 if source == "conversation" else max(1, len(alignment.words))
        issues = select_top_issues(all_issues, max_issues)

        if record and all_issues:
            try:
                self.memory.record_issues(all_issues, source=source)
            except Exception:
                logger.exception("Falha ao registrar memória de pronúncia")

        return {
            "layer": 2,
            "reliable": True,
            "reason": None,
            "overallScore": alignment.overall_score,
            "words": [
                {
                    "index": word.index,
                    "word": word.word,
                    "score": word.score,
                    "expectedIpa": " ".join(word.expected_phones),
                    "heardIpa": " ".join(word.heard_phones),
                }
                for word in alignment.words
            ],
            "issues": issues,
            "heardIpa": " ".join(heard_phones),
            "confidence": round(confidence, 3),
            "model": self.recognizer.model_name,
            "duration": result.get("duration"),
            "source": source,
        }


_service_instance: Optional[PronunciationService] = None
_service_lock = threading.Lock()


def get_pronunciation_service() -> PronunciationService:
    global _service_instance
    if _service_instance is not None:
        return _service_instance
    with _service_lock:
        if _service_instance is None:
            _service_instance = PronunciationService()
        return _service_instance
