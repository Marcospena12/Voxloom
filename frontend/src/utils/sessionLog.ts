import type { ChatMessage, Settings, LatencyBreakdown } from '../types';
import { extractFix, sayOf, PROMPT_VERSION } from './parser';
import { categoryLabel } from './pronunciation';

function formatDateTime(value: number | Date | undefined): string {
  if (value === undefined) return '—';
  const date = value instanceof Date ? value : new Date(value);
  return date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' });
}

function formatMs(ms: number): string {
  return `${ms} ms`;
}

function formatLatencyBreakdown(lb: LatencyBreakdown): string {
  return [
    `- **STT (Whisper):** ${formatMs(lb.vadEndToSttEndMs)}`,
    `- **TTFT (LLM):** ${formatMs(lb.sttEndToFirstTokenMs)}`,
    `- **1ª frase:** ${formatMs(lb.firstTokenToFirstSentenceMs)}`,
    `- **TTS:** ${formatMs(lb.firstSentenceToFirstAudioMs)}`,
    `- **Total:** ${formatMs(lb.totalLatencyMs)} (${(lb.totalLatencyMs / 1000).toFixed(2)} s)`,
  ].join('\n');
}

function getSttConfidence(message: ChatMessage): number | undefined {
  if (typeof message.sttConfidence === 'number' && Number.isFinite(message.sttConfidence)) {
    return message.sttConfidence;
  }
  if (!message.words?.length) return undefined;
  const probs = message.words.map((w) => Number(w.probability)).filter(Number.isFinite);
  if (!probs.length) return undefined;
  return probs.reduce((a, b) => a + b, 0) / probs.length;
}

function getLowConfidenceWords(message: ChatMessage): string {
  if (!message.words?.length) return 'não disponíveis';
  const low = message.words
    .filter((w) => Number.isFinite(w.probability) && w.probability < 0.6)
    .map((w) => `\`${w.word}\` (${Math.round(w.probability * 100)}%)`);
  return low.length ? low.join(', ') : 'nenhuma';
}

function getPronunciationInfo(message: ChatMessage, settings: Settings): string {
  const p = message.pronunciation;
  if (p?.reliable) {
    const lines = [
      `- **Fonte:** Fonemas (Camada 2)`,
      `- **Nota:** ${p.overallScore}%`,
    ];
    if (p.issues.length) {
      const flagged = p.issues
        .map((issue) => `\`${issue.word}\` — ${categoryLabel(issue.category)} (${issue.score}%)`)
        .join(', ');
      lines.push(`- **Palavras marcadas:** ${flagged}`);
    } else {
      lines.push(`- **Palavras marcadas:** nenhuma`);
    }
    return lines.join('\n');
  }

  if (message.words?.length && settings.pronunciation) {
    const low = getLowConfidenceWords(message);
    return [
      `- **Fonte:** Whisper (Camada 1)`,
      `- **Nota:** não disponível (Whisper não gera nota fonética)`,
      `- **Palavras com prob. < 0.60:** ${low}`,
    ].join('\n');
  }

  if (!settings.pronunciation) {
    return '- **Fonte:** Desativada';
  }

  return '- **Fonte:** Não disponível (sem áudio/transcrição fonética)';
}

function getTeacherResponse(message: ChatMessage): { say: string; fix: string } {
  // Prefer rawText for parsing, fall back to sayText/fixText
  if (message.rawText) {
    const parsed = sayOf(message.rawText);
    const say = parsed.s.trim() || message.sayText;
    const fix = extractFix(message.rawText) || message.fixText || '';
    return { say, fix };
  }
  return { say: message.sayText, fix: message.fixText || '' };
}

function getSttModel(settings: Settings): string {
  if (settings.stt === 'local') return settings.sttModel || 'não configurado';
  return 'Web Speech API';
}

