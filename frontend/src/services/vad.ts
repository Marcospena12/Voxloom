import { MicVAD, utils } from '@ricky0123/vad-web';
import type { Settings } from '../types';

export interface VadController {
  start: () => Promise<void>;
  pause: () => Promise<void>;
  destroy: () => Promise<void>;
  isListening: () => boolean;
}

export interface VadCallbacks {
  onSpeechStart: () => void;
  onSpeechEnd: (audioBlob: Blob) => Promise<void> | void;
  onMisfire?: () => void;
  onError?: (err: any) => void;
}

export async function createVadListener(
  settings: Settings,
  callbacks: VadCallbacks
): Promise<VadController> {
  const myVad = await MicVAD.new({
    baseAssetPath: '/vad/',
    onnxWASMBasePath: '/vad/',
    model: 'v5',
    positiveSpeechThreshold: settings.vadPositiveThreshold || 0.5,
    negativeSpeechThreshold: 0.35,
    redemptionMs: settings.vadBaseSilenceMs || 800,
    startOnLoad: false,
    onSpeechStart: () => {
      callbacks.onSpeechStart();
    },
    onSpeechEnd: (audio: Float32Array) => {
      try {
        const wavBuffer = utils.encodeWAV(audio);
        const blob = new Blob([wavBuffer], { type: 'audio/wav' });
        callbacks.onSpeechEnd(blob);
      } catch (err) {
        console.error('Erro ao codificar áudio WAV do VAD:', err);
      }
    },
    onVADMisfire: () => {
      if (callbacks.onMisfire) callbacks.onMisfire();
    },
  });

  return {
    start: async () => {
      await myVad.start();
    },
    pause: async () => {
      await myVad.pause();
    },
    destroy: async () => {
      await myVad.destroy();
    },
    isListening: () => myVad.listening,
  };
}
