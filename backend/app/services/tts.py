import io
import logging
import os
from pathlib import Path
import sys
import threading
from typing import Any, Dict, List, Optional
import numpy as np
import soundfile as sf

logger = logging.getLogger("speakly.tts")

# Setup espeak-ng on Windows
def setup_espeak_windows() -> bool:
    if sys.platform == "win32":
        try:
            import espeakng_loader
            from phonemizer.backend.espeak.wrapper import EspeakWrapper

            lib_path = str(espeakng_loader.get_library_path())
            data_path = str(espeakng_loader.get_data_path())
            if os.path.exists(lib_path):
                EspeakWrapper.set_library(lib_path)
            if os.path.exists(data_path):
                EspeakWrapper.set_data_path(data_path)
            return True
        except Exception as exc:
            logger.warning(f"Não foi possível inicializar espeakng_loader: {exc}")
            return False
    return True


setup_espeak_windows()

_kokoro_instance = None
_kokoro_lock = threading.Lock()

# LRU In-Memory Cache for Short Phrases (< 120 chars)
_tts_cache: Dict[str, bytes] = {}
_MAX_CACHE_ENTRIES = 128


def get_model_paths() -> tuple[Path, Path]:
    base_dir = Path(__file__).resolve().parent.parent.parent
    # Prioritize kokoro-v1.0.onnx, fallback to kokoro-v0_19.onnx if needed
    model_v1 = base_dir / "models" / "kokoro" / "kokoro-v1.0.onnx"
    model_legacy = base_dir / "models" / "kokoro" / "kokoro-v0_19.onnx"
    model_path = model_v1 if model_v1.exists() else model_legacy

    voices_path = base_dir / "models" / "kokoro" / "voices-v1.0.bin"
    return model_path, voices_path


def warmup_kokoro() -> None:
    """Pre-heats Kokoro and phonemizer during startup to avoid cold latency."""
    try:
        logger.info("Executando warm-up do Kokoro TTS...")
        synthesize_speech("Hello", voice="af_heart", speed=1.0)
        logger.info("Warm-up do Kokoro concluído com sucesso.")
    except Exception as exc:
        logger.warning(f"Falha durante warm-up do Kokoro: {exc}")


def get_kokoro():
    global _kokoro_instance
    if _kokoro_instance is not None:
        return _kokoro_instance

    with _kokoro_lock:
        if _kokoro_instance is not None:
            return _kokoro_instance

        model_path, voices_path = get_model_paths()
        if not model_path.exists() or not voices_path.exists():
            raise FileNotFoundError(
                f"Modelos do Kokoro não encontrados em {model_path.parent}. Execute o download pelo run.ps1."
            )

        import kokoro_onnx

        logger.info(f"Carregando Kokoro ONNX de {model_path}...")
        _kokoro_instance = kokoro_onnx.Kokoro(str(model_path), str(voices_path))
        return _kokoro_instance


def list_available_voices() -> List[str]:
    try:
        kokoro = get_kokoro()
        return kokoro.get_voices()
    except Exception:
        # Fallback list of popular Kokoro voices
        return [
            "af_heart",
            "af_bella",
            "af_nicole",
            "af_sarah",
            "af_sky",
            "am_adam",
            "am_michael",
            "bf_emma",
            "bf_isabella",
            "bm_george",
            "bm_lewis",
        ]


def synthesize_speech(
    text: str,
    voice: str = "af_heart",
    speed: float = 1.0,
    lang: str = "en-us",
) -> tuple[bytes, bool]:
    """
    Synthesizes speech audio using Kokoro ONNX.
    Returns (wav_bytes, was_cached).
    """
    cleaned_text = text.strip()
    if not cleaned_text:
        raise ValueError("Texto vazio para síntese de fala.")

    cache_key = f"{voice}_{speed:.2f}_{cleaned_text.lower()}"
    if len(cleaned_text) <= 120 and cache_key in _tts_cache:
        return _tts_cache[cache_key], True

    kokoro = get_kokoro()

    # Generate samples (Float32Array at 24000 Hz)
    samples, sample_rate = kokoro.create(
        cleaned_text,
        voice=voice,
        speed=float(speed),
        lang=lang,
    )

    out_io = io.BytesIO()
    sf.write(out_io, samples, sample_rate, format="WAV", subtype="PCM_16")
    wav_bytes = out_io.getvalue()

    # Cache short phrases (e.g. greetings, common feedback, short sentences)
    if len(cleaned_text) <= 120:
        if len(_tts_cache) >= _MAX_CACHE_ENTRIES:
            # Drop oldest entry
            oldest_key = next(iter(_tts_cache))
            _tts_cache.pop(oldest_key, None)
        _tts_cache[cache_key] = wav_bytes

    return wav_bytes, False
