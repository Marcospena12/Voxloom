import type {
  PronunciationAssessment,
  PronunciationSource,
} from '../types';

export interface PronunciationStatus {
  available: boolean;
  model: string;
  error: string | null;
  sampleRate: number;
  vramMb: number;
  layer: string;
  memoryCount: number;
  maxAudioSeconds: number;
}

export interface PhonemizeWord {
  index: number;
  word: string;
  ipa: string;
  rawIpa: string;
}

export interface PhonemizeResponse {
  words: PhonemizeWord[];
  lang: string;
  error?: string;
}

export interface PronunciationMemoryEntry {
  word: string;
  category: string;
  count: number;
  last_seen: string;
  avg_score: number;
  examples: string[];
  last_source: string;
}

export interface PronunciationMemoryResponse {
  schemaVersion: number;
  entries: PronunciationMemoryEntry[];
  total: number;
}

export interface PronunciationDrill {
  id: string;
  focus: string;
  focusLabel: string;
  title: string;
  text: string;
  translation: string;
  tip: string;
}

export interface PronunciationDrillGroup {
  focus: string;
  label: string;
  tip: string;
  drills: PronunciationDrill[];
}

const ipaCache = new Map<string, Promise<string>>();

async function parseError(res: Response, label: string): Promise<Error> {
  const text = await res.text();
  return new Error(`${label} erro ${res.status}: ${text.slice(0, 160)}`);
}

export async function assessPronunciation(
  audioBlob: Blob,
  targetText: string,
  source: PronunciationSource = 'conversation',
  record = true
): Promise<PronunciationAssessment> {
  const formData = new FormData();
  formData.append('file', audioBlob, 'pronunciation.wav');
  formData.append('target_text', targetText);
  formData.append('source', source);
  formData.append('record', String(record));

  const res = await fetch('/api/pronunciation/assess', {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) {
    throw await parseError(res, 'Pronúncia');
  }
  return res.json();
}

export async function fetchPronunciationStatus(): Promise<PronunciationStatus> {
  const res = await fetch('/api/pronunciation/status');
  if (!res.ok) {
    throw await parseError(res, 'Status de pronúncia');
  }
  return res.json();
}

export async function phonemizeText(text: string): Promise<PhonemizeResponse> {
  const res = await fetch('/api/pronunciation/phonemize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) {
    throw await parseError(res, 'Fonemas');
  }
  return res.json();
}

export function fetchWordIpa(word: string): Promise<string> {
  const key = word.trim().toLowerCase();
  const cached = ipaCache.get(key);
  if (cached) return cached;

  const request = phonemizeText(word)
    .then((data) => data.words[0]?.ipa || '')
    .catch((err) => {
      ipaCache.delete(key);
      throw err;
    });
  ipaCache.set(key, request);
  return request;
}

export async function fetchPronunciationMemory(): Promise<PronunciationMemoryResponse> {
  const res = await fetch('/api/pronunciation/memory');
  if (!res.ok) {
    throw await parseError(res, 'Memória de pronúncia');
  }
  return res.json();
}

export async function clearPronunciationMemory(): Promise<PronunciationMemoryResponse> {
  const res = await fetch('/api/pronunciation/memory', { method: 'DELETE' });
  if (!res.ok) {
    throw await parseError(res, 'Memória de pronúncia');
  }
  return res.json();
}

export async function fetchDrills(): Promise<PronunciationDrillGroup[]> {
  const res = await fetch('/api/pronunciation/drills');
  if (!res.ok) {
    throw await parseError(res, 'Frases de prática');
  }
  const data = await res.json();
  return data.groups || [];
}
