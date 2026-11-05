import type { Note, Profile, Settings } from '../types';

export const PROVIDER_URLS = {
  ollama: 'http://localhost:11434/v1',
  lmstudio: 'http://localhost:1234/v1',
  openai: 'https://api.openai.com/v1',
  custom: 'http://localhost:11434/v1',
};

export const DEFAULT_SETTINGS: Settings = {
  provider: 'ollama',
  url: PROVIDER_URLS.ollama,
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
  debugLatency: false,
};

export const DEFAULT_PROFILES: Profile[] = [
  {
    name: 'Ollama · qwen3:8b',
    provider: 'ollama',
    url: PROVIDER_URLS.ollama,
    model: 'qwen3:8b',
    key: '',
  },
  {
    name: 'LM Studio',
    provider: 'lmstudio',
    url: PROVIDER_URLS.lmstudio,
    model: '',
    key: '',
  },
];

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem('cfg');
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    }
  } catch {
    // fallback
  }
  return DEFAULT_SETTINGS;
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem('cfg', JSON.stringify(settings));
  } catch (e) {
    console.error('Falha ao salvar configurações:', e);
  }
}

export function loadProfiles(): Profile[] {
  try {
    const raw = localStorage.getItem('profs');
    if (raw) {
      return JSON.parse(raw);
    }
  } catch {
    // fallback
  }
  return DEFAULT_PROFILES;
}

export function saveProfiles(profiles: Profile[]): void {
  try {
    localStorage.setItem('profs', JSON.stringify(profiles));
  } catch (e) {
    console.error('Falha ao salvar perfis:', e);
  }
}

export function loadNotes(): Note[] {
  try {
    const raw = localStorage.getItem('notes');
    if (raw) {
      return JSON.parse(raw);
    }
  } catch {
    // fallback
  }
  return [];
}

export function saveNotes(notes: Note[]): void {
  try {
    localStorage.setItem('notes', JSON.stringify(notes));
  } catch (e) {
    console.error('Falha ao salvar materiais:', e);
  }
}