function getTtsVoice(settings: Settings): string {
  if (settings.tts === 'kokoro') return settings.kokoroVoice || 'af_heart';
  if (settings.tts === 'browser') return settings.voice || 'Navegador';
  return settings.ttsVoice || 'API';
}

function getLlmModel(settings: Settings): string {
  return settings.model || 'não configurado';
}

export interface BuildSessionLogOptions {
  messages: ChatMessage[];
  settings: Settings;
  generatedAt?: Date;
}

export function buildSessionLog({ messages, settings, generatedAt = new Date() }: BuildSessionLogOptions): string {
  // Group messages into turns: each user message starts a turn; assistant/error messages belong to the current turn.
  interface Turn {
    user?: ChatMessage;
    assistants: ChatMessage[];
    index: number;
  }
  const turns: Turn[] = [];
  let current: Turn | null = null;

  for (const message of messages) {
    if (message.role === 'user') {
      current = { user: message, assistants: [], index: turns.length + 1 };
      turns.push(current);
    } else if (message.role === 'assistant' || message.role === 'error') {
      if (!current) {
        current = { assistants: [], index: turns.length + 1 };
        turns.push(current);
      }
      current.assistants.push(message);
    }
  }

  // Header
  const header = [
    '# Log da sessão — VoxLoom',
    '',
    `- **Data:** ${formatDateTime(generatedAt)}`,
    `- **Modelo de LLM:** ${getLlmModel(settings)}`,
    `- **Modelo de STT:** ${getSttModel(settings)}`,
    `- **Voz do TTS:** ${getTtsVoice(settings)}`,
    `- **Nível:** ${settings.level}`,
    `- **Tema:** ${settings.topic}`,
    `- **Versão do prompt:** ${PROMPT_VERSION}`,
    '',
    '---',
  ].join('\n');

  if (turns.length === 0) {
    return header + '\n\n_Nenhum turno registrado._';
  }

  const turnBlocks = turns.map((turn) => {
    const user = turn.user;
    const assistant = turn.assistants[0]; // first assistant/error for this turn
    const userTime = user?.createdAt ?? assistant?.createdAt ?? generatedAt.getTime();
    const timeStr = formatDateTime(userTime);

    const lines: string[] = [`## Turno ${turn.index} — ${timeStr}`];

    // Student
    if (user) {
      const confidence = getSttConfidence(user);
      const confStr = confidence !== undefined ? `${Math.round(confidence * 100)}% (${confidence.toFixed(2)})` : 'não disponível';
      const lowWords = getLowConfidenceWords(user);
      lines.push(
        '### Aluno',
        `> ${user.sayText.replace(/\n/g, '\n> ')}`,
        '',
        `- **Confiança média do STT:** ${confStr}`,
        `- **Palavras com probabilidade < 0.60:** ${lowWords}`,
        '',
        '### Pronúncia',
        getPronunciationInfo(user, settings),
        ''
      );
    } else {
      lines.push(
        '### Aluno',
        '> — (abertura da professora)',
        '',
        '### Pronúncia',
        '- **Fonte:** Não disponível (sem fala do aluno)',
        ''
      );
    }

    // Teacher
    if (assistant) {
      const { say, fix } = getTeacherResponse(assistant);
      const interrupted = assistant.interrupted ? 'Sim (barge-in)' : 'Não';
      const latencyBlock = assistant.latency ? `\n${formatLatencyBreakdown(assistant.latency)}` : '\n- **Latências:** não medidas';

      lines.push(
        '### Professora',
        '',
        '**<say>**',
        `> ${say.replace(/\n/g, '\n> ')}`,
        '',
        '**<fix>**',
        `> ${fix || '—'}`,
        '',
        `- **Interrupção:** ${interrupted}`,
        latencyBlock,
        ''
      );
    } else {
      lines.push(
        '### Professora',
        '',
        '> _Aguardando resposta..._',
        ''
      );
    }

    return lines.join('\n');
  });

  return header + '\n\n' + turnBlocks.join('\n---\n\n');
}