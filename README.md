# VoxLoom

Tutor de inglês por voz com interface minimalista e foco em conversação fluida e natural.

## Versão 1.0

Esta é a primeira versão de lançamento: congela as funcionalidades já em funcionamento e introduz o sistema visual descrito em `DESIGN.md`. A v1 não inclui persistência de conversa após reload, pausa automática do microfone em aba oculta, migração da memória para SQLite/SRS nem configuração por variáveis de ambiente — esses itens estão listados em `CHANGELOG.md` como v1.1. O Marco 6 permanece como próximo marco funcional.

Para detalhes do frontend, veja [`frontend/README.md`](frontend/README.md).

## Arquitetura Atual

O VoxLoom é um monorepo local com frontend React e backend FastAPI.

### Frontend (`frontend/`)

- **Conversa Hands-free Contínua:** após a professora terminar de falar, o app volta a ouvir o aluno sozinho.
- **Barge-in com Limiar Anti-eco:** o Silero VAD monitora a fala mesmo durante a reprodução da voz da professora. Ao detectar voz firme por ~320–380 ms, interrompe o áudio, aborta o LLM e capta a nova fala.
- **Histórico Consistente e Truncado:** na interrupção por barge-in, o histórico grava apenas as frases que a professora realmente pronunciou.
- **Pré-síntese de Frases:** enquanto uma frase toca, a próxima já é enviada para o Kokoro.
- **Medidor de Latência (Debug):** separa VAD → STT → TTFT → primeira frase → primeiro áudio.
- **Captura Anti-eco:** `echoCancellation`, `noiseSuppression` e `autoGainControl` ativados no microfone.
- **Praticar Simplificada:** a tela de conversa tem apenas a escolha de tema (Conversa livre, Cotidiano, Viagem, Comida, Filmes e séries, Games e tecnologia, Trabalho, Planos de fim de semana). O nível CEFR e o perfil ficam em Configurações; o nível e o tema continuam alimentando o prompt da professora.
- **Log da Sessão:** botões para copiar ou exportar a conversa em Markdown, com modelo, nível, tema, latências, confiança do STT, pronúncia e interrupções.
- **Campanha de Gramática:** aba nova com fases → tarefas → perguntas.
  - A professora lê a pergunta, o aluno responde por voz (VAD + Whisper) ou por texto, e a transcrição fica editável antes do envio.
  - Um juiz LLM separado avalia apenas a gramática em JSON (`correct`, `on_topic`, `corrected`, `error_pt`), com temperatura baixa, JSON mode e `/no_think`.
  - Até 3 tentativas por pergunta; respostas fora do tema repetem a pergunta sem contar tentativa; JSON inválido é repetido uma vez e depois pede nova fala sem penalidade.
  - Erros vão para uma fila de revisão local, preparada para o SRS do Marco 6.
  - Fim da tarefa mostra acertos de primeira, estrelas (3★ com 7/8, 2★ com 5/8, 1★ por concluir) e lista de erros; a próxima tarefa/fase é desbloqueada em sequência.
  - Progresso em `localStorage` (`campaignProgress`); configuração opcional (desligada) para a primeira tentativa errada mostrar só a dica.
- **Pronúncia em Duas Camadas:**
  - **Camada 1 (Whisper):** palavras com baixa confiança ficam com sublinhado pontilhado discreto. O popover mostra IPA via eSpeak e permite ouvir a palavra isolada, sem interromper a professora.
  - **Camada 2 (Fonemas):** a mesma gravação é avaliada de forma assíncrona pelo modelo acústico. Quando o resultado chega, ele substitui a Camada 1 naquelas palavras e mostra pontuação, IPA esperado/ouvido e dicas em português. Falhas são silenciosas: a Camada 1 continua funcionando.
