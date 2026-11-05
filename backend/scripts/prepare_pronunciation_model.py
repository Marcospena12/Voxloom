import argparse
import json
import os
from pathlib import Path
import sys

BACKEND_DIR = Path(__file__).resolve().parent.parent
MODEL_DIR = BACKEND_DIR / "models" / "pronunciation"
LV60_PATH = MODEL_DIR / "model.lv60.fp32.onnx"
FALLBACK_PATH = MODEL_DIR / "model.fp32.onnx"
VOCAB_PATH = MODEL_DIR / "vocab.json"

MODEL_ID = "facebook/wav2vec2-lv-60-espeak-cv-ft"
FALLBACK_BASE_URL = (
    "https://huggingface.co/iwillsolvehardestproblem/"
    "wav2vec2-xlsr-53-espeak-cv-ft-onnx/resolve/main"
)
FALLBACK_MODEL_URL = f"{FALLBACK_BASE_URL}/model.fp32.onnx"
VOCAB_URL = f"{FALLBACK_BASE_URL}/vocab.json"
MIN_MODEL_BYTES = 500 * 1024 * 1024


def download_file(url: str, destination: Path, force: bool = False) -> None:
    if destination.exists() and destination.stat().st_size > 0 and not force:
        print(f"Já existe: {destination.name}")
        return

    import httpx

    destination.parent.mkdir(parents=True, exist_ok=True)
    temp_path = destination.with_name(destination.name + ".part")
    temp_path.unlink(missing_ok=True)

    print(f"Baixando {url}")
    try:
        with httpx.stream(
            "GET", url, follow_redirects=True, timeout=httpx.Timeout(600.0)
        ) as response:
            response.raise_for_status()
            total = int(response.headers.get("content-length", "0") or 0)
            downloaded = 0
            next_report = 0
            with temp_path.open("wb") as handle:
                for chunk in response.iter_bytes(chunk_size=1024 * 1024):
                    if not chunk:
                        continue
                    handle.write(chunk)
                    downloaded += len(chunk)
                    if downloaded >= next_report:
                        if total:
                            percent = downloaded * 100 / total
                            print(
                                f"  {downloaded / (1024 * 1024):.1f} MB "
                                f"({percent:.1f}%)",
                                flush=True,
                            )
                        else:
                            print(
                                f"  {downloaded / (1024 * 1024):.1f} MB",
                                flush=True,
                            )
                        next_report = downloaded + 100 * 1024 * 1024
        os.replace(temp_path, destination)
    except Exception:
        temp_path.unlink(missing_ok=True)
        raise

    print(f"Salvo em {destination} ({destination.stat().st_size / (1024 * 1024):.1f} MB)")


def export_lv60(force: bool = False) -> None:
    if LV60_PATH.exists() and LV60_PATH.stat().st_size >= MIN_MODEL_BYTES and not force:
        print(f"Já existe: {LV60_PATH.name}")
        return

    import torch
    from transformers import Wav2Vec2ForCTC, Wav2Vec2Processor

    print(f"Carregando {MODEL_ID}...")
    processor = Wav2Vec2Processor.from_pretrained(MODEL_ID)
    model = Wav2Vec2ForCTC.from_pretrained(MODEL_ID)
    model.eval()
    model.config.return_dict = True
    if hasattr(model.config, "use_return_dict"):
        model.config.use_return_dict = True

    class LogitsOnly(torch.nn.Module):
        def __init__(self, inner):
            super().__init__()
            self.inner = inner

        def forward(self, input_values):
            output = self.inner(input_values)
            return output.logits if hasattr(output, "logits") else output[0]

    wrapper = LogitsOnly(model)
    dummy = torch.zeros(1, 32000, dtype=torch.float32)

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    temp_model = LV60_PATH.with_name(LV60_PATH.name + ".part")
    temp_model.unlink(missing_ok=True)

    print("Exportando para ONNX (pode levar alguns minutos)...")
    try:
        with torch.no_grad():
            torch.onnx.export(
                wrapper,
                (dummy,),
                str(temp_model),
                input_names=["input_values"],
                output_names=["logits"],
                dynamic_axes={
                    "input_values": {0: "batch", 1: "sequence"},
                    "logits": {0: "batch", 1: "sequence"},
                },
                opset_version=17,
                do_constant_folding=True,
                dynamo=False,
            )
        if temp_model.stat().st_size < MIN_MODEL_BYTES:
            raise RuntimeError("Arquivo ONNX gerado é menor que o esperado")
        os.replace(temp_model, LV60_PATH)
    except Exception:
        temp_model.unlink(missing_ok=True)
        raise

    vocab = processor.tokenizer.get_vocab()
    id_to_phoneme = {str(index): token for token, index in vocab.items()}
    payload = {"id_to_phoneme": id_to_phoneme, "phoneme_to_id": vocab}
    temp_vocab = VOCAB_PATH.with_name(VOCAB_PATH.name + ".part")
    try:
        temp_vocab.write_text(
            json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        os.replace(temp_vocab, VOCAB_PATH)
    except Exception:
        temp_vocab.unlink(missing_ok=True)
        raise

    print(
        f"Modelo lv-60 exportado: {LV60_PATH} "
        f"({LV60_PATH.stat().st_size / (1024 * 1024):.1f} MB)"
    )


def download_fallback(force: bool = False) -> None:
    print("Baixando modelo público xlsr-53 como fallback...")
    download_file(FALLBACK_MODEL_URL, FALLBACK_PATH, force=force)
    download_file(VOCAB_URL, VOCAB_PATH, force=False)


def prepare(force: bool = False, fallback_only: bool = False) -> None:
    MODEL_DIR.mkdir(parents=True, exist_ok=True)

    if fallback_only:
        download_fallback(force=force)
        return

    if LV60_PATH.exists() and LV60_PATH.stat().st_size >= MIN_MODEL_BYTES and not force:
        if not VOCAB_PATH.exists():
            download_file(VOCAB_URL, VOCAB_PATH, force=False)
        print("Modelo de pronúncia já preparado.")
        return

    try:
        export_lv60(force=force)
        return
    except Exception as exc:
        print(f"Não foi possível exportar o lv-60: {exc}", file=sys.stderr)
        print(
            "Instale backend/requirements-pronunciation.txt e tente novamente, "
            "ou use o fallback público.",
            file=sys.stderr,
        )

    if LV60_PATH.exists() and LV60_PATH.stat().st_size >= MIN_MODEL_BYTES:
        download_file(VOCAB_URL, VOCAB_PATH, force=False)
        print("Mantendo o lv-60 já existente.")
        return

    download_fallback(force=force)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--fallback-only", action="store_true")
    args = parser.parse_args()
    prepare(force=args.force, fallback_only=args.fallback_only)


if __name__ == "__main__":
    main()
