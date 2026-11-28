# Changelog

## v1.0.1 — 2026-11-28

Renomeação do projeto de **Speakly** para **VoxLoom** antes da publicação da primeira versão, por conflito de nome com um app já existente na internet.

- Título da janela, header, logs de sessão e arquivo exportado atualizados.
- Título do backend, health check, loggers e script de inicialização atualizados.
- Documentação (`README.md`, `frontend/README.md`, `DESIGN.md`) atualizada.
- Nenhuma funcionalidade alterada; testes seguem verdes.

## v1.0 — 2026-11-27

Primeira versão de lançamento. Congela as funcionalidades já em funcionamento e estabelece o sistema visual da aplicação.

### Incluído

- Conversa hands-free com Silero VAD local, STT Whisper, TTS Kokoro e barge-in com histórico truncado.
- Escolha rápida de tema no Praticar, nível e modelo em Configurações, log copiável/exportável em Markdown.
- Campanha de gramática com juiz LLM, três tentativas por pergunta, estrelas, desbloqueio sequencial e progresso em `localStorage`.
- Pronúncia em duas camadas (Whisper + modelo fonético), aba de drills, dicas em português e memória local JSON.
- Materiais de apoio, perfis de modelo e configurações de voz/provedor.
- Testes automatizados no frontend e no backend.

### Visual

- Tokens semânticos para cor, espaçamento, tipografia, raio e movimento.
- Interface mais calma: hierarquia tipográfica firme, cor reservada para ação/estado e superfícies com contraste acessível.
- Orb de voz como elemento de estado, com anel discreto quando ouvindo e fallback para `prefers-reduced-motion`.
- Navegação e ações secundárias reorganizadas para mobile.
- Modo claro e escuro ajustados a partir dos mesmos tokens.

### Documentação

- `README.md` atualizado com o escopo da v1 e o que ficou para v1.1.
- `frontend/README.md` com instruções reais de dev, teste, lint e build.
- `DESIGN.md` com o sistema visual documentado.
- Remoção do `index.html` legado da raiz.

### Adiado para v1.1

- Persistência de conversa/tarefa/drill após reload e pausa do microfone em aba oculta.
- `run_in_threadpool` nos endpoints STT/TTS, benchmark de concorrência e limites de threads ONNX.
- Abort/timeout do prefetch de TTS e mensagens amigáveis para erros de stream do LLM.
- Filtros de ruído, origem e recorrência na memória de pronúncia.
- Fonte única dos assets VAD e configuração por variável de ambiente.
