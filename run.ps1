# Speakly - Start Script (Windows PowerShell)
$ErrorActionPreference = "Stop"
$ProjectRoot = $PSScriptRoot

Write-Host "=== Iniciando Speakly ===" -ForegroundColor Cyan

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

# Garantir assets do Silero VAD / ONNX em frontend/public/vad
$VadPublicDir = Join-Path $ProjectRoot "frontend\public\vad"
if (-not (Test-Path (Join-Path $VadPublicDir "silero_vad_v5.onnx"))) {
    Write-Host "[2/3] Copiando assets do Silero VAD para public/vad..." -ForegroundColor Yellow
    New-Item -ItemType Directory -Path $VadPublicDir -Force | Out-Null
    Copy-Item (Join-Path $ProjectRoot "frontend\node_modules\@ricky0123\vad-web\dist\*.onnx") $VadPublicDir -Force -ErrorAction SilentlyContinue
    Copy-Item (Join-Path $ProjectRoot "frontend\node_modules\@ricky0123\vad-web\dist\vad.worklet.bundle.min.js") $VadPublicDir -Force -ErrorAction SilentlyContinue
    Copy-Item (Join-Path $ProjectRoot "frontend\node_modules\onnxruntime-web\dist\ort-wasm-simd-threaded.wasm") $VadPublicDir -Force -ErrorAction SilentlyContinue
    Copy-Item (Join-Path $ProjectRoot "frontend\node_modules\onnxruntime-web\dist\ort-wasm-simd-threaded.mjs") $VadPublicDir -Force -ErrorAction SilentlyContinue
}

# 3. Subir Backend em segundo plano / nova janela
Write-Host "[3/3] Iniciando Backend FastAPI (http://127.0.0.1:8000)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$ProjectRoot'; Write-Host '--- Speakly Backend (Port 8000) ---' -ForegroundColor Cyan; & '$VenvPython' -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload"

Write-Host "Iniciando Frontend Vite (http://localhost:5173)..." -ForegroundColor Cyan
Push-Location (Join-Path $ProjectRoot "frontend")
npm run dev
Pop-Location