- **Aba Pronúncia:** frases curadas por foco (`TH`, `-ed`, `ship x sheep`, `H` inicial, `R` final, vogal epentética e geral). A professora fala via Kokoro, o aluno grava com VAD one-shot e recebe nota por palavra.
- **Configurações:** liga/desliga o feedback, escolhe o modo (`phoneme` ou `whisper`), mostra o status do modelo e permite limpar a memória de erros.
- **Visual v1:** tokens semânticos em `frontend/src/index.css`, orb com estados de voz, layout responsivo e modo claro/escuro documentados em `DESIGN.md`.

### Backend (`backend/`)

- **TTS Local com Kokoro v1.0:** `kokoro-v1.0.onnx` + `voices-v1.0.bin`, com warm-up automático e cache LRU para frases curtas.
- **STT Local em GPU:** faster-whisper (`large-v3-turbo` ou `medium`) em CUDA float16, com fallback para CPU `small` int8.
- **Word Timestamps:** o STT retorna timestamps e `probability` por palavra, base da Camada 1.
- **Anti-alucinação:** VAD embutido, descarte por `no_speech_prob` e idioma fixado em inglês.
- **Proxy LLM assíncrono:** SSE streaming para Ollama, LM Studio ou OpenAI, sem CORS.
- **Pronúncia Fonética (Camada 2):**
  - Modelo escolhido: `facebook/wav2vec2-lv-60-espeak-cv-ft` (Apache-2.0), exportado para ONNX fp32.
  - Execução em **ONNX Runtime CPU**, sem VRAM e sem conflito com Whisper/LLM. Benchmark local: ~488 ms por frase de 4,16 s (RTF 0,117); 0 MB de VRAM.
  - Fallback público: `iwillsolvehardestproblem/wav2vec2-xlsr-53-espeak-cv-ft-onnx` (`model.fp32.onnx`).
  - Fonemas esperados via eSpeak-ng; fonemas ouvidos via CTC; canonicalização de tokens multi-caractere e alinhamento de Levenshtein.
  - Detecção de padrões: `th_voiceless`, `th_voiced`, `epenthetic_vowel`, `ed_ending`, `ship_sheep`, `h_initial` e `final_r`.
  - Áudio máximo de 20 s; respostas de baixa confiança são descartadas para não gerar falso feedback.
- **Memória de Pronúncia:** `backend/data/pronunciation_memory.json` (schema v1, escrita atômica) registra palavra, categoria, contagem, última ocorrência, média de score e exemplos. Base para o Marco 6.
- **Conteúdo da Campanha:** arquivos versionados em `backend/data/campaign/phase-*.json`. O loader valida campos obrigatórios, 5 tarefas por fase (exceto fases `is_test`), 8 perguntas por tarefa e IDs únicos antes de servir a API.
- **API da Campanha:** `GET /api/campaign/phases` devolve fases, tarefas e perguntas já validados.

### Scripts

- `run.ps1` / `run.bat`: preparam dependências, assets do Silero VAD, Kokoro e modelo de pronúncia, e sobem backend + frontend.
- `backend/scripts/prepare_pronunciation_model.py`: exporta o lv-60 quando `torch`/`transformers` estão disponíveis; caso contrário, baixa o fallback xlsr-53.
- `backend/scripts/benchmark_pronunciation.py`: mede latência, RTF, confiança e VRAM do modelo ONNX.

---

## Como Rodar (Windows)

### Opção 1: Script de um clique (Recomendado)

```powershell
.\run.ps1
```

Ou dê dois cliques em `run.bat`.

Na primeira execução, o script baixa o Kokoro e tenta preparar o modelo de pronúncia. Se `torch`/`transformers` não estiverem instalados, ele baixa automaticamente o fallback xlsr-53 (~1,26 GB).

Para usar o modelo lv-60 (melhor precisão em `-ed` e `R` final), instale as dependências de preparação e exporte uma vez:

```powershell
uv pip install -r backend\requirements-pronunciation.txt --python .venv\Scripts\python.exe
.\.venv\Scripts\python.exe backend\scripts\prepare_pronunciation_model.py --force
```

