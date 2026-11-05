# Speakly

Tutor de inglês por voz com interface minimalista e foco em conversação fluida e natural.

## Arquitetura Atual (Marco 3)

O Speakly opera em arquitetura monorepo moderna, modular e 100% local:

- **Frontend (`frontend/`):** React 19, TypeScript e Vite.
  - **Fila de reprodução por frase com Kokoro:** A professora começa a falar assim que a primeira oração é gerada pelo LLM, com baixa latência e fallback automático para o navegador se houver lentidão.
  - **Silero VAD (`@ricky0123/vad-web` + `onnxruntime-web`):** Detecção de atividade de voz no navegador com modelo ONNX local (sem dependência de CDN/nuvem).
  - **Silêncio adaptativo:** Janela base de silêncio (~800ms) estendida automaticamente (~1500ms) quando a frase parecer incompleta (conectivos, preposições ou hesitação).
  - **Web Speech API mantida:** Com debounce adaptativo para juntar falas cortadas caso o navegador finalize a fala prematuramente.
- **Backend (`backend/`):** Python (FastAPI + httpx + faster-whisper + kokoro-onnx + ctranslate2).
  - **TTS Local com Kokoro ONNX:** Síntese de voz neural de alta qualidade (`kokoro-v0_19.onnx` + `voices-v1.0.bin`) rodando localmente sem conflitos de DLL com o Whisper.
  - **Cache LRU de frases curtas:** Frases frequentes, cumprimentos e dicas curtas são cacheados em memória para resposta instantânea (< 5ms).
  - **STT Local em GPU:** faster-whisper (`large-v3-turbo` ou `medium`) executando na GPU NVIDIA RTX 5060 Ti (CUDA 12.8 / cuDNN 9) em `float16`.
  - **Fallback automático para CPU:** Em caso de ausência ou falha de GPU, utiliza modelo `small` com quantização `int8`.
  - **Anti-alucinação:** Filtro VAD embutido (`vad_filter=True`), descarte de silêncio/ruído via `no_speech_prob` e idioma fixado em inglês (com opção de auto-detect).
  - **Word Timestamps:** Retorno de timestamps de início/fim e probabilidade de confiança para cada palavra (base para treino de pronúncia).
  - **Proxy LLM assíncrono:** Repasse de SSE streaming para Ollama, LM Studio ou OpenAI eliminando problemas de CORS.
- **Scripts de inicialização:** `run.ps1` e `run.bat` para checagem de dependências, download automático de modelos Kokoro e Silero VAD, e inicialização de backend e frontend em um clique.

---

## Como Rodar (Windows)

### Opção 1: Script de um clique (Recomendado)

No PowerShell:
```powershell
.\run.ps1
```
Ou dê dois cliques no arquivo `run.bat`.

O script irá:
1. Criar e configurar o ambiente virtual `.venv`.
2. Instalar dependências Python (FastAPI, faster-whisper, kokoro-onnx, soundfile, espeakng-loader, cuDNN 9, cuBLAS 12).
3. Baixar os modelos do Kokoro (`kokoro-v0_19.onnx` e `voices-v1.0.bin`) caso ainda não existam.
4. Instalar dependências Node no frontend e copiar os assets do Silero VAD.
5. Iniciar a API FastAPI em `http://127.0.0.1:8000`.
6. Iniciar o servidor Vite em `http://localhost:5173`.

Acesse `http://localhost:5173`. O STT Local (faster-whisper) e TTS Local (Kokoro) são os padrões.

---

### Opção 2: Manual

**1. Backend:**
```powershell
uv venv .venv
uv pip install -r backend\requirements.txt --python .venv\Scripts\python.exe
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload
```

**2. Frontend:**
```powershell
cd frontend
npm install
npm run dev
```

---

## Testes e Validação de Código

### Backend (pytest)
```powershell
cd backend
..\.venv\Scripts\pytest.exe
```

### Frontend (vitest + build + lint)
```powershell
cd frontend
npm test          # Executa testes unitários (parser, VAD heuristic, TTS queue/cache)
npm run lint      # Valida sintaxe com oxlint
npm run build     # Valida compilação TypeScript e gera bundle Vite
```

---

## Configurações

### Voz da Professora (TTS)
- **Motor de voz:** `Kokoro TTS Local` (padrão, voz realista), `Navegador` (offline, gratuito) ou `API compatível com OpenAI`.
- **Voz Kokoro:** Seleção de vozes (ex: `af_heart` recomendada, `af_bella`, `af_nicole`, `am_adam`, `bf_emma`...).
- **Velocidade:** Slider de velocidade de fala de 0.6x a 1.6x.

### Reconhecimento de Voz (STT)
- **Motor de STT:** `Local (Silero VAD + faster-whisper)` ou `Navegador (Web Speech API)`.
- **Modelo Whisper:** `large-v3-turbo` (padrão GPU ~1.5 GB VRAM), `medium` (~2.5 GB VRAM) ou `small` (CPU int8).
- **Idioma:** `English` (forçado para evitar alucinações em outras línguas) ou `Auto-detectar`.
- **Silêncio adaptativo:** Silêncio base (~800ms) e silêncio estendido (~1500ms).

---

## Roadmap

- [x] **Marco 1:** Estrutura base Vite + React + TypeScript + Backend FastAPI (proxy LLM, scripts Windows, paridade total com o MVP).
- [x] **Marco 2:** STT local com faster-whisper (`large-v3-turbo` em GPU float16 com fallback para CPU `small` em int8) + Silero VAD no frontend + silêncio adaptativo + Web Speech mantido com debounce.
- [x] **Marco 3:** Kokoro TTS integrado localmente ao backend com seleção de vozes e velocidade, streaming por frase, cache LRU de memória e fallback suave para voz do navegador.
- [ ] **Marco 4:** Conversa natural: hands-free com barge-in, estados reativos e medidor de latência TTFT.
- [ ] **Marco 5:** Treino de pronúncia com destaque de confiança por palavra do Whisper.
- [ ] **Marco 6:** Memória do aluno com SQLite (erros recorrentes) e SRS adaptativo.
- [ ] **Marco 7:** RAG local para materiais via embeddings locais (Ollama).
- [ ] **Marco 8:** Testes ponta a ponta, tratamento de erros amigável e empacotamento.
