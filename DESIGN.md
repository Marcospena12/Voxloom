# Design System — Speakly v1

Este documento registra o sistema visual da v1. Ele refina a identidade já existente (teal sobre neutros, foco em conversação por voz), não a substitui.

## Modo

**Operate.** A interface serve uma tarefa contínua: ouvir, falar, receber correção e continuar. Familiaridade, scanabilidade e estado confiável vêm antes de expressão visual.

## Tokens

Todos os valores vivem em `frontend/src/index.css` em `:root`. Componentes usam papéis semânticos, nunca cores cruas.

### Cor

| Papel | Claro | Escuro | Uso |
| --- | --- | --- | --- |
| `--bg` | `#f6f7f5` | `#101716` | Fundo da aplicação |
| `--surface` | `#ffffff` | `#17211f` | Cartões, header, painéis |
| `--surface-2` | `#eef2f0` | `#1e2b28` | Navegação, bolhas do aluno, trilhas |
| `--text` | `#14201e` | `#e9f1ef` | Texto principal |
| `--muted` | `#5c6b67` | `#9aada8` | Metadados e ajuda |
| `--accent` | `#0d7a70` | `#4fd1c5` | Ação primária, seleção, estado ativo |
| `--accent-soft` | `#dff2ee` | `#183734` | Realce suave, bolha do aluno |
| `--warning-soft` | `#fff4d6` | `#342b16` | Correções e avisos |
| `--danger` | `#b3261e` | `#f87171` | Erro e gravação ativa |

Aliases antigos (`--card`, `--tx`, `--mut`, `--ac`, `--bd`, `--me`, `--fix`, entre outros) permanecem como ponte para componentes existentes.

### Tipografia

- Família única: **Bricolage Grotesque**, com fallback de sistema.
- Escala fixa em `rem`: `12 / 13 / 16 / 18 / 22 / 28 px` (`--text-xs` a `--text-2xl`).
- Corpo em `1rem / 1.55`; títulos com `letter-spacing: -0.02em`.
- Sem fonte display em rótulos de UI.

### Espaçamento e forma

- Espaços: `4 / 8 / 12 / 16 / 24 / 32 px`.
- Raios: `8px` (controles), `12px` (cartões pequenos), `16px` (cartões e mensagens), `999px` (pills).
- Bordas de `1px` definem superfícies. Sombras só quando há elevação real (popover, aba ativa, orb).

### Movimento

- Duração: `180ms`, easing `cubic-bezier(0.2, 0.8, 0.2, 1)`.
- Um movimento assinatura: o anel do orb respirando enquanto o microfone está ativo.
- `prefers-reduced-motion` desliga o anel e mantém um outline visível no estado de escuta.

## Componentes

- **Navegação:** segmented control em pill; aba ativa com superfície elevada e cor de acento.
- **Mensagens:** assistente em superfície com borda; aluno em `--accent-soft`; erro em `--warning-soft` com borda, sem barra lateral.
- **Orb:** 88 px no desktop, 80 px no mobile. Estados: idle, listening, thinking, speaking, interrupted.
- **Botões:** um vocabulário só — raio 10, altura confortável, estados de hover, foco, desabilitado e primário.
- **Chips e pills:** usadas para temas, foco de pronúncia e status.
- **Popovers:** borda + sombra com offset suave; nunca glass decorativo.

## Acessibilidade

- Contraste alvo: texto normal ≥ 4.5:1, texto grande ≥ 3:1.
- Foco visível com `outline: 2px` e offset.
- Seleção de texto e caret tematizados.
- Scrollbars discretas derivadas de `--border-strong`.
- Modo escuro não é inversão do claro: cada papel tem valor próprio.

## Fora de escopo na v1

Persistência de sessão, troca de aba com pausa de captura, configuração por env, limpeza da memória de pronúncia e novos assets. Ver `CHANGELOG.md`.