Essas dependências são usadas **apenas na exportação**. O runtime usa `onnxruntime` CPU.

Para iniciar sem o modelo fonético (mantendo apenas a Camada 1 do Whisper):

```powershell
.\run.ps1 -SkipPronunciationModel
```

ou:

```powershell
$env:SPEAKLY_SKIP_PRONUNCIATION_MODEL="1"
.\run.ps1
```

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

## API de Pronúncia

- `GET /api/pronunciation/status` — disponibilidade, modelo, amostra, VRAM, memória.
- `POST /api/pronunciation/phonemize` — `{ "text": "think car" }` → IPA por palavra.
- `POST /api/pronunciation/assess` — multipart `file`, `target_text`, `source` (`conversation` | `practice`), `record`.
- `GET /api/pronunciation/memory` — padrões registrados.
- `DELETE /api/pronunciation/memory` — limpa a memória.
- `GET /api/pronunciation/drills` — grupos e frases da aba Pronúncia.

Exemplo de resposta de `/assess`:

```json
{
  "layer": 2,
  "reliable": true,
  "overallScore": 75,
  "words": [
    {
      "index": 1,
      "word": "think",
      "score": 75,
      "expectedIpa": "θ ɪ ŋ k",
      "heardIpa": "t ɪ ŋ k"
    }
  ],
  "issues": [
    {
      "category": "th_voiceless",
      "wordIndex": 1,
      "word": "think",
      "tip": "Língua entre os dentes e sopro: /θ/ em “think”, sem virar /t/ ou /s/.",
      "severity": "high",
      "score": 75
    }
  ]
}
```

---

## API e Conteúdo da Campanha

- `GET /api/campaign/phases` — retorna as fases, tarefas e perguntas validadas.
- O juiz não tem endpoint próprio: o frontend usa o proxy `POST /api/llm/chat/completions` em uma chamada separada, `temperature: 0.1`, `response_format: { "type": "json_object" }` e `/no_think` quando o provedor não é OpenAI.

Formato de uma fase (resumo):

```json
{
  "id": "phase-01",
  "title": "Fase 1 - Presente simples e verbo to be",
  "grammar": "Present simple + verb to be",
  "intro_pt": "Texto curto em português.",
  "tasks": [
    {
      "id": "task-01",
      "title": "Verbo to be: quem eu sou",
      "grammar": "Verb to be: am / is / are",
      "intro_pt": "Explicação curta em português.",
      "questions": [
        {
          "id": "q-p1-t1-01",
          "prompt": "Tell me your name and where you are from.",
          "target": "I am ... I am from ...",
          "model_answer": "I am Marco and I am from Brazil.",
          "hint_pt": "Use 'I am' para o nome e 'I am from' para a origem."
        }
      ]
    }
  ]
}
```

Regras do juiz:

- Aceita qualquer resposta gramaticalmente correta que responda à pergunta, não apenas `model_answer`.
- Ignora maiúsculas, pontuação, contrações e prováveis artefatos de STT.
- Julga gramática e escolha de palavra; não julga pronúncia, sotaque, estilo ou conteúdo.
- `on_topic` é sobre o assunto, não sobre a gramática: erros de tempo verbal continuam `on_topic: true`.
- `corrected` traz a frase com correção mínima; `error_pt` traz uma dica curta em português.
- Resposta inválida do juiz é tentada uma segunda vez; se continuar inválida, o app pede para repetir sem contar tentativa.

### Fase 1 (completa)

1. Verbo to be: identidade, idade, origem e estados.
2. Presente simples afirmativo, incluindo he/she/it + -s.
3. Presente simples negativo com `don't` / `doesn't`.
4. Presente simples em perguntas com `Do` / `Does`.
5. Presente simples com advérbios de frequência.

### Fase 2 (teste)

- Uma tarefa de passado simples, com 8 perguntas, marcada com `"is_test": true`.

---

