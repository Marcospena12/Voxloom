import { describe, expect, it } from 'vitest';
import { buildSessionLog } from './sessionLog';
import type { ChatMessage, Settings } from '../types';

const defaultSettings: Settings = {
  provider: 'ollama',
  url: 'http://localhost:11434/v1',
  model: 'qwen3:8b',
  nothink: '1',
  key: '',
  tts: 'kokoro',
  kokoroVoice: 'af_heart',
  kokoroSpeed: 1.0,
  ttsUrl: 'http://localhost:8880/v1',
  ttsKey: '',
  ttsModel: 'kokoro',
  ttsVoice: 'af_heart',
  voice: '',
  name: 'Emma',
  lang: 'en-US',
  level: 'B1',
  topic: 'Free conversation',
  style: '',
  stt: 'local',
  sttModel: 'large-v3-turbo',
  sttAutoDetect: false,
  vadBaseSilenceMs: 800,
  vadExtendedSilenceMs: 1500,
  vadPositiveThreshold: 0.5,
  pronunciation: true,
  pronunciationMode: 'phoneme',
  campaignHintFirst: false,
  debugLatency: false,
};

function makeUser(text: string, overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'u1',
    role: 'user',
    sayText: text,
    words: [{ word: 'hello', start: 0, end: 1, probability: 0.9 }],
    sttConfidence: 0.85,
    createdAt: Date.now(),
    ...overrides,
  };
}

function makeAssistant(text: string, overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'a1',
    role: 'assistant',
    sayText: text,
    rawText: `<say>${text}</say><fix></fix>`,
    createdAt: Date.now(),
    ...overrides,
  };
}

describe('buildSessionLog', () => {
  const settings = defaultSettings;

  it('includes header with required fields', () => {
    const log = buildSessionLog({ messages: [], settings });
    expect(log).toContain('# Log da sessão — Speakly');
    expect(log).toContain('**Modelo de LLM:** qwen3:8b');
    expect(log).toContain('**Modelo de STT:** large-v3-turbo');
    expect(log).toContain('**Voz do TTS:** af_heart');
    expect(log).toContain('**Nível:** B1');
    expect(log).toContain('**Tema:** Free conversation');
    expect(log).toContain('**Versão do prompt:** 1.1.0');
  });

  it('shows "Nenhum turno" when no messages', () => {
    const log = buildSessionLog({ messages: [], settings });
    expect(log).toContain('_Nenhum turno registrado._');
  });

  it('creates a turn for a user message with assistant response', () => {
    const messages = [makeUser('Hello'), makeAssistant('Hi there!')];
    const log = buildSessionLog({ messages, settings });
    expect(log).toContain('## Turno 1');
    expect(log).toContain('### Aluno');
    expect(log).toContain('> Hello');
    expect(log).toContain('**Confiança média do STT:** 85%');
    expect(log).toContain('**Palavras com probabilidade < 0.60:** nenhuma');
    expect(log).toContain('### Pronúncia');
    expect(log).toContain('Whisper (Camada 1)');
    expect(log).toContain('### Professora');
    expect(log).toContain('<say>');
    expect(log).toContain('Hi there!');
    expect(log).toContain('**Interrupção:** Não');
    expect(log).toContain('**Latências:** não medidas'); // latency not attached to assistant in makeAssistant? Actually we didn't attach latency. Wait makeAssistant doesn't include latency. We need to attach latency.
  });

  it('includes latency breakdown when present', () => {
    const assistant = makeAssistant('Hi!');
    assistant.latency = {
      vadEndToSttEndMs: 300,
      sttEndToFirstTokenMs: 150,
      firstTokenToFirstSentenceMs: 40,
      firstSentenceToFirstAudioMs: 100,
      totalLatencyMs: 590,
      timestamp: Date.now(),
    };
    const log = buildSessionLog({ messages: [makeUser('Hi'), assistant], settings });
    expect(log).toContain('**STT (Whisper):** 300 ms');
    expect(log).toContain('**TTFT (LLM):** 150 ms');
    expect(log).toContain('**1ª frase:** 40 ms');
    expect(log).toContain('**TTS:** 100 ms');
    expect(log).toContain('**Total:** 590 ms (0.59 s)');
  });

  it('marks interruption when assistant.interrupted is true', () => {
    const assistant = makeAssistant('Interrupted...');
    assistant.interrupted = true;
    const log = buildSessionLog({ messages: [makeUser('test'), assistant], settings });
    expect(log).toContain('**Interrupção:** Sim (barge-in)');
  });

  it('shows low confidence words for user message', () => {
    const user = makeUser('I think', {
      words: [
        { word: 'I', start: 0, end: 1, probability: 0.9 },
        { word: 'think', start: 1, end: 2, probability: 0.45 },
      ],
    });
    const log = buildSessionLog({ messages: [user, makeAssistant('ok')], settings });
    expect(log).toContain('`think` (45%)');
  });

  it('shows pronunciation info for layer 2 assessment', () => {
    const user = makeUser('think', {
      pronunciation: {
        layer: 2,
        reliable: true,
        reason: null,
        overallScore: 75,
        words: [],
        issues: [{ category: 'th_voiceless', wordIndex: 0, word: 'think', expectedIpa: 'θ ɪ ŋ k', heardIpa: 't ɪ ŋ k', tip: 'Tip', severity: 'high', score: 75 }],
        heardIpa: 't ɪ ŋ k',
        confidence: 0.9,
      },
    });
    const log = buildSessionLog({ messages: [user, makeAssistant('ok')], settings });
    expect(log).toContain('Fonte:** Fonemas (Camada 2)');
    expect(log).toContain('Nota:** 75%');
    expect(log).toContain('`think` — TH sem voz (75%)');
  });

  it('does not include API keys, URLs with credentials, or local paths', () => {
    const settingsWithUrl = { ...settings, url: 'http://user:pass@localhost:11434/v1' };
    const log = buildSessionLog({ messages: [], settings: settingsWithUrl });
    expect(log).not.toContain('user:pass');
    expect(log).not.toContain('http://');
  });
});