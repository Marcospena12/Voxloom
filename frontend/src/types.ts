export type TabType = 'practice' | 'material' | 'settings';

export type ProviderType = 'ollama' | 'lmstudio' | 'openai' | 'custom';

export type TtsEngine = 'kokoro' | 'browser' | 'api';

export type SttEngine = 'local' | 'browser';

export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'interrupted';

export interface LatencyBreakdown {
  vadEndToSttEndMs: number;
  sttEndToFirstTokenMs: number;
  firstTokenToFirstSentenceMs: number;
  firstSentenceToFirstAudioMs: number;
  totalLatencyMs: number;
  timestamp: number;
}

export interface WordConfidence {
  word: string;
  start: number;
  end: number;
  probability: number;
}

export interface Settings {
  provider: ProviderType;
  url: string;
  model: string;
  nothink: string;
  key: string;
  tts: TtsEngine;
  ttsUrl: string;
  ttsKey: string;
  ttsModel: string;
  ttsVoice: string;
  voice: string;
  name: string;
  lang: string;
  level: string;
  topic: string;
  style: string;
  // TTS Marco 3
  kokoroVoice: string;
  kokoroSpeed: number;
  // STT Marco 2
  stt: SttEngine;
  sttModel: string;
  sttAutoDetect: boolean;
  vadBaseSilenceMs: number;
  vadExtendedSilenceMs: number;
  vadPositiveThreshold: number;
  // Debug / Latency Marco 4
  debugLatency: boolean;
}

export interface Profile {
  name: string;
  provider: ProviderType;
  url: string;
  model: string;
  key: string;
}

export interface Note {
  name: string;
  text: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'error';
  sayText: string;
  fixText?: string;
  rawText?: string;
  meta?: string;
  words?: WordConfidence[];
}