## Testes e Validação

### Backend (pytest)

```powershell
cd backend
..\.venv\Scripts\python.exe -m pytest
```

Inclui `test_campaign.py`: schema das fases, contagem de tarefas/perguntas, IDs únicos e endpoint.

### Frontend (vitest + lint + build)

```powershell
cd frontend
npm test
npm run lint
npm run build
```

Inclui `campaign.test.ts` (máquina de estados, limite de 3 tentativas, modo dica, estrelas, desbloqueio sequencial e merge da fila de revisão), `services/campaign.test.ts` (JSON do juiz, retry e `/no_think`) e `components/PracticeTab.test.tsx` (histórico completo no terceiro turno de voz, configurações atualizadas e truncagem por barge-in).

### Checklist manual da Campanha

1. Abra a aba **Campanha** e confirme que só a primeira tarefa está liberada.
2. Responda uma pergunta corretamente e confirme a confirmação curta seguida da próxima pergunta.
3. Responda errado e confirme a fala `Not quite. You can say: <corrected>. Let's try again.` e a repetição da mesma pergunta.
4. Erre três vezes e confirme a resposta-modelo, o avanço e o item na fila de revisão.
5. Complete uma tarefa e confirme estrelas, lista de erros e desbloqueio da próxima.
6. Recarregue a página e confirme que o progresso persistiu em `localStorage`.

---

## Limitações Conhecidas

- O Whisper tende a normalizar a pronúncia; a Camada 1 é um indício, não uma avaliação precisa.
- **O STT também pode apagar erros de gramática.** No teste de risco com áudio do próprio Kokoro, `"I goed to school"` foi transcrito como `"I go to school"` (erro perdido), enquanto `"She don't like coffee"` foi preservado. Por isso a Campanha mostra a transcrição editável, recomenda o modo texto e oferece o botão **Prefiro digitar** antes de enviar ao juiz.
- A Camada 2 é mais confiável no modo prática, onde o texto-alvo é conhecido. Na conversa, a referência é o transcript do Whisper.
- O modelo multilíngue pode emitir fonemas de outros idiomas em áudios ambíguos; nesses casos a avaliação é descartada por baixa confiança.
- O lv-60 é mais preciso que o xlsr-53 para `worked` e `car`, mas exige a exportação local opcional.
- A memória atual é JSON local; o Marco 6 migra para SQLite/SRS.
- O progresso da Campanha fica em `localStorage`; a fila de revisão ainda não tem tela nem agendamento SRS.
- Na v1, trocar de aba desmonta a tela ativa: conversa, tarefa da Campanha e drill em andamento não sobrevivem ao reload. A captura de microfone para quando a aba é desmontada, mas não há uma opção para continuar ouvindo em segundo plano.

---

## Roadmap

- [x] **Marco 1:** Estrutura base Vite + React + TypeScript + Backend FastAPI (proxy LLM, scripts Windows).
- [x] **Marco 2:** STT local com faster-whisper e Silero VAD + silêncio adaptativo + Web Speech com debounce.
- [x] **Marco 3:** Kokoro TTS local, vozes, velocidade, cache LRU e fallback para o navegador.
- [x] **Marco 4:** Conversa hands-free, barge-in anti-eco, histórico truncado, pré-síntese e medidor de latência.
- [x] **Marco 5:** Pronúncia em duas camadas (Whisper + fonemas), aba de prática, memória JSON e dicas PT-BR.
- [x] **Praticar simplificada + Campanha:** temas rápidos na conversa, nível em Configurações, log exportável e campanha de gramática com juiz LLM, estrelas e desbloqueio (base para o SRS).
- [ ] **Marco 6:** Memória do aluno com SQLite (erros recorrentes) e SRS adaptativo.
- [ ] **Marco 7:** RAG local para materiais via embeddings locais (Ollama).
- [ ] **Marco 8:** Testes ponta a ponta, tratamento de erros amigável e empacotamento.
