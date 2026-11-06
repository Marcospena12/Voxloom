from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from app.routers import campaign, llm, pronunciation, stt, tts
from app.services.tts import warmup_kokoro


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Warmup TTS on startup
    warmup_kokoro()
    yield


app = FastAPI(title="Speakly Backend API", version="0.5.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

static_vad_dir = Path(__file__).resolve().parent.parent / "static" / "vad"
if static_vad_dir.exists():
    app.mount(
        "/static/vad",
        StaticFiles(directory=str(static_vad_dir)),
        name="static_vad",
    )

app.include_router(llm.router)
app.include_router(stt.router)
app.include_router(tts.router)
app.include_router(pronunciation.router)
app.include_router(campaign.router)


@app.get("/api/health")
async def health_check():
    return {"status": "ok", "service": "speakly-backend"}
