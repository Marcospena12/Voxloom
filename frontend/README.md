# Speakly Frontend

Interface React do Speakly: conversa por voz hands-free, campanha de gramática, prática de pronúncia, materiais e configurações.

## Requisitos

- Node.js 20.19+ (testado com Node 24)
- npm 10+
- Chrome ou Edge para o fallback de reconhecimento de voz do navegador
- Backend FastAPI em `127.0.0.1:8000` (suba com `.\run.ps1` na raiz do repositório)

## Desenvolvimento

```powershell
npm install
npm run dev
```

Abra `http://localhost:5173`. O Vite proxya `/api` e `/static` para `http://localhost:8000`, então o frontend não depende de CORS em desenvolvimento.

## Scripts

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Vite dev server em `5173` |
| `npm run build` | `tsc -b` seguido de build de produção em `dist/` |
| `npm run preview` | Serve o build de produção localmente |
| `npm test` | Vitest (inclui o teste de regressão do histórico de voz) |
| `npm run lint` | oxlint em `src/` |

## Estrutura

- `src/App.tsx` — shell, abas e estado compartilhado (settings, perfis, materiais).
- `src/components/` — PracticeTab, CampaignTab, PronunciationPractice, MaterialTab, SettingsTab e componentes auxiliares.
- `src/services/` — clientes de LLM, STT, TTS, VAD e pronúncia.
- `src/utils/` — parser do protocolo `<say>/<fix>`, storage, log da sessão e regras de pronúncia.
- `src/index.css` — sistema visual v1 (tokens semânticos, componentes e responsividade).
- `public/` — favicon e ícones. Os assets do Silero VAD vêm do backend via `/static/vad/`.

## Testes de componente

Os testes de componente usam Vitest com `jsdom` e `@testing-library/react`. O caso `PracticeTab.test.tsx` cobre o histórico completo no terceiro turno de voz, configurações atualizadas e a truncagem de uma resposta interrompida por barge-in.

## Acessibilidade e movimento

- Foco visível em todos os controles.
- `prefers-reduced-motion` desliga a animação do orb e do indicador de gravação.
- Modo escuro e claro derivado dos mesmos tokens semânticos.

## Notas da v1

Esta é a primeira versão estável das funcionalidades já existentes. Persistência de conversa após reload, pausa automática do microfone em aba oculta, deduplicação dos assets VAD e migração da memória de pronúncia ficaram para a v1.1. Veja `CHANGELOG.md` e o `README.md` da raiz.
