import json
import logging
import os
from pathlib import Path
import threading
from typing import Dict, List, Optional, Tuple

import numpy as np
import onnxruntime as ort

logger = logging.getLogger("voxloom.pronunciation.recognizer")

MODEL_DIR = Path(__file__).resolve().parents[3] / "models" / "pronunciation"
DEFAULT_MODEL_CANDIDATES = (
    MODEL_DIR / "model.lv60.fp32.onnx",
    MODEL_DIR / "model.fp32.onnx",
    MODEL_DIR / "model.onnx",
)
VOCAB_PATH = MODEL_DIR / "vocab.json"

SPECIAL_LABELS = {"<pad>", "<s>", "</s>", "<unk>", "[PAD]", "|", ""}


class PhonemeRecognizer:
    SAMPLE_RATE = 16000

    def __init__(
        self,
        model_path: Optional[Path] = None,
        vocab_path: Optional[Path] = None,
    ):
        self._model_path = Path(model_path) if model_path else None
        self._vocab_path = Path(vocab_path) if vocab_path else VOCAB_PATH
        self._session: Optional[ort.InferenceSession] = None
        self._input_name = "input_values"
        self._labels: List[str] = []
        self._blank_id = 0
        self._lock = threading.Lock()
        self._load_error: Optional[str] = None
        self._load_attempted = False

    def _resolve_model_path(self) -> Path:
        if self._model_path is not None:
            if self._model_path.exists():
                return self._model_path
            raise FileNotFoundError(f"Modelo de pronúncia não encontrado: {self._model_path}")
        for candidate in DEFAULT_MODEL_CANDIDATES:
            if candidate.exists():
                return candidate
        raise FileNotFoundError(
            "Modelo de pronúncia não encontrado em "
            f"{MODEL_DIR}. Rode o preparo do modelo no run.ps1."
        )

    def _load_vocab(self) -> None:
        if not self._vocab_path.exists():
            raise FileNotFoundError(f"Vocabulário não encontrado: {self._vocab_path}")
        data = json.loads(self._vocab_path.read_text(encoding="utf-8"))

        labels: List[str]
        if isinstance(data, list):
            labels = [str(item) for item in data]
        elif isinstance(data, dict) and "id_to_phoneme" in data:
            mapping = data["id_to_phoneme"]
            if not isinstance(mapping, dict):
                raise ValueError("id_to_phoneme inválido em vocab.json")
            labels = [""] * (max(int(key) for key in mapping) + 1)
            for key, value in mapping.items():
                labels[int(key)] = str(value)
        elif isinstance(data, dict):
            if "labels" in data and isinstance(data["labels"], list):
                labels = [str(item) for item in data["labels"]]
            else:
                numeric = {
                    str(token): int(index)
                    for token, index in data.items()
                    if isinstance(index, (int, float))
                }
                if not numeric:
                    raise ValueError("Formato de vocab.json não reconhecido")
                labels = [""] * (max(numeric.values()) + 1)
                for token, index in numeric.items():
                    labels[index] = token
        else:
            raise ValueError("Formato de vocab.json não reconhecido")

        self._labels = labels
        for index, label in enumerate(labels):
            if label in {"<pad>", "[PAD]", "<blank>", "<s>"}:
                self._blank_id = index
                break
        else:
            self._blank_id = 0

    def ensure_loaded(self) -> bool:
        if self._session is not None:
            return True
        with self._lock:
            if self._session is not None:
                return True
            if self._load_attempted:
                return False
            self._load_attempted = True
            try:
                model_path = self._resolve_model_path()
                self._load_vocab()

                options = ort.SessionOptions()
                options.intra_op_num_threads = min(4, os.cpu_count() or 4)
                options.inter_op_num_threads = 1
                options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
                options.graph_optimization_level = (
                    ort.GraphOptimizationLevel.ORT_ENABLE_ALL
                )

                self._session = ort.InferenceSession(
                    str(model_path),
                    sess_options=options,
                    providers=["CPUExecutionProvider"],
                )
                self._input_name = self._session.get_inputs()[0].name
                logger.info(
                    "Modelo de pronúncia carregado: %s (%s fonemas)",
                    model_path.name,
                    len(self._labels),
                )
                return True
            except Exception as exc:
                self._load_error = str(exc)
                logger.exception("Falha ao carregar modelo de pronúncia")
                return False

    @property
    def model_name(self) -> str:
        if self._model_path is not None:
            return self._model_path.name
        for candidate in DEFAULT_MODEL_CANDIDATES:
            if candidate.exists():
                return candidate.name
        return "indisponível"

    def status(self) -> Dict[str, object]:
        available = self.ensure_loaded()
        return {
            "available": available,
            "model": self.model_name,
            "error": self._load_error,
            "sampleRate": self.SAMPLE_RATE,
            "vramMb": 0,
        }

    def _prepare_audio(self, audio: np.ndarray, sample_rate: int) -> np.ndarray:
        signal = np.asarray(audio, dtype=np.float32).reshape(-1)
        if signal.size == 0:
            return signal
        peak = float(np.max(np.abs(signal)))
        if peak > 1.0:
            signal = signal / 32768.0
        if sample_rate == self.SAMPLE_RATE:
            return signal

        duration = signal.size / float(sample_rate)
        target_size = max(1, int(round(duration * self.SAMPLE_RATE)))
        old_times = np.arange(signal.size, dtype=np.float64) / float(sample_rate)
        new_times = np.arange(target_size, dtype=np.float64) / float(self.SAMPLE_RATE)
        return np.interp(new_times, old_times, signal).astype(np.float32)

    def _ctc_greedy(self, logits: np.ndarray) -> Tuple[List[str], float]:
        values = np.asarray(logits)
        if values.ndim == 3:
            values = values[0]
        if values.ndim != 2:
            raise ValueError(f"Saída inesperada do modelo: shape {values.shape}")

        vocab_size = len(self._labels)
        if values.shape[-1] != vocab_size:
            if values.shape[0] == vocab_size:
                values = values.T
            else:
                raise ValueError(
                    f"Vocab do modelo ({values.shape[-1]}) não bate com {vocab_size}"
                )

        max_logits = values.max(axis=-1, keepdims=True)
        exp_values = np.exp(values - max_logits)
        probabilities = exp_values / np.maximum(
            exp_values.sum(axis=-1, keepdims=True), 1e-12
        )

        ids = probabilities.argmax(axis=-1)
        phones: List[str] = []
        confidences: List[float] = []
        previous = None
        for frame_index, token_id in enumerate(ids):
            token_id = int(token_id)
            if token_id != previous and token_id != self._blank_id:
                label = self._labels[token_id].strip() if token_id < vocab_size else ""
                if label and label not in SPECIAL_LABELS:
                    phones.append(label)
                    confidences.append(float(probabilities[frame_index, token_id]))
            previous = token_id

        confidence = float(np.mean(confidences)) if confidences else 0.0
        return phones, confidence

    def transcribe(
        self, audio: np.ndarray, sample_rate: int = SAMPLE_RATE
    ) -> Dict[str, object]:
        if not self.ensure_loaded() or self._session is None:
            raise RuntimeError(self._load_error or "Modelo de pronúncia indisponível")

        signal = self._prepare_audio(audio, sample_rate)
        if signal.size == 0:
            return {
                "phones": [],
                "confidence": 0.0,
                "duration": 0.0,
                "samples": 0,
            }

        mean = float(signal.mean())
        variance = float(signal.var())
        normalized = (signal - mean) / np.sqrt(variance + 1e-7)
        feed = normalized.reshape(1, -1).astype(np.float32)

        with self._lock:
            outputs = self._session.run(None, {self._input_name: feed})

        phones, confidence = self._ctc_greedy(outputs[0])
        return {
            "phones": phones,
            "confidence": confidence,
            "duration": round(signal.size / self.SAMPLE_RATE, 3),
            "samples": int(signal.size),
        }
