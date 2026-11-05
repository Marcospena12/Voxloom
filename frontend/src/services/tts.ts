import type { Settings } from '../types';

let currentAudio: HTMLAudioElement | null = null;
let currentResolve: (() => void) | null = null;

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

export function speak(text: string, settings: Settings): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed) {
    return Promise.resolve();
  }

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
          if (currentResolve === resolve) {
            currentResolve = null;
          }
          resolve();
        });
    });
  }

  // Browser SpeechSynthesis
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }

    currentResolve = resolve;
    const utterance = new SpeechSynthesisUtterance(trimmed);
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
