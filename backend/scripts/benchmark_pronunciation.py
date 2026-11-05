import argparse
import io
import json
import math
import statistics
import subprocess
import sys
import time
from pathlib import Path


BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

import numpy as np
import onnxruntime as ort
import soundfile as sf

from app.services.tts import synthesize_speech


def load_vocab(path: Path) -> dict[int, str]:
    data = json.loads(path.read_text(encoding="utf-8"))
    return {int(key): value for key, value in data["id_to_phoneme"].items()}


def resample_linear(samples: np.ndarray, source_rate: int, target_rate: int) -> np.ndarray:
    if source_rate == target_rate:
        return samples.astype(np.float32)
    target_length = int(round(len(samples) * target_rate / source_rate))
    source_positions = np.linspace(0.0, 1.0, num=len(samples), endpoint=False)
    target_positions = np.linspace(0.0, 1.0, num=target_length, endpoint=False)
    return np.interp(target_positions, source_positions, samples).astype(np.float32)


def build_audio(phrase: str) -> tuple[np.ndarray, float]:
    wav_bytes, _ = synthesize_speech(phrase, voice="af_heart", speed=1.0)
    samples, sample_rate = sf.read(io.BytesIO(wav_bytes), dtype="float32")
    if samples.ndim > 1:
        samples = samples.mean(axis=1)
    mono = samples.astype(np.float32)
    audio = resample_linear(mono, sample_rate, 16000)
    duration = len(audio) / 16000
    return audio, duration


def decode_ctc(logits: np.ndarray, vocab: dict[int, str], blank_id: int = 0) -> tuple[list[str], float]:
    probabilities = logits.astype(np.float32)
    shifted = probabilities - probabilities.max(axis=-1, keepdims=True)
    exp = np.exp(shifted)
    softmax = exp / exp.sum(axis=-1, keepdims=True)
    ids = softmax.argmax(axis=-1)[0]
    confidence = float(softmax.max(axis=-1).mean())
    phones: list[str] = []
    previous = None
    for token_id in ids.tolist():
        if token_id != previous and token_id != blank_id:
            token = vocab.get(int(token_id), "")
            if token and not token.startswith("<") and token != "[PAD]":
                phones.append(token)
        previous = token_id
    return phones, confidence


def gpu_memory() -> str:
    try:
        result = subprocess.run(
            [
                "nvidia-smi",
                "--query-gpu=memory.used,memory.free",
                "--format=csv,noheader,nounits",
            ],
            capture_output=True,
            text=True,
            check=True,
        )
        return result.stdout.strip()
    except Exception as exc:
        return f"unavailable ({exc})"


def run_benchmark(model_path: Path, vocab_path: Path, phrase: str, repeats: int) -> dict:
    vocab = load_vocab(vocab_path)
    audio, duration = build_audio(phrase)
    normalized = (audio - float(audio.mean())) / math.sqrt(float(audio.var()) + 1e-7)
    input_values = normalized.reshape(1, -1).astype(np.float32)

    started = time.perf_counter()
    session = ort.InferenceSession(str(model_path), providers=["CPUExecutionProvider"])
    load_ms = (time.perf_counter() - started) * 1000

    input_name = session.get_inputs()[0].name
    output_name = session.get_outputs()[0].name

    session.run([output_name], {input_name: input_values})
    timings = []
    last_phones: list[str] = []
    last_confidence = 0.0
    for _ in range(repeats):
        started = time.perf_counter()
        logits = session.run([output_name], {input_name: input_values})[0]
        timings.append((time.perf_counter() - started) * 1000)
        last_phones, last_confidence = decode_ctc(logits, vocab)

    return {
        "model": str(model_path),
        "model_mb": round(model_path.stat().st_size / (1024 * 1024), 1),
        "phrase": phrase,
        "audio_seconds": round(duration, 2),
        "load_ms": round(load_ms, 1),
        "mean_ms": round(statistics.mean(timings), 1),
        "p95_ms": round(sorted(timings)[max(0, int(len(timings) * 0.95) - 1)], 1),
        "rtf": round(statistics.mean(timings) / 1000 / duration, 3),
        "phones": " ".join(last_phones),
        "confidence": round(last_confidence, 3),
        "gpu_memory": gpu_memory(),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--model",
        default=str(BACKEND_DIR / "models" / "pronunciation" / "model.fp32.onnx"),
    )
    parser.add_argument(
        "--vocab",
        default=str(BACKEND_DIR / "models" / "pronunciation" / "vocab.json"),
    )
    parser.add_argument(
        "--phrase",
        default="I think this ship is bigger than that sheep, and I worked with my car yesterday.",
    )
    parser.add_argument("--repeats", type=int, default=10)
    args = parser.parse_args()

    result = run_benchmark(Path(args.model), Path(args.vocab), args.phrase, args.repeats)
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
