import type { Settings, WordConfidence } from '../types';

export interface SttTranscriptionResponse {
  text: string;
  language: string;
  language_probability: number;
  duration: number;
  no_speech_prob: number;
  device: string;
  model: string;
  words: WordConfidence[];
}

export interface SttStatusResponse {
  cuda_available: boolean;
  active_device: string;
  active_model: string;
}

export async function fetchSttStatus(): Promise<SttStatusResponse> {
  const res = await fetch('/api/stt/status');
  if (!res.ok) {
    throw new Error(`Falha ao obter status do STT: ${res.status}`);
  }
  return res.json();
}

export async function transcribeAudio(
  audioBlob: Blob,
  settings: Settings
): Promise<SttTranscriptionResponse> {
  const formData = new FormData();
  formData.append('file', audioBlob, 'audio.wav');
  formData.append('model', settings.sttModel || 'large-v3-turbo');
  formData.append('language', settings.lang || 'en-US');
  formData.append('auto_detect', String(Boolean(settings.sttAutoDetect)));
  formData.append('no_speech_threshold', '0.6');

  const res = await fetch('/api/stt/transcribe', {
    method: 'POST',
    body: formData,
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`STT erro ${res.status}: ${errorText.slice(0, 160)}`);
  }

  return res.json();
}

const INCOMPLETE_CONNECTORS = [
  'and',
  'or',
  'but',
  'because',
  'so',
  'if',
  'when',
  'that',
  'to',
  'with',
  'for',
  'about',
  'in',
  'on',
  'at',
  'of',
  'the',
  'a',
  'an',
  'as',
  'like',
  'my',
  'your',
  'his',
  'her',
  'their',
  'our',
  'than',
  'then',
  'which',
  'who',
  'where',
];

/**
 * Heuristic to detect whether an utterance sounds like an incomplete thought.
 * Used by the adaptive silence manager to extend pause tolerance.
 */
export function isIncompletePhrase(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;

  // Trailing punctuation like period or exclamation usually signals completion
  if (/[.!?]$/.test(trimmed)) {
    return false;
  }

  // Trailing comma, ellipsis, or dash indicates a pause
  if (/[,…—-]$/.test(trimmed)) {
    return true;
  }

  const words = trimmed.toLowerCase().split(/\s+/);
  const lastWord = words[words.length - 1]?.replace(/[^a-z]/g, '');

  if (lastWord && INCOMPLETE_CONNECTORS.includes(lastWord)) {
    return true;
  }

  // Very short utterance (1-2 words without final punctuation) often indicates hesitation
  if (words.length <= 2 && !/[.!?]$/.test(trimmed)) {
    return true;
  }

  return false;
}
