import type { Settings } from '../types';

let currentAudio: HTMLAudioElement | null = null;
let currentResolve: (() => void) | null = null;

export interface KokoroVoicesResponse {
  voices: string[];
  default: string;
}

export async function fetchKokoroVoices(): Promise<string[]> {
  try {
    const res = await fetch('/api/tts/voices');
    if (!res.ok) return ['af_heart'];
    const data: KokoroVoicesResponse = await res.json();
    return data.voices || ['af_heart'];
  } catch {
    return [
      'af_heart',
      'af_bella',
      'af_nicole',
      'af_sarah',
      'af_sky',
      'am_adam',
      'am_michael',
      'bf_emma',
      'bf_isabella',
      'bm_george',
    ];
  }
}

export function stopAudio(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  if (currentAudio) {
    const a = currentAudio;
    currentAudio = null;
    try {
      a.pause();
      a.currentTime = 0;
    } catch {
      // ignore
    }
  }
  if (currentResolve) {
    const res = currentResolve;
    currentResolve = null;
    res();
  }
}

/**
 * Fallback to browser SpeechSynthesis if Kokoro fails or times out.
 */
function speakBrowser(text: string, settings: Settings): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }

    currentResolve = resolve;
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const voice =
      voices.find((v) => v.name === settings.voice) ||
      voices.find((v) => v.lang.startsWith('en'));

    if (voice) {
      utterance.voice = voice;
    }
    utterance.lang = 'en-US';
    utterance.rate = 0.95;

    const finish = () => {
      if (currentResolve === resolve) {
        currentResolve = null;
      }
      resolve();
    };

    utterance.onend = finish;
    utterance.onerror = finish;

    window.speechSynthesis.speak(utterance);
  });
}

/**
 * Synthesizes and plays a sentence of text.
 * Defaults to Local Kokoro TTS with timeout and automatic fallback to browser SpeechSynthesis.
 */
export function speak(
  text: string,
  settings: Settings,
  onFallback?: (msg: string) => void
): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed) {
    return Promise.resolve();
  }

  // 1. Local Kokoro TTS (Default)
  if (settings.tts === 'kokoro') {
    return new Promise((resolve) => {
      currentResolve = resolve;

      const abortController = new AbortController();
      const timeoutId = setTimeout(() => {
        abortController.abort();
      }, 7000); // 7s timeout fallback

      fetch('/api/tts/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: trimmed,
          voice: settings.kokoroVoice || 'af_heart',
          speed: settings.kokoroSpeed || 1.0,
          lang: 'en-us',
        }),
        signal: abortController.signal,
      })
        .then(async (res) => {
          clearTimeout(timeoutId);
          if (!res.ok) {
            throw new Error(`Kokoro HTTP ${res.status}`);
          }
          const blob = await res.blob();
          const audioUrl = URL.createObjectURL(blob);
          const audio = new Audio(audioUrl);
          currentAudio = audio;

          const finish = () => {
            URL.revokeObjectURL(audioUrl);
            if (currentAudio === audio) {
              currentAudio = null;
            }
            if (currentResolve === resolve) {
              currentResolve = null;
            }
            resolve();
          };

          audio.onended = finish;
          audio.onerror = finish;
          await audio.play().catch(finish);
        })
        .catch((err) => {
          clearTimeout(timeoutId);
          console.warn('Kokoro TTS falhou/demorou, usando voz do navegador:', err);
          if (onFallback) {
            onFallback('Kokoro demorou ou falhou. Usando voz do navegador temporariamente.');
          }
          speakBrowser(trimmed, settings).then(resolve);
        });
    });
  }

  // 2. Custom OpenAI-compatible TTS API
  if (settings.tts === 'api') {
    return new Promise((resolve) => {
      currentResolve = resolve;
      const url = settings.ttsUrl.replace(/\/$/, '') + '/audio/speech';
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (settings.ttsKey) {
        headers.Authorization = `Bearer ${settings.ttsKey}`;
      }

      fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: settings.ttsModel,
          voice: settings.ttsVoice,
          input: trimmed,
        }),
      })
        .then(async (response) => {
          if (!response.ok) {
            throw new Error(`Voz (API) respondeu ${response.status}`);
          }
          const blob = await response.blob();
          const audioUrl = URL.createObjectURL(blob);
          const audio = new Audio(audioUrl);
          currentAudio = audio;

          const finish = () => {
            URL.revokeObjectURL(audioUrl);
            if (currentAudio === audio) {
              currentAudio = null;
            }
            if (currentResolve === resolve) {
              currentResolve = null;
            }
            resolve();
          };

          audio.onended = finish;
          audio.onerror = finish;
          await audio.play().catch(finish);
        })
        .catch((err) => {
          console.error('Erro no TTS API:', err);
          speakBrowser(trimmed, settings).then(resolve);
        });
    });
  }

  // 3. Browser SpeechSynthesis directly
  return speakBrowser(trimmed, settings);
}
