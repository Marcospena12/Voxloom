from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.routers import llm, stt

app = FastAPI(title="Speakly Backend API", version="0.3.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(llm.router)
app.include_router(stt.router)


@app.get("/api/health")
async def health_check():
    return {"status": "ok", "service": "speakly-backend"}
