import io
import logging
import os
import sys
import tempfile
from typing import Any, Dict, List, Optional

logger = logging.getLogger("speakly.stt")

# Setup Windows CUDA DLL search directories if running on Windows
def setup_cuda_dll_paths() -> None:
    if sys.platform == "win32":
        venv_base = sys.prefix
        for sub in [
            r"Lib\site-packages\nvidia\cublas\bin",
            r"Lib\site-packages\nvidia\cudnn\bin",
        ]:
            dll_dir = os.path.join(venv_base, sub)
            if os.path.exists(dll_dir):
                try:
                    os.add_dll_directory(dll_dir)
                except Exception:
                    pass
                if dll_dir not in os.environ.get("PATH", ""):
                    os.environ["PATH"] = dll_dir + ";" + os.environ.get("PATH", "")


setup_cuda_dll_paths()

import ctranslate2
from faster_whisper import WhisperModel

_model_cache: Dict[str, WhisperModel] = {}
_current_device: str = "cpu"
_current_model_name: str = "small"


def is_cuda_available() -> bool:
    try:
        return ctranslate2.get_cuda_device_count() > 0
    except Exception:
        return False


def get_whisper_model(requested_model: str = "large-v3-turbo") -> tuple[WhisperModel, str, str]:
    """
    Returns a cached WhisperModel instance.
    Uses CUDA with float16 if available.
    Falls back to 'small' with int8 on CPU if CUDA is unavailable or fails.
    """
    global _current_device, _current_model_name

    has_cuda = is_cuda_available()
    device = "cuda" if has_cuda else "cpu"
    compute_type = "float16" if has_cuda else "int8"
    model_name = requested_model if has_cuda else "small"

    cache_key = f"{model_name}_{device}_{compute_type}"
    if cache_key in _model_cache:
        return _model_cache[cache_key], device, model_name

    try:
        logger.info(f"Loading Whisper model '{model_name}' on {device} ({compute_type})...")
        model = WhisperModel(model_name, device=device, compute_type=compute_type)
        _model_cache[cache_key] = model
        _current_device = device
        _current_model_name = model_name
        return model, device, model_name
    except Exception as exc:
        if device == "cuda":
            logger.warning(
                f"Failed to load Whisper on CUDA ({exc}). Falling back to 'small' on CPU (int8)..."
            )
            fallback_key = "small_cpu_int8"
            if fallback_key not in _model_cache:
                fallback_model = WhisperModel("small", device="cpu", compute_type="int8")
                _model_cache[fallback_key] = fallback_model
            _current_device = "cpu"
            _current_model_name = "small"
            return _model_cache[fallback_key], "cpu", "small"
        raise exc


def transcribe_audio_bytes(
    audio_bytes: bytes,
    model_name: str = "large-v3-turbo",
    language: Optional[str] = "en",
    auto_detect: bool = False,
    no_speech_threshold: float = 0.6,
) -> Dict[str, Any]:
    """
    Transcribes audio bytes with anti-hallucination filters, VAD filter,
    and returns word timestamps with confidence probabilities.
    """
    model, device, active_model_name = get_whisper_model(model_name)

    # Save to a temporary file for PyAV/faster-whisper decoding
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp.write(audio_bytes)
        tmp_path = tmp.name

    try:
        target_lang = None if auto_detect or not language else language.split("-")[0].lower()

        segments_iter, info = model.transcribe(
            tmp_path,
            language=target_lang,
            word_timestamps=True,
            vad_filter=True,
            vad_parameters=dict(min_silence_duration_ms=400),
            no_speech_threshold=no_speech_threshold,
            beam_size=1,
            condition_on_previous_text=False,
        )

        segments_list = []
        words_list = []
        full_text_parts = []
        overall_no_speech_prob = 0.0
        seg_count = 0

        for seg in segments_iter:
            # Anti-hallucination filter: ignore segment if no_speech_prob is too high
            if seg.no_speech_prob > no_speech_threshold:
                continue

            seg_text = seg.text.strip()
            if not seg_text:
                continue

            full_text_parts.append(seg_text)
            overall_no_speech_prob += seg.no_speech_prob
            seg_count += 1

            seg_words = []
            for w in seg.words or []:
                seg_words.append(
                    {
                        "word": w.word,
                        "start": round(w.start, 2),
                        "end": round(w.end, 2),
                        "probability": round(w.probability, 3),
                    }
                )
                words_list.append(seg_words[-1])

            segments_list.append(
                {
                    "id": seg.id,
                    "start": round(seg.start, 2),
                    "end": round(seg.end, 2),
                    "text": seg_text,
                    "no_speech_prob": round(seg.no_speech_prob, 3),
                    "words": seg_words,
                }
            )

        avg_no_speech_prob = round(overall_no_speech_prob / max(1, seg_count), 3)
        final_text = " ".join(full_text_parts).strip()

        return {
            "text": final_text,
            "language": info.language if info else (target_lang or "en"),
            "language_probability": round(info.language_probability, 3) if info else 1.0,
            "duration": round(info.duration, 2) if info else 0.0,
            "no_speech_prob": avg_no_speech_prob,
            "device": device,
            "model": active_model_name,
            "words": words_list,
            "segments": segments_list,
        }
    finally:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except Exception:
                pass


def get_stt_status() -> Dict[str, Any]:
    return {
        "cuda_available": is_cuda_available(),
        "active_device": _current_device,
        "active_model": _current_model_name,
    }
