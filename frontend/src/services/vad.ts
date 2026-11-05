import { MicVAD, utils } from '@ricky0123/vad-web';
import type { Settings } from '../types';

export interface VadController {
  start: () => Promise<void>;
  pause: () => Promise<void>;
  destroy: () => Promise<void>;
  isListening: () => boolean;
  setBargeInMode: (isBargeIn: boolean) => void;
}

export interface VadCallbacks {
  onSpeechStart: () => void;
  onSpeechEnd: (audioBlob: Blob) => Promise<void> | void;
  onMisfire?: () => void;
  onError?: (err: any) => void;
}

function getBackendVadUrl(): string {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname || '127.0.0.1';
    return `http://${host}:8000/static/vad/`;
  }
  return 'http://127.0.0.1:8000/static/vad/';
}

export async function createVadListener(
  settings: Settings,
  callbacks: VadCallbacks
): Promise<VadController> {
  const vadAssetUrl = getBackendVadUrl();
  const defaultThreshold = settings.vadPositiveThreshold || 0.5;

  const myVad = await MicVAD.new({
    baseAssetPath: vadAssetUrl,
    onnxWASMBasePath: vadAssetUrl,
    model: 'v5',
    positiveSpeechThreshold: defaultThreshold,
    negativeSpeechThreshold: 0.35,
    redemptionMs: settings.vadBaseSilenceMs || 800,
    minSpeechMs: 320, // Requires ~320ms of continuous speech to trigger (prevents cough/noise trigger)
    startOnLoad: false,
    getStream: async () => {
      // Explicit echoCancellation, noiseSuppression, autoGainControl
      return await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    },
    ortConfig: (ort: any) => {
      ort.env.logLevel = 'error';
      if (ort.env.wasm) {
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.simd = true;
      }
    },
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
    setBargeInMode: (isBargeIn: boolean) => {
      // While teacher is speaking, raise threshold to 0.78 to prevent self-interruption from speaker echo
      myVad.setOptions({
        positiveSpeechThreshold: isBargeIn ? 0.78 : defaultThreshold,
        minSpeechMs: isBargeIn ? 380 : 300,
      });
    },
  };
}
