# VoxLoom - Start Script (Windows PowerShell)
param(
    [switch]$SkipPronunciationModel
)

$ErrorActionPreference = "Stop"
$ProjectRoot = $PSScriptRoot

Write-Host "=== Iniciando VoxLoom ===" -ForegroundColor Cyan

# 1. Configurar Backend (.venv)
$VenvPython = Join-Path $ProjectRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $VenvPython)) {
    Write-Host "[1/3] Criando ambiente virtual Python (.venv)..." -ForegroundColor Yellow
    if (Get-Command uv -ErrorAction SilentlyContinue) {
        uv venv (Join-Path $ProjectRoot ".venv")
    } else {
        python -m venv (Join-Path $ProjectRoot ".venv")
    }
}

Write-Host "[1/3] Verificando dependências do backend..." -ForegroundColor Yellow
if (Get-Command uv -ErrorAction SilentlyContinue) {
    uv pip install -q -r (Join-Path $ProjectRoot "backend\requirements.txt") --python $VenvPython
} else {
    & $VenvPython -m pip install -q -r (Join-Path $ProjectRoot "backend\requirements.txt")
}

# 2. Configurar Frontend (node_modules)
$FrontendModules = Join-Path $ProjectRoot "frontend\node_modules"
if (-not (Test-Path $FrontendModules)) {
    Write-Host "[2/3] Instalando dependências do frontend..." -ForegroundColor Yellow
    Push-Location (Join-Path $ProjectRoot "frontend")
    npm install
    Pop-Location
} else {
    Write-Host "[2/3] Dependências do frontend OK." -ForegroundColor Green
}

# Garantir assets do Silero VAD / ONNX em backend/static/vad e frontend/public/vad
$VadBackendDir = Join-Path $ProjectRoot "backend\static\vad"
if (-not (Test-Path (Join-Path $VadBackendDir "silero_vad_v5.onnx"))) {
    Write-Host "[2/3] Copiando assets do Silero VAD para backend/static/vad..." -ForegroundColor Yellow
    New-Item -ItemType Directory -Path $VadBackendDir -Force | Out-Null
    Copy-Item (Join-Path $ProjectRoot "frontend\node_modules\@ricky0123\vad-web\dist\*.onnx") $VadBackendDir -Force -ErrorAction SilentlyContinue
    Copy-Item (Join-Path $ProjectRoot "frontend\node_modules\@ricky0123\vad-web\dist\vad.worklet.bundle.min.js") $VadBackendDir -Force -ErrorAction SilentlyContinue
    Copy-Item (Join-Path $ProjectRoot "frontend\node_modules\onnxruntime-web\dist\*.wasm") $VadBackendDir -Force -ErrorAction SilentlyContinue
    Copy-Item (Join-Path $ProjectRoot "frontend\node_modules\onnxruntime-web\dist\*.mjs") $VadBackendDir -Force -ErrorAction SilentlyContinue
}

# Garantir modelos do Kokoro TTS em backend/models/kokoro
$KokoroDir = Join-Path $ProjectRoot "backend\models\kokoro"
$KokoroModel = Join-Path $KokoroDir "kokoro-v1.0.onnx"
$KokoroVoices = Join-Path $KokoroDir "voices-v1.0.bin"

if (-not (Test-Path $KokoroModel) -or -not (Test-Path $KokoroVoices)) {
    Write-Host "[2/3] Baixando modelos do Kokoro TTS v1.0 (uma única vez)..." -ForegroundColor Yellow
    New-Item -ItemType Directory -Path $KokoroDir -Force | Out-Null
    if (-not (Test-Path $KokoroModel)) {
        Invoke-WebRequest -Uri "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx" -OutFile $KokoroModel
    }
    if (-not (Test-Path $KokoroVoices)) {
        Invoke-WebRequest -Uri "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin" -OutFile $KokoroVoices
    }
}

# Garantir modelo de pronúncia (lv-60 ONNX com fallback xlsr-53)
$SkipPronunciation = $SkipPronunciationModel -or ($env:SPEAKLY_SKIP_PRONUNCIATION_MODEL -eq "1")
if ($SkipPronunciation) {
    Write-Host "[2/3] Modelo de pronúncia ignorado (-SkipPronunciationModel)." -ForegroundColor Yellow
} else {
    $PronunciationLv60 = Join-Path $ProjectRoot "backend\models\pronunciation\model.lv60.fp32.onnx"
    $PronunciationFallback = Join-Path $ProjectRoot "backend\models\pronunciation\model.fp32.onnx"
    $PronunciationVocab = Join-Path $ProjectRoot "backend\models\pronunciation\vocab.json"
    if ((Test-Path $PronunciationLv60) -and (Test-Path $PronunciationVocab)) {
        Write-Host "[2/3] Modelo de pronúncia OK." -ForegroundColor Green
    } elseif ((Test-Path $PronunciationFallback) -and (Test-Path $PronunciationVocab)) {
        Write-Host "[2/3] Modelo de pronúncia fallback OK." -ForegroundColor Green
    } else {
        Write-Host "[2/3] Preparando modelo de pronúncia (pode baixar ~1.2 GB)..." -ForegroundColor Yellow
        & $VenvPython (Join-Path $ProjectRoot "backend\scripts\prepare_pronunciation_model.py")
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[2/3] Aviso: pronúncia fonética indisponível; a Camada 1 do Whisper continua ativa." -ForegroundColor Yellow
        }
    }
}

# 3. Subir Backend em segundo plano / nova janela
Write-Host "[3/3] Iniciando Backend FastAPI (http://127.0.0.1:8000)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$ProjectRoot'; Write-Host '--- VoxLoom Backend (Port 8000) ---' -ForegroundColor Cyan; & '$VenvPython' -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload"

Write-Host "Iniciando Frontend Vite (http://localhost:5173)..." -ForegroundColor Cyan
Push-Location (Join-Path $ProjectRoot "frontend")
npm run dev
Pop-Location
