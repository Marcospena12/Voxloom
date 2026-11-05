from typing import Optional
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from app.services.stt import get_stt_status, transcribe_audio_bytes

router = APIRouter(prefix="/api/stt", tags=["stt"])


@router.get("/status")
async def stt_status():
    return get_stt_status()


@router.post("/transcribe")
async def transcribe(
    file: UploadFile = File(...),
    model: str = Form("large-v3-turbo"),
    language: Optional[str] = Form("en"),
    auto_detect: bool = Form(False),
    no_speech_threshold: float = Form(0.6),
):
    try:
        audio_bytes = await file.read()
        if not audio_bytes:
            raise HTTPException(status_code=400, detail="Arquivo de áudio vazio.")

        result = transcribe_audio_bytes(
            audio_bytes=audio_bytes,
            model_name=model,
            language=language,
            auto_detect=auto_detect,
            no_speech_threshold=no_speech_threshold,
        )
        return result
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=500, detail=f"Erro durante a transcrição: {str(exc)}"
        )
