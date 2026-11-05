export type TabType = 'practice' | 'material' | 'settings';

export type ProviderType = 'ollama' | 'lmstudio' | 'openai' | 'custom';

export type TtsEngine = 'browser' | 'api';

export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking';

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
}
