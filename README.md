# Speakly

Tutor de inglês por voz com interface minimalista e foco em conversação fluida e natural.

## Arquitetura Atual (Marco 4)

O Speakly opera em arquitetura monorepo moderna, modular e 100% local:

- **Frontend (`frontend/`):** React 19, TypeScript e Vite.
  - **Conversa Hands-free Contínua:** Após a professora terminar de falar, o app volta a ouvir o aluno sozinho, sem necessidade de clicar no botão a cada turno.
  - **Barge-in com Limiar Anti-eco:** O Silero VAD monitora a fala do aluno mesmo durante a reprodução da voz da professora. Ao detectar voz firme por mais de ~320-380ms, interrompe o áudio na hora, aborta a geração do LLM e capta a nova fala.
  - **Histórico Consistente e Truncado:** Na interrupção por barge-in, o histórico da conversa grava apenas as frases que a professora realmente chegou a pronunciar (anotadas com `… [interrupted]`), mantendo o contexto do LLM consistente com o que o aluno ouviu.
  - **Pré-síntese de Frases em Background:** Enquanto uma frase toca, a próxima já é enviada para sintetização no Kokoro, eliminando pausas entre frases.
  - **Medidor de Latência (Debug):** Painel discreto que divide e exibe cada etapa:
    $$\text{VAD End} \xrightarrow{\text{STT}} \text{Whisper End} \xrightarrow{\text{TTFT}} \text{1º Token} \xrightarrow{\text{Frase}} \text{1ª Frase} \xrightarrow{\text{TTS}} \text{1º Áudio Playback}$$
    Mostra os tempos da última rodada e a média móvel das rodadas.
  - **Captura Anti-eco:** `echoCancellation: true`, `noiseSuppression: true` e `autoGainControl: true` ativados no microfone.
- **Backend (`backend/`):** Python (FastAPI + httpx + faster-whisper + kokoro-onnx + ctranslate2).
  - **TTS Local com Kokoro v1.0:** Modelo oficial `kokoro-v1.0.onnx` + `voices-v1.0.bin` com warm-up automático na inicialização da API (elimina cold latency da 1ª frase).
  - **Cache LRU de frases curtas:** Cumprimentos e frases curtas armazenadas em memória RAM para retorno instantâneo (< 5ms).
  - **STT Local em GPU:** faster-whisper (`large-v3-turbo` ou `medium`) executando na GPU NVIDIA RTX 5060 Ti (CUDA 12.8 / cuDNN 9) em `float16`.
  - **Fallback automático para CPU:** Em caso de ausência ou falha de GPU, utiliza modelo `small` com quantização `int8`.
  - **Anti-alucinação:** Filtro VAD embutido (`vad_filter=True`), descarte de silêncio/ruído via `no_speech_prob` e idioma fixado em inglês.
  - **Word Timestamps:** Retorno de timestamps de início/fim e probabilidade de confiança para cada palavra (base para treino de pronúncia).
  - **Proxy LLM assíncrono:** Repasse de SSE streaming para Ollama, LM Studio ou OpenAI eliminando problemas de CORS.
- **Scripts de inicialização:** `run.ps1` e `run.bat` para checagem de dependências, download automático de modelos Kokoro v1.0 e Silero VAD, e inicialização de backend e frontend em um clique.

---

## Como Rodar (Windows)

### Opção 1: Script de um clique (Recomendado)

No PowerShell:
```powershell
.\run.ps1
```
Ou dê dois cliques no arquivo `run.bat`.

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
npm test          # Executa testes unitários (parser, VAD, state machine, barge-in history)
npm run lint      # Valida sintaxe com oxlint
npm run build     # Valida compilação TypeScript e gera bundle Vite
```

---

## Roadmap

- [x] **Marco 1:** Estrutura base Vite + React + TypeScript + Backend FastAPI (proxy LLM, scripts Windows, paridade total com o MVP).
- [x] **Marco 2:** STT local com faster-whisper (`large-v3-turbo` em GPU float16 com fallback para CPU `small` em int8) + Silero VAD no frontend + silêncio adaptativo + Web Speech mantido com debounce.
- [x] **Marco 3:** Kokoro TTS integrado localmente ao backend com seleção de vozes e velocidade, streaming por frase, cache LRU de memória e fallback suave para voz do navegador.
- [x] **Marco 4:** Conversa natural: hands-free contínuo, barge-in com limiar anti-eco, histórico truncado consistente, pré-síntese de frases e medidor de latência TTFT.
- [ ] **Marco 5:** Treino de pronúncia com destaque de confiança por palavra do Whisper.
- [ ] **Marco 6:** Memória do aluno com SQLite (erros recorrentes) e SRS adaptativo.
- [ ] **Marco 7:** RAG local para materiais via embeddings locais (Ollama).
- [ ] **Marco 8:** Testes ponta a ponta, tratamento de erros amigável e empacotamento.
