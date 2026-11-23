// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessagePayload } from '../services/llm';
import type { Note, Settings } from '../types';
import { DEFAULT_SETTINGS } from '../utils/storage';
import { PracticeTab } from './PracticeTab';

const mocks = vi.hoisted(() => ({
  onSpeechStart: null as (() => void) | null,
  onSpeechEnd: null as ((blob: Blob) => Promise<void> | void) | null,
  vadStart: vi.fn(async () => {}),
  vadPause: vi.fn(async () => {}),
  vadDestroy: vi.fn(async () => {}),
  setBargeInMode: vi.fn(),
  transcribeAudio: vi.fn(),
  streamChatCompletion: vi.fn(),
  speak: vi.fn(),
  stopAudio: vi.fn(),
  prefetchSentenceAudio: vi.fn(),
  assessPronunciation: vi.fn(),
}));

vi.mock('../services/vad', () => ({
  createVadListener: vi.fn(
    async (
      _settings: unknown,
      callbacks: {
        onSpeechStart: () => void;
        onSpeechEnd: (blob: Blob) => Promise<void> | void;
      }
    ) => {
      mocks.onSpeechStart = callbacks.onSpeechStart;
      mocks.onSpeechEnd = callbacks.onSpeechEnd;
      return {
        start: mocks.vadStart,
        pause: mocks.vadPause,
        destroy: mocks.vadDestroy,
        isListening: () => false,
        setBargeInMode: mocks.setBargeInMode,
      };
    }
  ),
}));

vi.mock('../services/stt', () => ({
  transcribeAudio: mocks.transcribeAudio,
  isIncompletePhrase: vi.fn(() => false),
}));

vi.mock('../services/llm', () => ({
  streamChatCompletion: mocks.streamChatCompletion,
}));

vi.mock('../services/tts', () => ({
  speak: mocks.speak,
  stopAudio: mocks.stopAudio,
  prefetchSentenceAudio: mocks.prefetchSentenceAudio,
}));

vi.mock('../services/pronunciation', () => ({
  assessPronunciation: mocks.assessPronunciation,
}));

const baseSettings: Settings = {
  ...DEFAULT_SETTINGS,
  stt: 'local',
  pronunciation: true,
  pronunciationMode: 'phoneme',
  model: 'model-old',
  level: 'B1',
  topic: 'Free conversation',
  debugLatency: false,
};

const transcripts = ['I went to the park', 'I saw a movie', 'I ate pizza'];

let transcriptIndex = 0;
let replyIndex = 0;

function installDefaultMocks() {
  transcriptIndex = 0;
  replyIndex = 0;

  mocks.transcribeAudio.mockImplementation(async () => {
    const text =
      transcripts[transcriptIndex] ?? `Voice turn ${transcriptIndex + 1}`;
    transcriptIndex += 1;
    return {
      text,
      language: 'en',
      language_probability: 0.99,
      duration: 1.2,
      no_speech_prob: 0,
      device: 'cpu',
      model: 'fake',
      words: [{ word: text, start: 0, end: 1, probability: 0.95 }],
    };
  });

  mocks.assessPronunciation.mockResolvedValue({
    layer: 2,
    reliable: false,
    reason: 'low_confidence',
    overallScore: 0,
    words: [],
    issues: [],
    heardIpa: '',
    confidence: 0.1,
  });

  mocks.speak.mockImplementation(
    async (
      _text: string,
      _settings: unknown,
      _onFallback?: (message: string) => void,
      onAudioStart?: () => void
    ) => {
      onAudioStart?.();
    }
  );

  mocks.stopAudio.mockImplementation(() => {});
  mocks.prefetchSentenceAudio.mockImplementation(() => {});

  mocks.streamChatCompletion.mockImplementation(
    async (
      _messages: unknown,
      _settings: unknown,
      _signal: AbortSignal,
      onDelta: (delta: string) => void
    ) => {
      replyIndex += 1;
      const text = `<say>Teacher reply ${replyIndex}.</say><fix></fix>`;
      onDelta(text);
      return text;
    }
  );
}

async function startVoiceSession(notes: Note[] = []) {
  const view = render(
    <PracticeTab
      settings={baseSettings}
      onUpdateSettings={() => {}}
      notes={notes}
    />
  );

  fireEvent.click(
    screen.getByRole('button', { name: /iniciar ou parar conversa/i })
  );
  await waitFor(() =>
    expect(mocks.streamChatCompletion).toHaveBeenCalledTimes(1)
  );
  await waitFor(() => expect(mocks.onSpeechEnd).not.toBeNull());

  return view;
}

