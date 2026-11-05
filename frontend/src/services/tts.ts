import type { Settings } from '../types';

let currentAudio: HTMLAudioElement | null = null;
let currentResolve: (() => void) | null = null;
let currentAbortController: AbortController | null = null;
let sampleAudio: HTMLAudioElement | null = null;
let sampleAbortController: AbortController | null = null;
let sampleResolve: (() => void) | null = null;
let sampleUrl: string | null = null;

// Map for pre-synthesized audio Blobs: key -> Promise<Blob | null>
const preSynthesizedBlobs = new Map<string, Promise<Blob | null>>();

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
  if (currentAbortController) {
    currentAbortController.abort();
    currentAbortController = null;
  }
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
  preSynthesizedBlobs.clear();
  if (currentResolve) {
    const res = currentResolve;
    currentResolve = null;
    res();
  }
}

export function stopSample(): void {
  if (sampleAbortController) {
    sampleAbortController.abort();
    sampleAbortController = null;
  }
  if (sampleAudio) {
    const audio = sampleAudio;
    sampleAudio = null;
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // ignore
    }
  }
  if (sampleUrl) {
    URL.revokeObjectURL(sampleUrl);
    sampleUrl = null;
  }
  if (sampleResolve) {
    const resolve = sampleResolve;
    sampleResolve = null;
    resolve();
  }
}

export async function playSample(text: string, settings: Settings): Promise<boolean> {
  const trimmed = text.trim();
  if (!trimmed || settings.tts !== 'kokoro') return false;

  stopSample();
  const controller = new AbortController();
  sampleAbortController = controller;
  const timeoutId = window.setTimeout(() => controller.abort(), 5000);
  let url: string | null = null;

  try {
    const res = await fetch('/api/tts/speak', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: trimmed,
        voice: settings.kokoroVoice || 'af_heart',
        speed: settings.kokoroSpeed || 1.0,
        lang: 'en-us',
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Kokoro HTTP ${res.status}`);
    }

    const blob = await res.blob();
    if (controller.signal.aborted) return false;

    url = URL.createObjectURL(blob);
    sampleUrl = url;
    const audio = new Audio(url);
    sampleAudio = audio;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (sampleResolve === finish) sampleResolve = null;
        resolve();
      };
      sampleResolve = finish;
      audio.onended = finish;
      audio.onerror = () => {
        finish();
        reject(new Error('Falha ao tocar amostra'));
      };
      audio.play().catch((err) => {
        finish();
        reject(err);
      });
    });
    return true;
  } catch (err) {
    if ((err as Error).name !== 'AbortError') {
      console.warn('Falha ao reproduzir amostra de pronúncia:', err);
    }
    return false;
  } finally {
    window.clearTimeout(timeoutId);
    if (sampleAbortController === controller) {
      sampleAbortController = null;
    }
    if (url) {
      URL.revokeObjectURL(url);
      if (sampleUrl === url) sampleUrl = null;
    }
    if (sampleAudio && sampleAudio.src === url) {
      sampleAudio = null;
    }
  }
}

/**
 * Pre-synthesizes the next sentence in the background while the current sentence is playing.
 */
export function prefetchSentenceAudio(text: string, settings: Settings): void {
  const trimmed = text.trim();
  if (!trimmed || settings.tts !== 'kokoro') return;

  const key = `${settings.kokoroVoice}_${settings.kokoroSpeed}_${trimmed}`;
  if (preSynthesizedBlobs.has(key)) return;

  const fetchPromise = (async (): Promise<Blob | null> => {
    try {
      const res = await fetch('/api/tts/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: trimmed,
          voice: settings.kokoroVoice || 'af_heart',
          speed: settings.kokoroSpeed || 1.0,
          lang: 'en-us',
        }),
      });
      if (!res.ok) return null;
      return await res.blob();
    } catch {
      return null;
    }
  })();

  preSynthesizedBlobs.set(key, fetchPromise);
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
 * Defaults to Local Kokoro TTS with pre-fetch support, timeout, and automatic fallback to browser SpeechSynthesis.
 * Calls onAudioStart right when audio actually begins playing (useful for latency metrics).
 */
export function speak(
  text: string,
  settings: Settings,
  onFallback?: (msg: string) => void,
  onAudioStart?: () => void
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
      currentAbortController = abortController;
      const timeoutId = setTimeout(() => {
        abortController.abort();
      }, 7000); // 7s timeout fallback

      const key = `${settings.kokoroVoice}_${settings.kokoroSpeed}_${trimmed}`;
      const preBlobPromise = preSynthesizedBlobs.get(key);

      const fetchPromise = preBlobPromise
        ? preBlobPromise.then((b) => {
            if (b) return b;
            throw new Error('Pre-fetch failed');
          })
        : fetch('/api/tts/speak', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: trimmed,
              voice: settings.kokoroVoice || 'af_heart',
              speed: settings.kokoroSpeed || 1.0,
              lang: 'en-us',
            }),
            signal: abortController.signal,
          }).then(async (res) => {
            if (!res.ok) {
              throw new Error(`Kokoro HTTP ${res.status}`);
            }
            return await res.blob();
          });

      fetchPromise
        .then((blob) => {
          clearTimeout(timeoutId);
          preSynthesizedBlobs.delete(key);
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
          audio.onplay = () => {
            if (onAudioStart) onAudioStart();
          };

          audio.play().catch(finish);
        })
        .catch((err) => {
          clearTimeout(timeoutId);
          preSynthesizedBlobs.delete(key);
          if (err.name === 'AbortError') {
            resolve();
            return;
          }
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
          audio.onplay = () => {
            if (onAudioStart) onAudioStart();
          };

          audio.play().catch(finish);
        })
        .catch((err) => {
          console.error('Erro no TTS API:', err);
          speakBrowser(trimmed, settings).then(resolve);
        });
    });
  }

  // 3. Browser SpeechSynthesis directly
  if (onAudioStart) onAudioStart();
  return speakBrowser(trimmed, settings);
}
