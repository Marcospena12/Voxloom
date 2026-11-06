import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CampaignQuestion } from '../types';
import { DEFAULT_SETTINGS } from '../utils/storage';
import { judgeAnswer } from './campaign';

const question: CampaignQuestion = {
  id: 'q-1',
  prompt: 'What did you do yesterday?',
  target: 'Past simple',
  model_answer: 'I studied English.',
  hint_pt: 'Use o passado simples.',
};

function jsonResponse(content: string): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content } }] }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

function requestBody(fetchMock: ReturnType<typeof vi.fn>, call = 0): any {
  return JSON.parse(fetchMock.mock.calls[call][1].body);
}

describe('judgeAnswer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('uses a separate low-temperature JSON request', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          '{"correct": true, "on_topic": true, "corrected": "I studied English.", "error_pt": ""}'
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await judgeAnswer(DEFAULT_SETTINGS, question, 'I studied English.');

    expect(result?.correct).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const body = requestBody(fetchMock);
    expect(body.stream).toBe(false);
    expect(body.temperature).toBe(0.1);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[1].content).toContain('/no_think');
    expect(body.messages[1].content).toContain('I studied English.');
  });

  it('retries once when the first response is not valid JSON', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse('not json'))
      .mockResolvedValueOnce(
        jsonResponse(
          '{"correct": false, "on_topic": true, "corrected": "I went to school.", "error_pt": "Verbo irregular."}'
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await judgeAnswer(DEFAULT_SETTINGS, question, 'I goed to school.');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result).toEqual({
      correct: false,
      on_topic: true,
      corrected: 'I went to school.',
      error_pt: 'Verbo irregular.',
    });
  });

  it('returns null after two invalid responses so no attempt is counted', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(async () => jsonResponse('still not json'));
    vi.stubGlobal('fetch', fetchMock);

    const result = await judgeAnswer(DEFAULT_SETTINGS, question, 'answer');

    expect(result).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not add /no_think for OpenAI providers', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse('{"correct": true, "on_topic": true, "corrected": "", "error_pt": ""}')
      );
    vi.stubGlobal('fetch', fetchMock);

    await judgeAnswer(
      { ...DEFAULT_SETTINGS, provider: 'openai', nothink: '1' },
      question,
      'I studied.'
    );

    expect(requestBody(fetchMock).messages[1].content).not.toContain('/no_think');
  });
});