async function sendVoiceTurn() {
  const handler = mocks.onSpeechEnd;
  expect(handler).toBeTypeOf('function');
  await act(async () => {
    await handler?.(new Blob(['audio'], { type: 'audio/wav' }));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.onSpeechStart = null;
  mocks.onSpeechEnd = null;
  installDefaultMocks();
});

afterEach(() => {
  cleanup();
});

describe('PracticeTab voice history', () => {
  it('sends the full voice history and current settings on the third turn', async () => {
    const view = await startVoiceSession();

    await sendVoiceTurn();
    await waitFor(() =>
      expect(mocks.streamChatCompletion).toHaveBeenCalledTimes(2)
    );

    await sendVoiceTurn();
    await waitFor(() =>
      expect(mocks.streamChatCompletion).toHaveBeenCalledTimes(3)
    );

    const changedSettings: Settings = {
      ...baseSettings,
      topic: 'Travel',
      level: 'C1',
      model: 'model-new',
    };
    const changedNotes: Note[] = [
      {
        name: 'Travel material',
        text: 'Airport vocabulary and directions.',
      },
    ];

    view.rerender(
      <PracticeTab
        settings={changedSettings}
        onUpdateSettings={() => {}}
        notes={changedNotes}
      />
    );

    await sendVoiceTurn();
    await waitFor(() =>
      expect(mocks.streamChatCompletion).toHaveBeenCalledTimes(4)
    );

    const [payload, callSettings] = mocks.streamChatCompletion.mock.calls[3];
    const messages = payload as ChatMessagePayload[];
    const userMessages = messages.filter((message) => message.role === 'user');

    expect(userMessages.map((message) => message.content)).toEqual([
      'I went to the park',
      'I saw a movie',
      'I ate pizza',
    ]);
    expect(messages[0].content).toContain('CEFR level C1');
    expect(messages[0].content).toContain('Topic: Travel');
    expect(messages[0].content).toContain('Airport vocabulary');
    expect((callSettings as Settings).model).toBe('model-new');
  });

  it('keeps an interrupted assistant turn truncated in history', async () => {
    await startVoiceSession();

    let resolveSpeak: (() => void) | null = null;
    mocks.speak.mockImplementation(
      (
        _text: string,
        _settings: unknown,
        _onFallback?: (message: string) => void,
        onAudioStart?: () => void
      ) => {
        onAudioStart?.();
        return new Promise<void>((resolve) => {
          resolveSpeak = resolve;
        });
      }
    );
    mocks.stopAudio.mockImplementation(() => {
      resolveSpeak?.();
      resolveSpeak = null;
    });
    mocks.streamChatCompletion.mockImplementationOnce(
      async (
        _messages: unknown,
        _settings: unknown,
        _signal: AbortSignal,
        onDelta: (delta: string) => void
      ) => {
        const text = '<say>First sentence. Second sentence.</say><fix></fix>';
        onDelta(text);
        return text;
      }
    );

    await sendVoiceTurn();
    await waitFor(() =>
      expect(
        screen.getByText('First sentence. Second sentence.')
      ).toBeTruthy()
    );
    await waitFor(() => expect(mocks.speak).toHaveBeenCalled());

    act(() => {
      mocks.onSpeechStart?.();
    });

    await waitFor(() =>
      expect(
        screen.getByText('First sentence. … [interrupted]')
      ).toBeTruthy()
    );
    expect(screen.queryByText(/Second sentence/)).toBeNull();

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 450));
    });

    await sendVoiceTurn();
    await waitFor(() =>
      expect(mocks.streamChatCompletion).toHaveBeenCalledTimes(3)
    );

    const [payload] = mocks.streamChatCompletion.mock.calls[2];
    const messages = payload as ChatMessagePayload[];
    const assistantMessages = messages.filter(
      (message) => message.role === 'assistant'
    );
    const userMessages = messages.filter((message) => message.role === 'user');

    expect(assistantMessages.at(-1)?.content).toContain('First sentence.');
    expect(
      messages.some((message) => message.content.includes('Second sentence'))
    ).toBe(false);
    expect(userMessages.map((message) => message.content)).toEqual([
      'I went to the park',
      'I saw a movie',
    ]);
  });
});
