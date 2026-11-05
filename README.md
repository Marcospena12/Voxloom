# Speakly

Tutor de inglês por voz com interface minimalista e foco em conversação fluida e natural.

## Arquitetura (Marco 1)

O projeto evoluiu do MVP inicial em arquivo único para um monorepo modular:

- **Frontend (`frontend/`):** React 19, TypeScript e Vite. Interface limpa mantendo o visual original (Bricolage Grotesque, Orb reativo com animação de pulso, balões com badge `<fix>`, abas Praticar/Material/Configurações).
- **Backend (`backend/`):** Python (FastAPI + httpx). Atua como proxy assíncrono para streaming de SSE (`/api/llm/chat/completions`) e listagem de modelos (`/api/llm/models`), eliminando problemas de CORS com Ollama, LM Studio ou APIs compatíveis com OpenAI.
- **Scripts de inicialização:** `run.ps1` e `run.bat` para subir todo o ambiente no Windows com um único comando.

---

## Como Rodar (Windows)

### Opção 1: Script de um clique (Recomendado)

No PowerShell:
```powershell
.\run.ps1
```
Ou dê dois cliques no arquivo `run.bat`.

O script irá:
1. Criar o ambiente virtual `.venv` (usando `uv` ou `python -m venv`).
2. Instalar as dependências do backend.
3. Instalar as dependências do frontend (se necessário).
4. Subir a API FastAPI em `http://127.0.0.1:8000`.
5. Iniciar o servidor Vite em `http://localhost:5173`.

Abra `http://localhost:5173` no **Google Chrome** ou **Microsoft Edge** (necessário para a Web Speech API no Marco 1).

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
npm test          # Executa testes unitários (parser, split de sentenças, prompt)
npm run lint      # Valida sintaxe e boas práticas com oxlint
npm run build     # Valida compilação TypeScript e gera bundle Vite
```

---

## Provedores Suportados

1. **Ollama (local):**
   - Baixe um modelo: `ollama pull qwen3:8b` (ou `gemma3:12b`)
   - O proxy FastAPI repassa as chamadas para `http://localhost:11434/v1`, sem necessidade de liberar CORS manualmente.
2. **LM Studio (local):**
   - Inicie o servidor local na porta 1234.
3. **OpenAI / Provedor Customizado:**
   - Configure a URL base e a API key na aba **Configurações**.

---

## Voz da Professora (TTS)

- **Navegador (padrão no Marco 1):** Usa a SpeechSynthesis API nativa do sistema operacional (offline e gratuito).
- **API compatível com OpenAI (opcional):** Conecte a um servidor Kokoro local (ex: porta 8880) selecionando o motor "API" nas Configurações.

---

## Roadmap

- [x] **Marco 1:** Estrutura base Vite + React + TypeScript + Backend FastAPI (proxy LLM, scripts Windows, paridade total com o MVP).
- [ ] **Marco 2:** STT local com faster-whisper (GPU float16) + Silero VAD. Web Speech mantido como fallback.
- [ ] **Marco 3:** Kokoro TTS integrado localmente ao backend com seleção de vozes e velocidade.
- [ ] **Marco 4:** Conversa natural: hands-free com barge-in, estados reativos e medidor de latência TTFT.
- [ ] **Marco 5:** Treino de pronúncia com destaque de confiança por palavra do Whisper.
- [ ] **Marco 6:** Memória do aluno com SQLite (erros recorrentes) e SRS adaptativo.
- [ ] **Marco 7:** RAG local para materiais via embeddings locais (Ollama).
- [ ] **Marco 8:** Testes ponta a ponta, tratamento de erros amigável e empacotamento.
