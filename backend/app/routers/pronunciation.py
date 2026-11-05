from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from app.services.pronunciation.drills import drill_groups
from app.services.pronunciation.service import get_pronunciation_service

router = APIRouter(prefix="/api/pronunciation", tags=["pronunciation"])

MAX_UPLOAD_BYTES = 12 * 1024 * 1024


class PhonemizeRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)
    lang: str = Field(default="en-us")


@router.get("/status")
async def pronunciation_status():
    service = get_pronunciation_service()
    return await run_in_threadpool(service.status)


@router.post("/phonemize")
async def phonemize(payload: PhonemizeRequest):
    service = get_pronunciation_service()
    return await run_in_threadpool(service.phonemize_text, payload.text, payload.lang)


@router.post("/assess")
async def assess(
    file: UploadFile = File(...),
    target_text: str = Form(..., max_length=2000),
    source: str = Form("conversation"),
    record: bool = Form(False),
):
    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Áudio vazio.")
    if len(audio_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Áudio muito grande.")

    service = get_pronunciation_service()
    try:
        audio, sample_rate = service.decode_audio_bytes(audio_bytes)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Áudio inválido: {exc}")

    return await run_in_threadpool(
        service.assess,
        audio,
        sample_rate,
        target_text,
        source,
        record,
    )


@router.get("/memory")
async def get_memory():
    service = get_pronunciation_service()
    return await run_in_threadpool(service.memory.summary)


@router.delete("/memory")
async def clear_memory():
    service = get_pronunciation_service()
    await run_in_threadpool(service.memory.clear)
    summary = await run_in_threadpool(service.memory.summary)
    return {"cleared": True, **summary}


@router.get("/drills")
async def drills():
    return {"groups": drill_groups()}
