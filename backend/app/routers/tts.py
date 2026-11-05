from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field
from app.services.tts import list_available_voices, synthesize_speech

router = APIRouter(prefix="/api/tts", tags=["tts"])


class SpeakRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)
    voice: str = Field(default="af_heart")
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    lang: str = Field(default="en-us")


@router.get("/voices")
async def get_voices():
    voices = list_available_voices()
    return {"voices": voices, "default": "af_heart"}


@router.post("/speak")
async def speak(payload: SpeakRequest):
    try:
        wav_bytes, was_cached = synthesize_speech(
            text=payload.text,
            voice=payload.voice,
            speed=payload.speed,
            lang=payload.lang,
        )
        return Response(
            content=wav_bytes,
            media_type="audio/wav",
            headers={
                "X-TTS-Cached": "true" if was_cached else "false",
                "Cache-Control": "public, max-age=3600" if was_cached else "no-cache",
            },
        )
    except Exception as exc:
        raise HTTPException(
            status_code=500, detail=f"Erro na síntese Kokoro TTS: {str(exc)}"
        )
